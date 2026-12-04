// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {IPoolManager} from "v4-core/src/interfaces/IPoolManager.sol";
import {Hooks} from "v4-core/src/libraries/Hooks.sol";
import {LPFeeLibrary} from "v4-core/src/libraries/LPFeeLibrary.sol";
import {StateLibrary} from "v4-core/src/libraries/StateLibrary.sol";
import {PoolKey} from "v4-core/src/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "v4-core/src/types/PoolId.sol";
import {BalanceDelta} from "v4-core/src/types/BalanceDelta.sol";
import {BeforeSwapDelta, BeforeSwapDeltaLibrary} from "v4-core/src/types/BeforeSwapDelta.sol";

import {BaseHook} from "./base/BaseHook.sol";

/// @title AegisVolatilityGuardHook
/// @notice Uniswap v4 hook that tracks rolling tick volatility per pool and, based on a policy that the
///         AegisAgent keeps in sync with its ENS text records, (1) raises the LP fee as volatility rises,
///         (2) blocks high-slippage ("toxic") swaps while volatility is elevated, and (3) trips a circuit
///         breaker that rejects all swaps when volatility breaches the threshold.
///
/// @dev Volatility unit: "bps". One tick is a 0.01% (1 bps) price move, so the sum of absolute tick
///      moves over the recent window is directly a price-movement measure in bps. After each swap:
///          vol = decay(vol, elapsed) + |tick_now - tick_prev|
///      `decay` is a continuous half-life decay (piecewise linear inside each half-life), so a tripped
///      breaker re-opens on its own once the market calms down.
///
///      ENS mapping (the agent reads ENS on Sepolia and calls `setPolicy`):
///          com.aegis.volatilityThreshold -> Policy.volatilityThresholdBps
///          com.aegis.maxSlippageBps      -> Policy.maxSlippageBps
///          com.aegis.riskMode            -> Policy.riskMode (normal | defensive | lockdown)
///
///      Pools must be created with `LPFeeLibrary.DYNAMIC_FEE_FLAG` as their fee.
contract AegisVolatilityGuardHook is BaseHook {
    using PoolIdLibrary for PoolKey;
    using StateLibrary for IPoolManager;
    using LPFeeLibrary for uint24;

    // ───────────────────────── Types ─────────────────────────

    enum RiskMode {
        Normal, // thresholds as configured
        Defensive, // thresholds are halved (more sensitive)
        Lockdown // all swaps rejected
    }

    enum RiskStatus {
        Calm, // volatility <= elevated threshold
        Elevated, // fee scaling + slippage guard active
        Tripped, // circuit breaker open, swaps rejected
        Locked // lockdown mode
    }

    struct Policy {
        uint24 baseFee; // LP fee when calm, in hundredths of a bip (3000 = 0.30%)
        uint24 maxFee; // LP fee at/after the breaker threshold
        uint32 volatilityThresholdBps; // fee scaling + slippage guard start here
        uint32 breakerThresholdBps; // swaps rejected at/after this level
        uint32 maxSlippageBps; // max price-limit slippage allowed while elevated
        RiskMode riskMode;
    }

    struct PoolState {
        int24 lastTick;
        uint40 lastUpdate;
        uint128 volatilityBps; // value as of `lastUpdate` (decay applied lazily)
        bool initialized;
    }

    // ───────────────────────── Constants ─────────────────────────

    /// @notice Volatility halves every HALF_LIFE seconds without swaps.
    uint256 public constant HALF_LIFE = 10 minutes;
    /// @notice Hard cap on the dynamic fee (10%).
    uint24 public constant MAX_FEE_CAP = 100_000;
    uint256 internal constant BPS = 10_000;

    // ───────────────────────── Storage ─────────────────────────

    address public owner;
    /// @notice The AegisAgent hot wallet allowed to push ENS-derived policy updates.
    address public agent;
    Policy public policy;

    mapping(PoolId => PoolState) public poolState;

    // ───────────────────────── Events / Errors ─────────────────────────

    event VolatilityUpdated(PoolId indexed poolId, int24 tick, uint256 volatilityBps, RiskStatus status);
    event PolicyUpdated(address indexed by, Policy policy);
    event AgentUpdated(address indexed agent);
    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);

    error NotAuthorized();
    error MustUseDynamicFee();
    error InvalidPolicy();
    error ZeroAddress();
    error LockedDown();
    error CircuitBreakerTripped(uint256 volatilityBps, uint256 breakerBps);
    error ToxicSwap(uint256 slippageBps, uint256 maxSlippageBps);

    // ───────────────────────── Auth ─────────────────────────

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotAuthorized();
        _;
    }

    modifier onlyOwnerOrAgent() {
        if (msg.sender != owner && msg.sender != agent) revert NotAuthorized();
        _;
    }

    constructor(IPoolManager _poolManager, address _owner, address _agent, Policy memory _policy)
        BaseHook(_poolManager)
    {
        if (_owner == address(0) || _agent == address(0)) revert ZeroAddress();
        owner = _owner;
        agent = _agent;
        _validatePolicy(_policy);
        policy = _policy;
        emit OwnershipTransferred(address(0), _owner);
        emit AgentUpdated(_agent);
        emit PolicyUpdated(_owner, _policy);
    }

    function getHookPermissions() public pure override returns (Hooks.Permissions memory) {
        return Hooks.Permissions({
            beforeInitialize: false,
            afterInitialize: true,
            beforeAddLiquidity: false,
            afterAddLiquidity: false,
            beforeRemoveLiquidity: false,
            afterRemoveLiquidity: false,
            beforeSwap: true,
            afterSwap: true,
            beforeDonate: false,
            afterDonate: false,
            beforeSwapReturnDelta: false,
            afterSwapReturnDelta: false,
            afterAddLiquidityReturnDelta: false,
            afterRemoveLiquidityReturnDelta: false
        });
    }

    // ───────────────────────── Governance ─────────────────────────

    /// @notice Update the live risk policy (called by the agent after reading ENS text records).
    function setPolicy(Policy calldata newPolicy) external onlyOwnerOrAgent {
        _validatePolicy(newPolicy);
        policy = newPolicy;
        emit PolicyUpdated(msg.sender, newPolicy);
    }

    function setAgent(address newAgent) external onlyOwner {
        if (newAgent == address(0)) revert ZeroAddress();
        agent = newAgent;
        emit AgentUpdated(newAgent);
    }

    function transferOwnership(address newOwner) external onlyOwner {
        if (newOwner == address(0)) revert ZeroAddress();
        emit OwnershipTransferred(owner, newOwner);
        owner = newOwner;
    }

    function _validatePolicy(Policy memory p) internal pure {
        if (
            p.baseFee > p.maxFee || p.maxFee > MAX_FEE_CAP || p.volatilityThresholdBps == 0
                || p.breakerThresholdBps <= p.volatilityThresholdBps || p.maxSlippageBps == 0
                || p.maxSlippageBps > BPS
        ) revert InvalidPolicy();
    }

    // ───────────────────────── Hook callbacks ─────────────────────────

    function _afterInitialize(address, PoolKey calldata key, uint160, int24 tick) internal override returns (bytes4) {
        if (!key.fee.isDynamicFee()) revert MustUseDynamicFee();
        poolState[key.toId()] =
            PoolState({lastTick: tick, lastUpdate: uint40(block.timestamp), volatilityBps: 0, initialized: true});
        return this.afterInitialize.selector;
    }

    function _beforeSwap(address, PoolKey calldata key, IPoolManager.SwapParams calldata params, bytes calldata)
        internal
        view
        override
        returns (bytes4, BeforeSwapDelta, uint24)
    {
        Policy memory p = policy;
        if (p.riskMode == RiskMode.Lockdown) revert LockedDown();

        PoolId id = key.toId();
        uint256 vol = _currentVolatility(id);
        (uint256 elevated, uint256 breaker) = _effectiveThresholds(p);

        if (vol >= breaker) revert CircuitBreakerTripped(vol, breaker);

        if (vol > elevated) {
            uint256 slippage = _priceLimitSlippageBps(id, params);
            if (slippage > p.maxSlippageBps) revert ToxicSwap(slippage, p.maxSlippageBps);
        }

        uint24 fee = _feeFor(vol, elevated, breaker, p);
        return (this.beforeSwap.selector, BeforeSwapDeltaLibrary.ZERO_DELTA, fee | LPFeeLibrary.OVERRIDE_FEE_FLAG);
    }

    function _afterSwap(address, PoolKey calldata key, IPoolManager.SwapParams calldata, BalanceDelta, bytes calldata)
        internal
        override
        returns (bytes4, int128)
    {
        PoolId id = key.toId();
        PoolState storage s = poolState[id];

        (, int24 tick,,) = poolManager.getSlot0(id);

        uint256 vol = _decay(s.volatilityBps, block.timestamp - s.lastUpdate);
        vol += _abs(int256(tick) - int256(s.lastTick));
        if (vol > type(uint128).max) vol = type(uint128).max;

        s.lastTick = tick;
        s.lastUpdate = uint40(block.timestamp);
        s.volatilityBps = uint128(vol);

        emit VolatilityUpdated(id, tick, vol, _statusFor(vol, policy));
        return (this.afterSwap.selector, 0);
    }

    // ───────────────────────── Views (used by agent + dashboard) ─────────────────────────

    /// @notice Volatility in bps with time decay applied up to now.
    function currentVolatilityBps(PoolId id) external view returns (uint256) {
        return _currentVolatility(id);
    }

    /// @notice The LP fee the next swap would be charged (hundredths of a bip).
    function previewFee(PoolId id) external view returns (uint24) {
        Policy memory p = policy;
        (uint256 elevated, uint256 breaker) = _effectiveThresholds(p);
        return _feeFor(_currentVolatility(id), elevated, breaker, p);
    }

    function riskStatus(PoolId id) external view returns (RiskStatus) {
        return _statusFor(_currentVolatility(id), policy);
    }

    /// @notice Thresholds after the risk mode is applied (Defensive halves them).
    function effectiveThresholds() external view returns (uint256 elevatedBps, uint256 breakerBps) {
        return _effectiveThresholds(policy);
    }

    // ───────────────────────── Internals ─────────────────────────

    function _currentVolatility(PoolId id) internal view returns (uint256) {
        PoolState storage s = poolState[id];
        if (!s.initialized) return 0;
        return _decay(s.volatilityBps, block.timestamp - s.lastUpdate);
    }

    function _effectiveThresholds(Policy memory p) internal pure returns (uint256 elevated, uint256 breaker) {
        elevated = p.volatilityThresholdBps;
        breaker = p.breakerThresholdBps;
        if (p.riskMode == RiskMode.Defensive) {
            elevated = elevated / 2;
            breaker = breaker / 2;
            if (elevated == 0) elevated = 1;
            if (breaker <= elevated) breaker = elevated + 1;
        }
    }

    function _statusFor(uint256 vol, Policy memory p) internal pure returns (RiskStatus) {
        if (p.riskMode == RiskMode.Lockdown) return RiskStatus.Locked;
        (uint256 elevated, uint256 breaker) = _effectiveThresholds(p);
        if (vol >= breaker) return RiskStatus.Tripped;
        if (vol > elevated) return RiskStatus.Elevated;
        return RiskStatus.Calm;
    }

    /// @dev baseFee when calm, maxFee at the breaker, linear in between.
    function _feeFor(uint256 vol, uint256 elevated, uint256 breaker, Policy memory p) internal pure returns (uint24) {
        if (vol <= elevated) return p.baseFee;
        if (vol >= breaker) return p.maxFee;
        uint256 span = uint256(p.maxFee) - p.baseFee;
        return uint24(uint256(p.baseFee) + (span * (vol - elevated)) / (breaker - elevated));
    }

    /// @dev Half-life decay: exact halving every HALF_LIFE, linear interpolation in between.
    function _decay(uint256 vol, uint256 elapsed) internal pure returns (uint256) {
        if (vol == 0 || elapsed == 0) return vol;
        uint256 halvings = elapsed / HALF_LIFE;
        if (halvings >= 128) return 0;
        vol >>= halvings;
        uint256 rem = elapsed % HALF_LIFE;
        return vol - (vol * rem) / (2 * HALF_LIFE);
    }

    /// @dev Slippage implied by the swapper's `sqrtPriceLimitX96`, in bps of price.
    ///      price = sqrtPrice^2, so a sqrt-price move of d is ~2d in price. Routers that pass the
    ///      protocol-wide min/max limit (i.e. "no slippage protection") land far above any sane
    ///      `maxSlippageBps`, so they are rejected while the pool is elevated.
    function _priceLimitSlippageBps(PoolId id, IPoolManager.SwapParams calldata params)
        internal
        view
        returns (uint256)
    {
        (uint160 sqrtPriceX96,,,) = poolManager.getSlot0(id);
        uint256 limit = params.sqrtPriceLimitX96;
        uint256 current = sqrtPriceX96;
        uint256 diff = limit > current ? limit - current : current - limit;
        return (2 * diff * BPS) / current;
    }

    function _abs(int256 x) internal pure returns (uint256) {
        return uint256(x >= 0 ? x : -x);
    }
}
