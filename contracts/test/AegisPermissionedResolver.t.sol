// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "forge-std/Test.sol";
import "../src/AegisPermissionedResolver.sol";

contract AegisPermissionedResolverTest is Test {
    AegisPermissionedResolver internal resolver;

    address internal humanAdmin = address(0xA11CE);
    address internal agentSigner = address(0xB0B);

    bytes32 internal rootNode = keccak256("aegis-vault.eth");
    bytes32 internal guardNode = keccak256("guard.aegis-vault.eth");
    bytes32 internal oracleNode = keccak256("oracle.aegis-vault.eth");

    function setUp() public {
        vm.startPrank(humanAdmin);
        resolver = new AegisPermissionedResolver(humanAdmin);

        resolver.setText(rootNode, "com.aegis.volatilityThreshold", "100");
        resolver.setText(rootNode, "com.aegis.maxSlippageBps", "100");
        resolver.setText(rootNode, "com.aegis.riskMode", "normal");
        resolver.setText(rootNode, "com.aegis.oraclePriceUsd", "0.01");

        resolver.setText(
            rootNode,
            "agent-registration[0x8004A818BFB912233c491871b3d84c89A494BD9e][1]",
            "1"
        );
        resolver.setText(guardNode, "agent-context", "https://aegis-agent-psi.vercel.app/.well-known/agent.json");
        resolver.setText(guardNode, "agent-accounts", "eip155:84532:0x61c84B0441F350A219310D491d20001f842893F3");
        resolver.setText(oracleNode, "payment", "x402:hedera-testnet:0.01-USD");
        resolver.setAddr(oracleNode, agentSigner);

        bytes32 riskModeRes = resolver.textResource(rootNode, "com.aegis.riskMode");
        resolver.grantRoles(riskModeRes, resolver.ROLE_SET_TEXT(), agentSigner);
        vm.stopPrank();
    }

    function testAgentCanUpdateRiskModeUnderEAC() public {
        vm.prank(agentSigner);
        resolver.setText(rootNode, "com.aegis.riskMode", "defensive");
        assertEq(resolver.text(rootNode, "com.aegis.riskMode"), "defensive");
    }

    function testAgentCannotExceedDelegatedPermissions() public {
        bytes32 volRes = resolver.textResource(rootNode, "com.aegis.volatilityThreshold");
        uint256 reqRole = resolver.ROLE_SET_TEXT();

        vm.expectRevert(
            abi.encodeWithSelector(
                AegisPermissionedResolver.EACUnauthorized.selector,
                volRes,
                agentSigner,
                reqRole
            )
        );
        vm.prank(agentSigner);
        resolver.setText(rootNode, "com.aegis.volatilityThreshold", "5000");

        assertEq(resolver.text(rootNode, "com.aegis.volatilityThreshold"), "100");
    }

    function testExtendedResolverAndSubnameDiscovery() public view {
        bytes memory callData = abi.encodeWithSignature(
            "text(bytes32,string)",
            oracleNode,
            "payment"
        );
        bytes memory raw = resolver.resolve(hex"00", callData);
        string memory decoded = abi.decode(raw, (string));
        assertEq(decoded, "x402:hedera-testnet:0.01-USD");
        assertEq(resolver.addr(oracleNode), agentSigner);
    }
}
