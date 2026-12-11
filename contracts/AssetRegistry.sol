// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";

/**
 * @title AssetRegistry
 * @notice Single source of truth for tokenised real-world assets, verifiers,
 *         asset categories and asset types. Acts as the administrative core of
 *         the AssetPass protocol.
 * @dev The contract owner holds DEFAULT_ADMIN_ROLE. Operational roles:
 *      - VERIFIER_ROLE: can register assets and attest them.
 *      - MARKETPLACE_ROLE: reserved for the AssetMarketplace contract so it can
 *        move asset ownership when a listing is filled.
 */
contract AssetRegistry is AccessControl, Pausable {
    bytes32 public constant ADMIN_ROLE = DEFAULT_ADMIN_ROLE;
    bytes32 public constant VERIFIER_ROLE = keccak256("VERIFIER_ROLE");

    enum AssetStatus {
        None,
        Active,
        Locked,
        Revoked,
        Archived
    }

    struct Asset {
        uint256 id;
        string assetRef;
        string name;
        string categoryId;
        string assetTypeId;
        string metadataCID;
        address owner;
        address verifier;
        AssetStatus status;
        bool verified;
        uint64 registeredAt;
        uint64 updatedAt;
    }

    struct Verifier {
        address account;
        string name;
        string region;
        bool active;
        uint64 addedAt;
        uint256 attestations;
    }

    struct Category {
        string id;
        string name;
        string description;
        bool active;
        uint64 addedAt;
    }

    struct AssetType {
        string id;
        string name;
        string categoryId;
        bool active;
        uint64 addedAt;
    }

    struct Stats {
        uint256 totalAssets;
        uint256 activeAssets;
        uint256 lockedAssets;
        uint256 revokedAssets;
        uint256 archivedAssets;
        uint256 totalVerifiers;
        uint256 totalCategories;
        uint256 totalAssetTypes;
        uint256 totalAttestations;
    }

    // Storage

    mapping(uint256 => Asset) private _assets;
    uint256[] private _assetIds;
    mapping(bytes32 => uint256) private _referenceIndex; // keccak256(lowercase assetRef) => asset id
    mapping(address => uint256[]) private _assetsByOwner;

    mapping(address => Verifier) private _verifiers;
    address[] private _verifierAccounts;
    uint256 private _activeVerifiers;
    uint256 private _totalAttestations;

    mapping(bytes32 => Category) private _categories;
    string[] private _categoryIds;

    mapping(bytes32 => AssetType) private _assetTypes;
    string[] private _assetTypeIds;

    address public passport;
    address public marketplace;
    string public registryName;

    uint256 public activeCount;
    uint256 public lockedCount;
    uint256 public revokedCount;
    uint256 public archivedCount;

    // Events

    event VerifierAdded(address indexed account, string name, string region, uint64 timestamp);
    event VerifierRemoved(address indexed account, uint64 timestamp);
    event VerifierStatusChanged(address indexed account, bool active, uint64 timestamp);

    event CategoryAdded(string id, string name, uint64 timestamp);
    event CategoryRemoved(string id, uint64 timestamp);
    event AssetTypeAdded(string id, string name, string categoryId, uint64 timestamp);
    event AssetTypeRemoved(string id, uint64 timestamp);

    event AssetRegistered(
        uint256 indexed assetId,
        string assetRef,
        address indexed owner,
        address indexed verifier,
        string categoryId,
        string assetTypeId,
        string metadataCID,
        uint64 timestamp
    );
    event AssetVerified(uint256 indexed assetId, address indexed verifier, string note, uint64 timestamp);
    event AssetMetadataUpdated(uint256 indexed assetId, string metadataCID, uint64 timestamp);
    event AssetStatusChanged(
        uint256 indexed assetId,
        AssetStatus previousStatus,
        AssetStatus newStatus,
        string reason,
        address indexed operator,
        uint64 timestamp
    );
    event AssetOwnerChanged(uint256 indexed assetId, address indexed previousOwner, address indexed newOwner, uint64 timestamp);

    event PassportUpdated(address indexed passport, uint64 timestamp);
    event MarketplaceUpdated(address indexed marketplace, uint64 timestamp);
    event RegistrySettingsUpdated(string registryName, uint64 timestamp);
    event Paused(address account, uint64 timestamp);
    event Unpaused(address account, uint64 timestamp);

    // Errors

    error ZeroAddress();
    error EmptyString();
    error AlreadyExists();
    error NotFound();
    error InvalidStatus();
    error UnknownCategory();
    error UnknownAssetType();
    error CategoryMismatch();
    error ReferenceInUse();
    error NotAssetOwner();
    error NotAuthorized();

    // Construction

    constructor(string memory name_) {
        registryName = name_;
        _grantRole(DEFAULT_ADMIN_ROLE, msg.sender);
    }

    modifier onlyAdmin() {
        if (!hasRole(DEFAULT_ADMIN_ROLE, msg.sender)) revert NotAuthorized();
        _;
    }

    // Configuration

    function setPassport(address passport_) external onlyAdmin {
        if (passport_ == address(0)) revert ZeroAddress();
        passport = passport_;
        emit PassportUpdated(passport_, uint64(block.timestamp));
    }

    function setMarketplace(address marketplace_) external onlyAdmin {
        if (marketplace_ == address(0)) revert ZeroAddress();
        marketplace = marketplace_;
        emit MarketplaceUpdated(marketplace_, uint64(block.timestamp));
    }

    function setRegistryName(string calldata name_) external onlyAdmin {
        if (bytes(name_).length == 0) revert EmptyString();
        registryName = name_;
        emit RegistrySettingsUpdated(name_, uint64(block.timestamp));
    }

    function pause() external onlyAdmin {
        _pause();
        emit Paused(msg.sender, uint64(block.timestamp));
    }

    function unpause() external onlyAdmin {
        _unpause();
        emit Unpaused(msg.sender, uint64(block.timestamp));
    }

    // Verifier management

    function addVerifier(address account, string calldata name, string calldata region) external onlyAdmin {
        if (account == address(0)) revert ZeroAddress();
        if (bytes(name).length == 0) revert EmptyString();
        Verifier storage verifier = _verifiers[account];
        if (verifier.addedAt != 0) revert AlreadyExists();

        verifier.account = account;
        verifier.name = name;
        verifier.region = region;
        verifier.active = true;
        verifier.addedAt = uint64(block.timestamp);
        _verifierAccounts.push(account);
        _activeVerifiers += 1;
        _grantRole(VERIFIER_ROLE, account);

        emit VerifierAdded(account, name, region, uint64(block.timestamp));
    }

    function removeVerifier(address account) external onlyAdmin {
        Verifier storage verifier = _verifiers[account];
        if (verifier.addedAt == 0) revert NotFound();
        verifier.active = false;
        if (_activeVerifiers > 0) _activeVerifiers -= 1;
        _revokeRole(VERIFIER_ROLE, account);
        emit VerifierRemoved(account, uint64(block.timestamp));
    }

    function setVerifierStatus(address account, bool active) external onlyAdmin {
        Verifier storage verifier = _verifiers[account];
        if (verifier.addedAt == 0) revert NotFound();
        if (verifier.active == active) revert InvalidStatus();
        verifier.active = active;
        if (active) {
            _activeVerifiers += 1;
            _grantRole(VERIFIER_ROLE, account);
        } else {
            if (_activeVerifiers > 0) _activeVerifiers -= 1;
            _revokeRole(VERIFIER_ROLE, account);
        }
        emit VerifierStatusChanged(account, active, uint64(block.timestamp));
    }

    function isVerifier(address account) public view returns (bool) {
        return _verifiers[account].active;
    }

    function getVerifier(address account) external view returns (Verifier memory) {
        return _verifiers[account];
    }

    function listVerifiers() external view returns (Verifier[] memory list) {
        list = new Verifier[](_verifierAccounts.length);
        for (uint256 i = 0; i < _verifierAccounts.length; i++) {
            list[i] = _verifiers[_verifierAccounts[i]];
        }
    }

    function totalVerifiers() external view returns (uint256) {
        return _verifierAccounts.length;
    }

    function activeVerifiers() external view returns (uint256) {
        return _activeVerifiers;
    }

    // Category management

    function addCategory(string calldata id, string calldata name, string calldata description) external onlyAdmin {
        if (bytes(id).length == 0 || bytes(name).length == 0) revert EmptyString();
        bytes32 key = keccak256(bytes(id));
        if (_categories[key].addedAt != 0) revert AlreadyExists();

        _categories[key] = Category({
            id: id,
            name: name,
            description: description,
            active: true,
            addedAt: uint64(block.timestamp)
        });
        _categoryIds.push(id);
        emit CategoryAdded(id, name, uint64(block.timestamp));
    }

    function removeCategory(string calldata id) external onlyAdmin {
        bytes32 key = keccak256(bytes(id));
        Category storage category = _categories[key];
        if (category.addedAt == 0) revert NotFound();
        if (!category.active) revert InvalidStatus();
        category.active = false;
        emit CategoryRemoved(id, uint64(block.timestamp));
    }

    function listCategories() external view returns (Category[] memory list) {
        list = new Category[](_categoryIds.length);
        for (uint256 i = 0; i < _categoryIds.length; i++) {
            list[i] = _categories[keccak256(bytes(_categoryIds[i]))];
        }
    }

    function getCategory(string calldata id) external view returns (Category memory) {
        return _categories[keccak256(bytes(id))];
    }

    function totalCategories() external view returns (uint256) {
        return _categoryIds.length;
    }

    // Asset type management

    function addAssetType(string calldata id, string calldata name, string calldata categoryId) external onlyAdmin {
        if (bytes(id).length == 0 || bytes(name).length == 0) revert EmptyString();
        bytes32 key = keccak256(bytes(id));
        if (_assetTypes[key].addedAt != 0) revert AlreadyExists();
        if (_categories[keccak256(bytes(categoryId))].addedAt == 0) revert UnknownCategory();

        _assetTypes[key] = AssetType({
            id: id,
            name: name,
            categoryId: categoryId,
            active: true,
            addedAt: uint64(block.timestamp)
        });
        _assetTypeIds.push(id);
        emit AssetTypeAdded(id, name, categoryId, uint64(block.timestamp));
    }

    function removeAssetType(string calldata id) external onlyAdmin {
        bytes32 key = keccak256(bytes(id));
        AssetType storage assetType = _assetTypes[key];
        if (assetType.addedAt == 0) revert NotFound();
        if (!assetType.active) revert InvalidStatus();
        assetType.active = false;
        emit AssetTypeRemoved(id, uint64(block.timestamp));
    }

    function listAssetTypes() external view returns (AssetType[] memory list) {
        list = new AssetType[](_assetTypeIds.length);
        for (uint256 i = 0; i < _assetTypeIds.length; i++) {
            list[i] = _assetTypes[keccak256(bytes(_assetTypeIds[i]))];
        }
    }

    function getAssetType(string calldata id) external view returns (AssetType memory) {
        return _assetTypes[keccak256(bytes(id))];
    }

    function totalAssetTypes() external view returns (uint256) {
        return _assetTypeIds.length;
    }

    // Asset lifecycle

    function registerAsset(
        string calldata assetRef,
        string calldata name,
        string calldata categoryId,
        string calldata assetTypeId,
        string calldata metadataCID,
        address assetOwner
    ) external whenNotPaused returns (uint256 assetId) {
        bool callerIsVerifier = isVerifier(msg.sender);
        if (!callerIsVerifier && !hasRole(DEFAULT_ADMIN_ROLE, msg.sender)) revert NotAuthorized();
        if (bytes(assetRef).length == 0 || bytes(name).length == 0) revert EmptyString();

        Category storage category = _categories[keccak256(bytes(categoryId))];
        if (category.addedAt == 0 || !category.active) revert UnknownCategory();

        AssetType storage assetType = _assetTypes[keccak256(bytes(assetTypeId))];
        if (assetType.addedAt == 0 || !assetType.active) revert UnknownAssetType();
        if (keccak256(bytes(assetType.categoryId)) != keccak256(bytes(categoryId))) revert CategoryMismatch();

        bytes32 referenceKey = keccak256(bytes(assetRef));
        if (_referenceIndex[referenceKey] != 0) revert ReferenceInUse();

        address owner_ = assetOwner == address(0) ? msg.sender : assetOwner;
        assetId = _assetIds.length + 1;

        _assets[assetId] = Asset({
            id: assetId,
            assetRef: assetRef,
            name: name,
            categoryId: categoryId,
            assetTypeId: assetTypeId,
            metadataCID: metadataCID,
            owner: owner_,
            verifier: callerIsVerifier ? msg.sender : address(0),
            status: AssetStatus.Active,
            verified: callerIsVerifier,
            registeredAt: uint64(block.timestamp),
            updatedAt: uint64(block.timestamp)
        });

        _assetIds.push(assetId);
        _referenceIndex[referenceKey] = assetId;
        _assetsByOwner[owner_].push(assetId);
        activeCount += 1;

        if (callerIsVerifier) {
            _verifiers[msg.sender].attestations += 1;
            _totalAttestations += 1;
        }

        if (passport != address(0)) {
            IAssetPassport(passport).mintPassport(owner_, assetId, metadataCID);
        }

        emit AssetRegistered(
            assetId,
            assetRef,
            owner_,
            callerIsVerifier ? msg.sender : address(0),
            categoryId,
            assetTypeId,
            metadataCID,
            uint64(block.timestamp)
        );
    }

    function verifyAsset(uint256 assetId, string calldata note) external whenNotPaused {
        if (!isVerifier(msg.sender) && !hasRole(DEFAULT_ADMIN_ROLE, msg.sender)) revert NotAuthorized();
        Asset storage asset = _assets[assetId];
        if (asset.registeredAt == 0) revert NotFound();
        if (asset.status != AssetStatus.Active) revert InvalidStatus();
        if (asset.verified) revert InvalidStatus();

        asset.verified = true;
        asset.verifier = msg.sender;
        asset.updatedAt = uint64(block.timestamp);
        _verifiers[msg.sender].attestations += 1;
        _totalAttestations += 1;

        emit AssetVerified(assetId, msg.sender, note, uint64(block.timestamp));
    }

    function updateAssetMetadata(uint256 assetId, string calldata metadataCID) external {
        Asset storage asset = _assets[assetId];
        if (asset.registeredAt == 0) revert NotFound();
        bool isAdmin = hasRole(DEFAULT_ADMIN_ROLE, msg.sender);
        if (!isAdmin && msg.sender != asset.owner && msg.sender != asset.verifier) revert NotAuthorized();
        asset.metadataCID = metadataCID;
        asset.updatedAt = uint64(block.timestamp);
        emit AssetMetadataUpdated(assetId, metadataCID, uint64(block.timestamp));
    }

    function lockAsset(uint256 assetId, string calldata reason) external onlyAdmin whenNotPaused {
        _setStatus(assetId, AssetStatus.Locked, reason);
    }

    function unlockAsset(uint256 assetId, string calldata reason) external onlyAdmin whenNotPaused {
        _setStatus(assetId, AssetStatus.Active, reason);
    }

    function revokeAsset(uint256 assetId, string calldata reason) external onlyAdmin whenNotPaused {
        _setStatus(assetId, AssetStatus.Revoked, reason);
    }

    function archiveAsset(uint256 assetId, string calldata reason) external onlyAdmin whenNotPaused {
        _setStatus(assetId, AssetStatus.Archived, reason);
    }

    function _setStatus(uint256 assetId, AssetStatus newStatus, string memory reason) private {
        Asset storage asset = _assets[assetId];
        if (asset.registeredAt == 0) revert NotFound();
        AssetStatus previous = asset.status;
        if (previous == newStatus) revert InvalidStatus();

        if (newStatus == AssetStatus.Active && previous != AssetStatus.Locked) revert InvalidStatus();
        if (newStatus == AssetStatus.Locked && previous != AssetStatus.Active) revert InvalidStatus();
        if (newStatus == AssetStatus.Revoked && previous != AssetStatus.Active && previous != AssetStatus.Locked) {
            revert InvalidStatus();
        }

        _decrementCounter(previous);
        _incrementCounter(newStatus);
        asset.status = newStatus;
        asset.updatedAt = uint64(block.timestamp);

        emit AssetStatusChanged(assetId, previous, newStatus, reason, msg.sender, uint64(block.timestamp));
    }

    function _incrementCounter(AssetStatus status) private {
        if (status == AssetStatus.Active) activeCount += 1;
        else if (status == AssetStatus.Locked) lockedCount += 1;
        else if (status == AssetStatus.Revoked) revokedCount += 1;
        else if (status == AssetStatus.Archived) archivedCount += 1;
    }

    function _decrementCounter(AssetStatus status) private {
        if (status == AssetStatus.Active && activeCount > 0) activeCount -= 1;
        else if (status == AssetStatus.Locked && lockedCount > 0) lockedCount -= 1;
        else if (status == AssetStatus.Revoked && revokedCount > 0) revokedCount -= 1;
        else if (status == AssetStatus.Archived && archivedCount > 0) archivedCount -= 1;
    }

    function setAssetOwner(uint256 assetId, address newOwner) external {
        if (msg.sender != marketplace) revert NotAuthorized();
        if (newOwner == address(0)) revert ZeroAddress();
        Asset storage asset = _assets[assetId];
        if (asset.registeredAt == 0) revert NotFound();
        address previous = asset.owner;
        asset.owner = newOwner;
        asset.updatedAt = uint64(block.timestamp);
        _assetsByOwner[newOwner].push(assetId);
        emit AssetOwnerChanged(assetId, previous, newOwner, uint64(block.timestamp));
    }

    // Views

    function getAsset(uint256 assetId) external view returns (Asset memory) {
        return _assets[assetId];
    }

    function assetExists(uint256 assetId) external view returns (bool) {
        return _assets[assetId].registeredAt != 0;
    }

    function assetStatus(uint256 assetId) external view returns (AssetStatus) {
        return _assets[assetId].status;
    }

    function totalAssets() external view returns (uint256) {
        return _assetIds.length;
    }

    function metadataCIDOf(uint256 assetId) external view returns (string memory) {
        return _assets[assetId].metadataCID;
    }

    function ownerOfAsset(uint256 assetId) external view returns (address) {
        return _assets[assetId].owner;
    }

    function isTransferable(uint256 assetId) external view returns (bool) {
        return _assets[assetId].status == AssetStatus.Active;
    }

    function isVerified(uint256 assetId) external view returns (bool) {
        return _assets[assetId].verified;
    }

    function assetIdAt(uint256 index) external view returns (uint256) {
        return _assetIds[index];
    }

    function listAssets(uint256 offset, uint256 limit) external view returns (Asset[] memory page) {
        uint256 total = _assetIds.length;
        if (offset >= total || limit == 0) return new Asset[](0);
        uint256 end = offset + limit;
        if (end > total) end = total;
        page = new Asset[](end - offset);
        for (uint256 i = offset; i < end; i++) {
            page[i - offset] = _assets[_assetIds[i]];
        }
    }

    function assetsOf(address account) external view returns (uint256[] memory) {
        return _assetsByOwner[account];
    }

    function stats() external view returns (Stats memory) {
        return
            Stats({
                totalAssets: _assetIds.length,
                activeAssets: activeCount,
                lockedAssets: lockedCount,
                revokedAssets: revokedCount,
                archivedAssets: archivedCount,
                totalVerifiers: _verifierAccounts.length,
                totalCategories: _categoryIds.length,
                totalAssetTypes: _assetTypeIds.length,
                totalAttestations: _totalAttestations
            });
    }
}

interface IAssetPassport {
    function mintPassport(address to, uint256 assetId, string calldata metadataCID) external;
}
