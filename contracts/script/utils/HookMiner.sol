// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Hooks} from "v4-core/src/libraries/Hooks.sol";

/// @notice Finds a CREATE2 salt whose resulting address has the lowest 14 bits equal to the desired
///         Uniswap v4 hook flags. Uniswap v4 reads hook permissions from the hook's address bits.
library HookMiner {
    uint160 internal constant FLAG_MASK = Hooks.ALL_HOOK_MASK;
    uint256 internal constant MAX_LOOP = 400_000;

    function find(address deployer, uint160 flags, bytes memory creationCode, bytes memory constructorArgs)
        internal
        view
        returns (address hookAddress, bytes32 salt)
    {
        flags = flags & FLAG_MASK;
        bytes32 initCodeHash = keccak256(abi.encodePacked(creationCode, constructorArgs));

        for (uint256 i; i < MAX_LOOP; i++) {
            address candidate = computeAddress(deployer, i, initCodeHash);
            if (uint160(candidate) & FLAG_MASK == flags && candidate.code.length == 0) {
                return (candidate, bytes32(i));
            }
        }
        revert("HookMiner: salt not found");
    }

    function computeAddress(address deployer, uint256 salt, bytes32 initCodeHash) internal pure returns (address) {
        return address(uint160(uint256(keccak256(abi.encodePacked(bytes1(0xFF), deployer, salt, initCodeHash)))));
    }
}
