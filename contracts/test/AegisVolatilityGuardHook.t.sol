// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Test, Vm} from "forge-std/Test.sol";
import {Deployers} from "v4-core/test/utils/Deployers.sol";
import {IHooks} from "v4-core/src/interfaces/IHooks.sol";
import {IPoolManager} from "v4-core/src/interfaces/IPoolManager.sol";
import {Hooks} from "v4-core/src/libraries/Hooks.sol";
import {LPFeeLibrary} from "v4-core/src/libraries/LPFeeLibrary.sol";
import {StateLibrary} from "v4-core/src/libraries/StateLibrary.sol";
import {TickMath} from "v4-core/src/libraries/TickMath.sol";
import {PoolKey} from "v4-core/src/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "v4-core/src/types/PoolId.sol";
import {PoolSwapTest} from "v4-core/src/test/PoolSwapTest.sol";

import {AegisVolatilityGuardHook} from "../src/AegisVolatilityGuardHook.sol";
import {BaseHook} from "../src/base/BaseHook.sol";

contract AegisVolatilityGuardHookTest is Test, Deployers {
    using PoolIdLibrary for PoolKey;
    using StateLibrary for IPoolManager;

    AegisVolatilityGuardHook hook;
    PoolId poolId;

    address agent = address(0xA9E7);
    address stranger = address(0xBAD);

    uint256 constant BIG_SWAP = 5e18; // moves the tick by roughly 100 ticks with the liquidity below

    function _defaultPolicy() internal pure returns (AegisVolatilityGuardHook.Policy memory) {
        return AegisVolatilityGuardHook.Policy({
            baseFee: 3000,
            maxFee: 50_000,
            volatilityThresholdBps: 100,
            breakerThresholdBps: 400,
            maxSlippageBps: 100,
            riskMode: AegisVolatilityGuardHook.RiskMode.Normal
        });
    }

    function setUp() public {
        deployFreshManagerAndRouters();
        deployMintAndApprove2Currencies();

        address flags = address(
            uint160(Hooks.AFTER_INITIALIZE_FLAG | Hooks.BEFORE_SWAP_FLAG | Hooks.AFTER_SWAP_FLAG) ^ (0x4444 << 144)
        );
        deployCodeTo(
            "AegisVolatilityGuardHook.sol:AegisVolatilityGuardHook",
            abi.encode(manager, address(this), agent, _defaultPolicy()),
            flags
        );
        hook = AegisVolatilityGuardHook(flags);

        (key, poolId) = initPool(currency0, currency1, IHooks(flags), LPFeeLibrary.DYNAMIC_FEE_FLAG, SQRT_PRICE_1_1);

        // Wide liquidity: +-6000 ticks
        modifyLiquidityRouter.modifyLiquidity(
            key,
            IPoolManager.ModifyLiquidityParams({
                tickLower: -6000,
                tickUpper: 6000,
                liquidityDelta: 1000e18,
                salt: 0
            }),
            ZERO_BYTES
        );
    }

    // ───────────── helpers ─────────────

    function _swapExactIn(bool zeroForOne, uint256 amount, uint160 priceLimit) internal {
        swapRouter.swap(
            key,
            IPoolManager.SwapParams({
                zeroForOne: zeroForOne,
                amountSpecified: -int256(amount),
                sqrtPriceLimitX96: priceLimit
            }),
            PoolSwapTest.TestSettings({takeClaims: false, settleUsingBurn: false}),
            ZERO_BYTES
        );
    }

    function _limitFor(bool zeroForOne) internal pure returns (uint160) {
        return zeroForOne ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1;
    }

    /// @dev Swap with the unbounded price limit and return the fee that PoolManager emitted.
    function _swapAndGetFee(bool zeroForOne, uint256 amount) internal returns (uint24 fee) {
        vm.recordLogs();
        _swapExactIn(zeroForOne, amount, _limitFor(zeroForOne));
        Vm.Log[] memory logs = vm.getRecordedLogs();
        bytes32 sig = keccak256("Swap(bytes32,address,int128,int128,uint160,uint128,int24,uint24)");
        for (uint256 i = logs.length; i > 0; i--) {
            if (logs[i - 1].emitter == address(manager) && logs[i - 1].topics[0] == sig) {
                (,,,,, fee) = abi.decode(logs[i - 1].data, (int128, int128, uint160, uint128, int24, uint24));
                return fee;
            }
        }
        revert("Swap event not found");
    }

    function _setThresholds(uint32 elevated, uint32 breaker) internal {
        AegisVolatilityGuardHook.Policy memory p = _defaultPolicy();
        p.volatilityThresholdBps = elevated;
        p.breakerThresholdBps = breaker;
        hook.setPolicy(p);
    }

    // ───────────── setup / permissions ─────────────

    function test_permissionsMatchAddressFlags() public view {
        Hooks.Permissions memory perms = hook.getHookPermissions();
        assertTrue(perms.afterInitialize);
        assertTrue(perms.beforeSwap);
        assertTrue(perms.afterSwap);
        assertFalse(perms.beforeAddLiquidity);
        assertTrue(Hooks.hasPermission(IHooks(address(hook)), Hooks.BEFORE_SWAP_FLAG));
    }

    function test_initialize_revertsWithoutDynamicFee() public {
        // currency pair is reused with a different tick spacing so the key is new
        vm.expectRevert();
        manager.initialize(
            PoolKey({currency0: currency0, currency1: currency1, fee: 3000, tickSpacing: 10, hooks: IHooks(address(hook))}),
            SQRT_PRICE_1_1
        );
    }

    function test_initialize_seedsState() public view {
        (int24 lastTick,, uint128 vol, bool initialized) = hook.poolState(poolId);
        assertEq(lastTick, 0);
        assertEq(vol, 0);
        assertTrue(initialized);
    }

    function test_onlyPoolManagerCanCallCallbacks() public {
        IPoolManager.SwapParams memory params =
            IPoolManager.SwapParams({zeroForOne: true, amountSpecified: -1, sqrtPriceLimitX96: _limitFor(true)});
        vm.expectRevert(BaseHook.NotPoolManager.selector);
        hook.beforeSwap(address(this), key, params, ZERO_BYTES);
    }

    // ───────────── volatility + dynamic fee ─────────────

    function test_calmSwap_chargesBaseFee() public {
        uint24 fee = _swapAndGetFee(true, 1e15);
        assertEq(fee, 3000);
        assertEq(uint8(hook.riskStatus(poolId)), uint8(AegisVolatilityGuardHook.RiskStatus.Calm));
    }

    function test_bigSwap_accumulatesVolatility() public {
        _swapExactIn(true, BIG_SWAP, _limitFor(true));
        (int24 lastTick,, uint128 vol,) = hook.poolState(poolId);
        assertLt(lastTick, 0);
        assertEq(uint256(vol), uint256(uint24(-lastTick)), "vol equals |tick move|");
        assertGt(vol, 50);
    }

    function test_elevatedVolatility_raisesFee() public {
        _swapExactIn(true, BIG_SWAP, _limitFor(true));
        uint256 vol = hook.currentVolatilityBps(poolId);
        _setThresholds(uint32(vol / 2), uint32(vol * 4));

        uint24 expected = hook.previewFee(poolId);
        assertGt(expected, 3000);
        assertLt(expected, 50_000);

    }

    function test_feeIsLinearBetweenThresholds() public {
        _swapExactIn(true, BIG_SWAP, _limitFor(true));
        uint256 vol = hook.currentVolatilityBps(poolId);
        // vol sits exactly halfway between the thresholds => fee = base + span/2
        uint256 elevated = vol / 2;
        _setThresholds(uint32(elevated), uint32(2 * vol - elevated));
        assertEq(hook.previewFee(poolId), 3000 + (50_000 - 3000) / 2);
    }

    function testFuzz_previewFeeWithinBounds(uint32 elevated, uint32 breaker, uint16 swapSize) public {
        elevated = uint32(bound(elevated, 1, 2000));
        breaker = uint32(bound(breaker, elevated + 1, 5000));
        _swapExactIn(true, bound(swapSize, 1e12, 1e18), _limitFor(true));
        _setThresholds(elevated, breaker);
        uint24 fee = hook.previewFee(poolId);
        assertGe(fee, 3000);
        assertLe(fee, 50_000);
    }

    // ───────────── circuit breaker ─────────────

    function test_circuitBreaker_tripsAndBlocksSwaps() public {
        _swapExactIn(true, BIG_SWAP, _limitFor(true));
        uint256 vol = hook.currentVolatilityBps(poolId);
        _setThresholds(uint32(vol / 4), uint32(vol / 2)); // current vol is above the breaker now

        assertEq(uint8(hook.riskStatus(poolId)), uint8(AegisVolatilityGuardHook.RiskStatus.Tripped));
        assertEq(hook.previewFee(poolId), 50_000);

        vm.expectRevert();
        _swapExactIn(false, 1e15, _limitFor(false));
    }

    function test_circuitBreaker_reopensAfterDecay() public {
        _swapExactIn(true, BIG_SWAP, _limitFor(true));
        uint256 vol = hook.currentVolatilityBps(poolId);
        _setThresholds(uint32(vol / 4), uint32(vol / 2));

        vm.expectRevert();
        _swapExactIn(false, 1e15, _limitFor(false));

        // After 3 half-lives the volatility is vol/8, below the elevated threshold (vol/4).
        vm.warp(block.timestamp + 3 * hook.HALF_LIFE());
        assertEq(uint8(hook.riskStatus(poolId)), uint8(AegisVolatilityGuardHook.RiskStatus.Calm));
        uint24 fee = _swapAndGetFee(false, 1e15);
        assertEq(fee, 3000);
    }

    // ───────────── toxic swap / slippage guard ─────────────

    function test_toxicSwap_blockedWhenElevated() public {
        _swapExactIn(true, BIG_SWAP, _limitFor(true));
        uint256 vol = hook.currentVolatilityBps(poolId);
        _setThresholds(uint32(vol / 2), uint32(vol * 4)); // elevated, not tripped

        assertEq(uint8(hook.riskStatus(poolId)), uint8(AegisVolatilityGuardHook.RiskStatus.Elevated));

        // No slippage protection (protocol-wide limit) => rejected
        vm.expectRevert();
        _swapExactIn(false, 1e15, _limitFor(false));
    }

    function test_boundedSwap_allowedWhenElevated() public {
        _swapExactIn(true, BIG_SWAP, _limitFor(true));
        uint256 vol = hook.currentVolatilityBps(poolId);
        _setThresholds(uint32(vol / 2), uint32(vol * 4));

        (uint160 sqrtPrice,,,) = manager.getSlot0(poolId);
        uint160 tightLimit = uint160(uint256(sqrtPrice) * 10_020 / 10_000); // ~0.4% price slippage < 1%
        uint24 expectedFee = hook.previewFee(poolId);

        vm.recordLogs();
        _swapExactIn(false, 1e15, tightLimit);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        bytes32 sig = keccak256("Swap(bytes32,address,int128,int128,uint160,uint128,int24,uint24)");
        uint24 fee;
        for (uint256 i = 0; i < logs.length; i++) {
            if (logs[i].emitter == address(manager) && logs[i].topics[0] == sig) {
                (,,,,, fee) = abi.decode(logs[i].data, (int128, int128, uint160, uint128, int24, uint24));
            }
        }
        assertEq(fee, expectedFee, "elevated fee charged");
        assertGt(fee, 3000);
    }

    function test_unboundedSwap_allowedWhenCalm() public {
        // calm pool: unbounded limit is fine
        _swapExactIn(true, 1e15, _limitFor(true));
    }

    // ───────────── risk modes ─────────────

    function test_lockdown_blocksAllSwaps() public {
        AegisVolatilityGuardHook.Policy memory p = _defaultPolicy();
        p.riskMode = AegisVolatilityGuardHook.RiskMode.Lockdown;
        vm.prank(agent);
        hook.setPolicy(p);

        assertEq(uint8(hook.riskStatus(poolId)), uint8(AegisVolatilityGuardHook.RiskStatus.Locked));
        vm.expectRevert();
        _swapExactIn(true, 1e15, _limitFor(true));
    }

    function test_defensive_halvesThresholds() public {
        AegisVolatilityGuardHook.Policy memory p = _defaultPolicy();
        p.riskMode = AegisVolatilityGuardHook.RiskMode.Defensive;
        hook.setPolicy(p);
        (uint256 elevated, uint256 breaker) = hook.effectiveThresholds();
        assertEq(elevated, 50);
        assertEq(breaker, 200);
    }

    // ───────────── governance / access control ─────────────

    function test_agentCanSetPolicy_strangerCannot() public {
        AegisVolatilityGuardHook.Policy memory p = _defaultPolicy();
        p.maxSlippageBps = 50;

        vm.prank(agent);
        hook.setPolicy(p);
        (,,,, uint32 slip,) = hook.policy();
        assertEq(slip, 50);

        vm.prank(stranger);
        vm.expectRevert(AegisVolatilityGuardHook.NotAuthorized.selector);
        hook.setPolicy(p);
    }

    function test_invalidPolicy_reverts() public {
        AegisVolatilityGuardHook.Policy memory p = _defaultPolicy();

        p.breakerThresholdBps = p.volatilityThresholdBps; // breaker must be > threshold
        vm.expectRevert(AegisVolatilityGuardHook.InvalidPolicy.selector);
        hook.setPolicy(p);

        p = _defaultPolicy();
        p.maxFee = 200_000; // above 10% cap
        vm.expectRevert(AegisVolatilityGuardHook.InvalidPolicy.selector);
        hook.setPolicy(p);

        p = _defaultPolicy();
        p.baseFee = 60_000; // base > max
        vm.expectRevert(AegisVolatilityGuardHook.InvalidPolicy.selector);
        hook.setPolicy(p);

        p = _defaultPolicy();
        p.maxSlippageBps = 0;
        vm.expectRevert(AegisVolatilityGuardHook.InvalidPolicy.selector);
        hook.setPolicy(p);
    }

    function test_ownerCanRotateAgent() public {
        address newAgent = address(0xB0B);
        hook.setAgent(newAgent);
        assertEq(hook.agent(), newAgent);

        // old agent loses access
        vm.prank(agent);
        vm.expectRevert(AegisVolatilityGuardHook.NotAuthorized.selector);
        hook.setPolicy(_defaultPolicy());

        vm.prank(stranger);
        vm.expectRevert(AegisVolatilityGuardHook.NotAuthorized.selector);
        hook.setAgent(stranger);
    }

    function test_transferOwnership() public {
        hook.transferOwnership(stranger);
        assertEq(hook.owner(), stranger);
        vm.expectRevert(AegisVolatilityGuardHook.NotAuthorized.selector);
        hook.setAgent(agent);
    }

    // ───────────── decay math ─────────────

    function test_decay_halvesEveryHalfLife() public {
        _swapExactIn(true, BIG_SWAP, _limitFor(true));
        uint256 vol0 = hook.currentVolatilityBps(poolId);
        vm.warp(block.timestamp + hook.HALF_LIFE());
        assertApproxEqAbs(hook.currentVolatilityBps(poolId), vol0 / 2, 1);
        vm.warp(block.timestamp + hook.HALF_LIFE());
        assertApproxEqAbs(hook.currentVolatilityBps(poolId), vol0 / 4, 1);
        vm.warp(block.timestamp + 20 * hook.HALF_LIFE());
        assertEq(hook.currentVolatilityBps(poolId), 0);
    }

    function testFuzz_decayIsMonotonic(uint32 t1, uint32 t2) public {
        _swapExactIn(true, BIG_SWAP, _limitFor(true));
        uint256 start = block.timestamp;
        t1 = uint32(bound(t1, 0, 1 days));
        t2 = uint32(bound(t2, t1, 1 days));
        vm.warp(start + t1);
        uint256 v1 = hook.currentVolatilityBps(poolId);
        vm.warp(start + t2);
        uint256 v2 = hook.currentVolatilityBps(poolId);
        assertLe(v2, v1);
    }

    function test_volatilityEvent_emitted() public {
        vm.recordLogs();
        _swapExactIn(true, BIG_SWAP, _limitFor(true));
        Vm.Log[] memory logs = vm.getRecordedLogs();
        bytes32 sig = keccak256("VolatilityUpdated(bytes32,int24,uint256,uint8)");
        bool found;
        for (uint256 i = 0; i < logs.length; i++) {
            if (logs[i].emitter == address(hook) && logs[i].topics[0] == sig) found = true;
        }
        assertTrue(found, "VolatilityUpdated emitted");
    }
}
