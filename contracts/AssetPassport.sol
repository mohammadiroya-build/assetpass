// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {Strings} from "@openzeppelin/contracts/utils/Strings.sol";

interface IAssetRegistryView {
    function metadataCIDOf(uint256 assetId) external view returns (string memory);

    function isTransferable(uint256 assetId) external view returns (bool);
}

/**
 * @title AssetPassport
 * @notice Non-fungible passport for every registered asset. One passport per
 *         asset, tokenId == assetId. Transfers are frozen whenever the
 *         underlying asset is locked, revoked or archived in the registry.
 */
contract AssetPassport is ERC721, AccessControl {
    using Strings for uint256;

    bytes32 public constant MINTER_ROLE = keccak256("MINTER_ROLE");

    address public registry;
    string public gateway = "ipfs://";
    uint256 public totalMinted;

    event PassportMinted(uint256 indexed assetId, address indexed holder, string metadataCID, uint64 timestamp);
    event RegistryUpdated(address indexed registry, uint64 timestamp);
    event GatewayUpdated(string gateway, uint64 timestamp);

    error NotTransferable(uint256 tokenId);
    error AlreadyMinted(uint256 assetId);
    error ZeroAddress();

    constructor(address admin, address registry_) ERC721("AssetPassport", "ASP") {
        if (registry_ == address(0)) revert ZeroAddress();
        registry = registry_;
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(MINTER_ROLE, admin);
    }

    function mintPassport(address to, uint256 assetId, string calldata metadataCID) external onlyRole(MINTER_ROLE) {
        if (to == address(0)) revert ZeroAddress();
        if (_ownerOf(assetId) != address(0)) revert AlreadyMinted(assetId);
        _safeMint(to, assetId);
        totalMinted += 1;
        emit PassportMinted(assetId, to, metadataCID, uint64(block.timestamp));
    }

    function setRegistry(address registry_) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (registry_ == address(0)) revert ZeroAddress();
        registry = registry_;
        emit RegistryUpdated(registry_, uint64(block.timestamp));
    }

    function setGateway(string calldata gateway_) external onlyRole(DEFAULT_ADMIN_ROLE) {
        gateway = gateway_;
        emit GatewayUpdated(gateway_, uint64(block.timestamp));
    }

    function exists(uint256 assetId) external view returns (bool) {
        return _ownerOf(assetId) != address(0);
    }

    function tokenURI(uint256 tokenId) public view override returns (string memory) {
        _requireOwned(tokenId);
        string memory cid = IAssetRegistryView(registry).metadataCIDOf(tokenId);
        if (bytes(cid).length == 0) return "";
        // Accept both bare CIDs and fully qualified URIs.
        if (_hasPrefix(cid, "ipfs://") || _hasPrefix(cid, "https://") || _hasPrefix(cid, "http://")) {
            return cid;
        }
        return string.concat(gateway, cid);
    }

    function _hasPrefix(string memory value, string memory prefix) private pure returns (bool) {
        bytes memory valueBytes = bytes(value);
        bytes memory prefixBytes = bytes(prefix);
        if (valueBytes.length < prefixBytes.length) return false;
        for (uint256 i = 0; i < prefixBytes.length; i++) {
            if (valueBytes[i] != prefixBytes[i]) return false;
        }
        return true;
    }

    function isTransferable(uint256 tokenId) public view returns (bool) {
        _requireOwned(tokenId);
        return IAssetRegistryView(registry).isTransferable(tokenId);
    }

    function _update(address to, uint256 tokenId, address auth) internal override returns (address) {
        address from = _ownerOf(tokenId);
        if (from != address(0) && to != address(0) && !IAssetRegistryView(registry).isTransferable(tokenId)) {
            revert NotTransferable(tokenId);
        }
        return super._update(to, tokenId, auth);
    }

    function supportsInterface(bytes4 interfaceId) public view override(ERC721, AccessControl) returns (bool) {
        return super.supportsInterface(interfaceId);
    }
}
