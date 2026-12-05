// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title AegisPermissionedResolver
/// @notice ENSv2-compatible Extended + Text + Address Resolver with Enhanced Access Control (EAC)
///         key-level delegation for AegisAgent (root aegis-vault.eth, guard.*, oracle.*).
contract AegisPermissionedResolver {
    uint256 public constant ROLE_ADMIN = 1 << 0;
    uint256 public constant ROLE_SET_TEXT = 1 << 1;
    uint256 public constant ROLE_SET_ADDR = 1 << 2;

    bytes32 public constant ROOT_RESOURCE = bytes32(0);

    bytes4 private constant INTERFACE_ID_ERC165 = 0x01ffc9a7;
    bytes4 private constant INTERFACE_ID_ADDR = 0x3b3b57de;
    bytes4 private constant INTERFACE_ID_TEXT = 0x59d1d43c;
    bytes4 private constant INTERFACE_ID_EXTENDED = 0x9061b923;

    mapping(bytes32 => mapping(string => string)) private _texts;
    mapping(bytes32 => address) private _addrs;
    mapping(bytes32 => mapping(address => uint256)) private _roles;

    event RolesGranted(bytes32 indexed resource, address indexed account, uint256 roleBitmap);
    event RolesRevoked(bytes32 indexed resource, address indexed account, uint256 roleBitmap);
    event TextChanged(bytes32 indexed node, string indexed indexedKey, string key, string value);
    event AddrChanged(bytes32 indexed node, address a);

    error EACUnauthorized(bytes32 resource, address caller, uint256 requiredRole);
    error UnsupportedExtendedSelector(bytes4 selector);

    constructor(address initialAdmin) {
        _roles[ROOT_RESOURCE][initialAdmin] = ROLE_ADMIN | ROLE_SET_TEXT | ROLE_SET_ADDR;
        emit RolesGranted(ROOT_RESOURCE, initialAdmin, ROLE_ADMIN | ROLE_SET_TEXT | ROLE_SET_ADDR);
    }

    function textResource(bytes32 node, string memory key) public pure returns (bytes32) {
        return keccak256(abi.encodePacked(node, keccak256(bytes(key))));
    }

    function hasRoles(bytes32 resource, uint256 roleBitmap, address account) public view returns (bool) {
        uint256 rootMask = _roles[ROOT_RESOURCE][account];
        if ((rootMask & roleBitmap) == roleBitmap) {
            return true;
        }
        uint256 scopedMask = _roles[resource][account];
        return (scopedMask & roleBitmap) == roleBitmap;
    }

    function grantRoles(bytes32 resource, uint256 roleBitmap, address account) external {
        if (!hasRoles(ROOT_RESOURCE, ROLE_ADMIN, msg.sender)) {
            revert EACUnauthorized(ROOT_RESOURCE, msg.sender, ROLE_ADMIN);
        }
        _roles[resource][account] |= roleBitmap;
        emit RolesGranted(resource, account, roleBitmap);
    }

    function revokeRoles(bytes32 resource, uint256 roleBitmap, address account) external {
        if (!hasRoles(ROOT_RESOURCE, ROLE_ADMIN, msg.sender)) {
            revert EACUnauthorized(ROOT_RESOURCE, msg.sender, ROLE_ADMIN);
        }
        _roles[resource][account] &= ~roleBitmap;
        emit RolesRevoked(resource, account, roleBitmap);
    }

    function setText(bytes32 node, string calldata key, string calldata value) external {
        bytes32 res = textResource(node, key);
        if (!hasRoles(res, ROLE_SET_TEXT, msg.sender)) {
            revert EACUnauthorized(res, msg.sender, ROLE_SET_TEXT);
        }
        _texts[node][key] = value;
        emit TextChanged(node, key, key, value);
    }

    function setAddr(bytes32 node, address a) external {
        if (!hasRoles(node, ROLE_SET_ADDR, msg.sender)) {
            revert EACUnauthorized(node, msg.sender, ROLE_SET_ADDR);
        }
        _addrs[node] = a;
        emit AddrChanged(node, a);
    }

    function text(bytes32 node, string calldata key) external view returns (string memory) {
        return _texts[node][key];
    }

    function addr(bytes32 node) external view returns (address) {
        return _addrs[node];
    }

    function resolve(bytes calldata /* name */, bytes calldata data) external view returns (bytes memory) {
        if (data.length < 4) {
            revert UnsupportedExtendedSelector(bytes4(0));
        }
        bytes4 selector = bytes4(data[:4]);
        if (selector == INTERFACE_ID_TEXT) {
            (bytes32 node, string memory key) = abi.decode(data[4:], (bytes32, string));
            return abi.encode(_texts[node][key]);
        }
        if (selector == INTERFACE_ID_ADDR) {
            bytes32 node = abi.decode(data[4:], (bytes32));
            return abi.encode(_addrs[node]);
        }
        revert UnsupportedExtendedSelector(selector);
    }

    function supportsInterface(bytes4 interfaceId) external pure returns (bool) {
        return
            interfaceId == INTERFACE_ID_ERC165 ||
            interfaceId == INTERFACE_ID_ADDR ||
            interfaceId == INTERFACE_ID_TEXT ||
            interfaceId == INTERFACE_ID_EXTENDED;
    }
}
