// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Script, console} from "forge-std/Script.sol";
import {IPoolManager} from "v4-core/src/interfaces/IPoolManager.sol";
import {Hooks} from "v4-core/src/libraries/Hooks.sol";

import {AegisVolatilityGuardHook} from "../src/AegisVolatilityGuardHook.sol";
import {HookMiner} from "./utils/HookMiner.sol";

/// @notice Mines a CREATE2 salt and deploys AegisVolatilityGuardHook with the right permission bits.
///
///   forge script script/DeployHook.s.sol:DeployHook \
///     --rpc-url base_sepolia --broadcast -vvvv
///
/// Env (see ../.env.example):
///   DEPLOYER_PRIVATE_KEY  required. Becomes the hook owner.
///   POOL_MANAGER          optional. Defaults to the Base Sepolia PoolManager (verify at
///                         https://docs.uniswap.org/contracts/v4/deployments before broadcasting).
///   AGENT_EVM_ADDRESS     optional. Wallet allowed to push ENS-derived policy. Defaults to the deployer.
///   HOOK_BASE_FEE, HOOK_MAX_FEE, HOOK_VOL_THRESHOLD_BPS, HOOK_BREAKER_BPS, HOOK_MAX_SLIPPAGE_BPS  optional.
contract DeployHook is Script {
    /// @dev Deterministic CREATE2 deployer used by `forge script --broadcast` for `new X{salt: ...}`.
    address internal constant CREATE2_DEPLOYER = 0x4e59b44847b379578588920cA78FbF26c0B4956C;
    /// @dev Uniswap v4 PoolManager on Base Sepolia.
    address internal constant BASE_SEPOLIA_POOL_MANAGER = 0x05E73354cFDd6745C338b50BcFDfA3Aa6fA03408;

    function run() external returns (AegisVolatilityGuardHook hook) {
        uint256 pk = vm.envUint("DEPLOYER_PRIVATE_KEY");
        address deployer = vm.addr(pk);
        address poolManager = vm.envOr("POOL_MANAGER", BASE_SEPOLIA_POOL_MANAGER);
        address agent = vm.envOr("AGENT_EVM_ADDRESS", deployer);

        require(poolManager.code.length > 0, "POOL_MANAGER has no code on this chain");

        AegisVolatilityGuardHook.Policy memory policy = AegisVolatilityGuardHook.Policy({
            baseFee: uint24(vm.envOr("HOOK_BASE_FEE", uint256(3000))),
            maxFee: uint24(vm.envOr("HOOK_MAX_FEE", uint256(50_000))),
            volatilityThresholdBps: uint32(vm.envOr("HOOK_VOL_THRESHOLD_BPS", uint256(100))),
            breakerThresholdBps: uint32(vm.envOr("HOOK_BREAKER_BPS", uint256(400))),
            maxSlippageBps: uint32(vm.envOr("HOOK_MAX_SLIPPAGE_BPS", uint256(100))),
            riskMode: AegisVolatilityGuardHook.RiskMode.Normal
        });

        uint160 flags = uint160(Hooks.AFTER_INITIALIZE_FLAG | Hooks.BEFORE_SWAP_FLAG | Hooks.AFTER_SWAP_FLAG);
        bytes memory constructorArgs = abi.encode(IPoolManager(poolManager), deployer, agent, policy);

        (address expected, bytes32 salt) =
            HookMiner.find(CREATE2_DEPLOYER, flags, type(AegisVolatilityGuardHook).creationCode, constructorArgs);

        vm.startBroadcast(pk);
        hook = new AegisVolatilityGuardHook{salt: salt}(IPoolManager(poolManager), deployer, agent, policy);
        vm.stopBroadcast();

        require(address(hook) == expected, "DeployHook: address mismatch");

        console.log("chainId        :", block.chainid);
        console.log("PoolManager    :", poolManager);
        console.log("Hook           :", address(hook));
        console.log("Owner          :", deployer);
        console.log("Agent          :", agent);
        console.log("Salt           :", uint256(salt));
    }
}
