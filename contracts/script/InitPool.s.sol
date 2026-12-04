// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Script, console} from "forge-std/Script.sol";
import {IHooks} from "v4-core/src/interfaces/IHooks.sol";
import {IPoolManager} from "v4-core/src/interfaces/IPoolManager.sol";
import {LPFeeLibrary} from "v4-core/src/libraries/LPFeeLibrary.sol";
import {Currency} from "v4-core/src/types/Currency.sol";
import {PoolKey} from "v4-core/src/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "v4-core/src/types/PoolId.sol";

/// @notice Initializes a dynamic-fee pool that uses the deployed Aegis hook.
///
///   HOOK_ADDRESS=0x... TOKEN_A=0x... TOKEN_B=0x... \
///   forge script script/InitPool.s.sol:InitPool --rpc-url base_sepolia --broadcast -vvvv
///
/// Optional: POOL_MANAGER, TICK_SPACING (default 60), INITIAL_SQRT_PRICE_X96 (default 1:1 = 2**96).
contract InitPool is Script {
    using PoolIdLibrary for PoolKey;

    address internal constant BASE_SEPOLIA_POOL_MANAGER = 0x05E73354cFDd6745C338b50BcFDfA3Aa6fA03408;

    function run() external {
        uint256 pk = vm.envUint("DEPLOYER_PRIVATE_KEY");
        IPoolManager poolManager = IPoolManager(vm.envOr("POOL_MANAGER", BASE_SEPOLIA_POOL_MANAGER));
        address hook = vm.envAddress("HOOK_ADDRESS");
        address a = vm.envAddress("TOKEN_A");
        address b = vm.envAddress("TOKEN_B");
        int24 tickSpacing = int24(int256(vm.envOr("TICK_SPACING", uint256(60))));
        uint160 sqrtPrice = uint160(vm.envOr("INITIAL_SQRT_PRICE_X96", uint256(2 ** 96)));

        (address t0, address t1) = a < b ? (a, b) : (b, a);
        PoolKey memory key = PoolKey({
            currency0: Currency.wrap(t0),
            currency1: Currency.wrap(t1),
            fee: LPFeeLibrary.DYNAMIC_FEE_FLAG,
            tickSpacing: tickSpacing,
            hooks: IHooks(hook)
        });

        vm.startBroadcast(pk);
        poolManager.initialize(key, sqrtPrice);
        vm.stopBroadcast();

        console.log("currency0 :", t0);
        console.log("currency1 :", t1);
        console.log("poolId    :");
        console.logBytes32(PoolId.unwrap(key.toId()));
    }
}
