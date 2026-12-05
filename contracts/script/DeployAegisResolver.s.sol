// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "forge-std/Script.sol";
import "../src/AegisPermissionedResolver.sol";

contract DeployAegisResolver is Script {
    bytes32 internal constant ROOT_NODE =
        0x09e4f4bfd610fcc0d360f046b7ad557a5d690cce553c46300d2a0ab7dd27ae54;

    function run() external {
        uint256 pk = vm.envUint("DEPLOYER_PRIVATE_KEY");
        address deployer = vm.addr(pk);
        address delegatedAgent = vm.envOr("AGENT_DELEGATED_ADDRESS", deployer);

        bytes32 guardNode = keccak256(abi.encodePacked(ROOT_NODE, keccak256("guard")));
        bytes32 oracleNode = keccak256(abi.encodePacked(ROOT_NODE, keccak256("oracle")));

        vm.startBroadcast(pk);

        AegisPermissionedResolver resolver = new AegisPermissionedResolver(deployer);

        resolver.setText(ROOT_NODE, "com.aegis.volatilityThreshold", "100");
        resolver.setText(ROOT_NODE, "com.aegis.maxSlippageBps", "100");
        resolver.setText(ROOT_NODE, "com.aegis.riskMode", "normal");
        resolver.setText(ROOT_NODE, "com.aegis.oraclePriceUsd", "0.01");

        resolver.setText(
            ROOT_NODE,
            "agent-registration[0x8004A818BFB912233c491871b3d84c89A494BD9e][1]",
            "1"
        );

        resolver.setText(
            guardNode,
            "agent-context",
            "https://aegis-agent-psi.vercel.app/.well-known/agent.json"
        );
        resolver.setText(
            guardNode,
            "agent-accounts",
            "eip155:84532:0x61c84B0441F350A219310D491d20001f842893F3"
        );
        resolver.setText(oracleNode, "payment", "x402:hedera-testnet:0.01-USD");
        resolver.setText(oracleNode, "a2a", "https://aegis-agent-psi.vercel.app/api/x402-probe");
        resolver.setAddr(oracleNode, delegatedAgent);

        bytes32 riskModeResource = resolver.textResource(ROOT_NODE, "com.aegis.riskMode");
        resolver.grantRoles(riskModeResource, resolver.ROLE_SET_TEXT(), delegatedAgent);

        vm.stopBroadcast();

        console.log("AegisPermissionedResolver deployed:", address(resolver));
        console.log("EAC riskMode resource:", vm.toString(riskModeResource));
    }
}
