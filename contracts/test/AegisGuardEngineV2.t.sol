// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "forge-std/Test.sol";
import "../src/AegisGuardEngineV2.sol";

contract AegisGuardEngineV2Test is Test {
    AegisGuardEngineV2 internal engine;

    uint256 internal signerPk = 0xA11CE;
    address internal signer;
    address internal owner = address(0x1111);

    function setUp() public {
        signer = vm.addr(signerPk);
        engine = new AegisGuardEngineV2(owner, signer);
    }

    function _signPolicy(
        AegisGuardEngineV2.PolicyInput memory input,
        uint256 nonce
    ) internal view returns (bytes memory) {
        bytes32 structHash = keccak256(
            abi.encode(
                engine.POLICY_UPDATE_TYPEHASH(),
                input.baseFee,
                input.maxFee,
                input.volatilityThresholdBps,
                input.breakerThresholdBps,
                input.maxSlippageBps,
                input.riskModeUint,
                nonce,
                input.deadline
            )
        );
        bytes32 digest = keccak256(abi.encodePacked("\x19\x01", engine.domainSeparator(), structHash));
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(signerPk, digest);
        return abi.encodePacked(r, s, v);
    }

    function testEip712SignedPolicyAndLockdownAutoExpiry() public {
        AegisGuardEngineV2.PolicyInput memory input = AegisGuardEngineV2.PolicyInput({
            baseFee: 3000,
            maxFee: 50000,
            volatilityThresholdBps: 100,
            breakerThresholdBps: 400,
            maxSlippageBps: 100,
            riskModeUint: 2,
            deadline: block.timestamp + 300
        });
        bytes memory sig = _signPolicy(input, 0);

        engine.setPolicySigned(input, sig);

        vm.expectRevert();
        engine.evaluateBeforeSwap(10, true, false);

        vm.warp(block.timestamp + 3601);
        uint24 feeAfterExpiry = engine.evaluateBeforeSwap(10, true, false);
        assertEq(feeAfterExpiry, 10_000);
    }

    function testDirectionAwareAsymmetryAndTransientSandwichGuard() public {
        uint24 calmFee = engine.evaluateBeforeSwap(20, true, false);
        assertEq(calmFee, 3_000);

        uint24 toxicFee = engine.evaluateBeforeSwap(650, true, true);
        assertGt(toxicFee, 10_000);
        assertLe(toxicFee, engine.HARD_MAX_FEE());
    }

    function testFuzzFeeNeverExceedsHardCap(int24 tickA, int24 tickB, bool toxicDir) public {
        vm.assume(tickA > -500_000 && tickA < 500_000);
        vm.assume(tickB > -500_000 && tickB < 500_000);

        try engine.evaluateBeforeSwap(tickA, true, toxicDir) returns (uint24 f1) {
            assertLe(f1, engine.HARD_MAX_FEE());
        } catch {}

        try engine.evaluateBeforeSwap(tickB, false, toxicDir) returns (uint24 f2) {
            assertLe(f2, engine.HARD_MAX_FEE());
        } catch {}
    }
}
