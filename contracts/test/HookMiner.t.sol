// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Test} from "forge-std/Test.sol";
import {Deployers} from "v4-core/test/utils/Deployers.sol";
import {IPoolManager} from "v4-core/src/interfaces/IPoolManager.sol";
import {Hooks} from "v4-core/src/libraries/Hooks.sol";

import {AegisVolatilityGuardHook} from "../src/AegisVolatilityGuardHook.sol";
import {HookMiner} from "../script/utils/HookMiner.sol";

contract HookMinerTest is Test, Deployers {
    function test_minedSaltDeploysToFlaggedAddress() public {
        deployFreshManager();

        AegisVolatilityGuardHook.Policy memory p = AegisVolatilityGuardHook.Policy({
            baseFee: 3000,
            maxFee: 50_000,
            volatilityThresholdBps: 100,
            breakerThresholdBps: 400,
            maxSlippageBps: 100,
            riskMode: AegisVolatilityGuardHook.RiskMode.Normal
        });
        uint160 flags = uint160(Hooks.AFTER_INITIALIZE_FLAG | Hooks.BEFORE_SWAP_FLAG | Hooks.AFTER_SWAP_FLAG);
        bytes memory args = abi.encode(IPoolManager(address(manager)), address(this), address(0xA9E7), p);

        (address expected, bytes32 salt) =
            HookMiner.find(address(this), flags, type(AegisVolatilityGuardHook).creationCode, args);

        AegisVolatilityGuardHook hook =
            new AegisVolatilityGuardHook{salt: salt}(IPoolManager(address(manager)), address(this), address(0xA9E7), p);

        assertEq(address(hook), expected);
        assertEq(uint160(address(hook)) & Hooks.ALL_HOOK_MASK, flags);
    }
}
