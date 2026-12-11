// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";

interface IAssetRegistryInsurance {
    function ownerOfAsset(uint256 assetId) external view returns (address);

    function isVerified(uint256 assetId) external view returns (bool);

    function assetStatus(uint256 assetId) external view returns (uint8);
}

/**
 * @title AssetInsurance
 * @notice Insurer directory, asset policies and the full claims workflow
 *         (submit -> review -> approve / reject -> pay).
 */
contract AssetInsurance is AccessControl, ReentrancyGuard, Pausable {
    enum ClaimStatus {
        None,
        Pending,
        UnderReview,
        Approved,
        Rejected,
        Paid
    }

    struct Insurer {
        address account;
        string name;
        string license;
        uint256 capacity;
        uint256 funds;
        bool active;
        uint64 addedAt;
        uint256 policiesIssued;
        uint256 claimsPaid;
    }

    struct Policy {
        uint256 id;
        uint256 assetId;
        address holder;
        address insurer;
        uint256 coverage;
        uint256 premium;
        uint256 claimed;
        uint64 startAt;
        uint64 endAt;
        bool active;
        uint64 createdAt;
    }

    struct Claim {
        uint256 id;
        uint256 policyId;
        uint256 assetId;
        address claimant;
        address insurer;
        uint256 amount;
        string evidenceCID;
        string description;
        ClaimStatus status;
        address reviewer;
        string reviewNote;
        uint64 submittedAt;
        uint64 reviewedAt;
        uint64 settledAt;
    }

    struct Stats {
        uint256 totalInsurers;
        uint256 activeInsurers;
        uint256 totalPolicies;
        uint256 activePolicies;
        uint256 totalClaims;
        uint256 pendingClaims;
        uint256 approvedClaims;
        uint256 paidClaims;
        uint256 totalCoverage;
        uint256 totalPaid;
    }

    IAssetRegistryInsurance public registry;

    mapping(address => Insurer) private _insurers;
    address[] private _insurerAccounts;

    mapping(uint256 => Policy) private _policies;
    uint256[] private _policyIds;
    mapping(address => uint256[]) private _policiesOf;

    mapping(uint256 => Claim) private _claims;
    uint256[] private _claimIds;
    mapping(uint256 => uint256[]) private _claimsByPolicy;

    uint256 public totalCoverage;
    uint256 public totalPaid;

    event InsurerAdded(address indexed account, string name, string license, uint256 capacity, uint64 timestamp);
    event InsurerRemoved(address indexed account, uint64 timestamp);
    event InsurerStatusChanged(address indexed account, bool active, uint64 timestamp);
    event InsurerFunded(address indexed account, uint256 amount, uint256 balance, uint64 timestamp);
    event InsurerWithdrawn(address indexed account, uint256 amount, uint256 balance, uint64 timestamp);

    event PolicyIssued(
        uint256 indexed policyId,
        uint256 indexed assetId,
        address indexed holder,
        address insurer,
        uint256 coverage,
        uint256 premium,
        uint64 endAt,
        uint64 timestamp
    );
    event PolicyCancelled(uint256 indexed policyId, string reason, uint64 timestamp);

    event ClaimSubmitted(
        uint256 indexed claimId,
        uint256 indexed policyId,
        uint256 indexed assetId,
        address claimant,
        uint256 amount,
        string evidenceCID,
        uint64 timestamp
    );
    event ClaimReviewed(uint256 indexed claimId, address indexed reviewer, string note, uint64 timestamp);
    event ClaimApproved(uint256 indexed claimId, address indexed reviewer, uint64 timestamp);
    event ClaimRejected(uint256 indexed claimId, address indexed reviewer, string reason, uint64 timestamp);
    event ClaimPaid(uint256 indexed claimId, address indexed claimant, uint256 amount, uint64 timestamp);

    error ZeroAddress();
    error EmptyString();
    error AlreadyExists();
    error NotFound();
    error NotAuthorized();
    error InvalidStatus();
    error InsurerInactive();
    error NotAssetOwner();
    error AssetNotEligible();
    error ExceedsCapacity();
    error ExceedsCoverage();
    error IncorrectValue();
    error InsufficientFunds();
    error TransferFailed();
    error ClaimWindowClosed();

    constructor(address admin, address registry_) {
        if (registry_ == address(0)) revert ZeroAddress();
        registry = IAssetRegistryInsurance(registry_);
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
    }

    modifier onlyAdmin() {
        if (!hasRole(DEFAULT_ADMIN_ROLE, msg.sender)) revert NotAuthorized();
        _;
    }

    modifier onlyInsurerOrAdmin(address insurer) {
        if (!hasRole(DEFAULT_ADMIN_ROLE, msg.sender) && msg.sender != insurer) revert NotAuthorized();
        _;
    }

    // Insurer management

    function addInsurer(
        address account,
        string calldata name,
        string calldata license,
        uint256 capacity
    ) external onlyAdmin {
        if (account == address(0)) revert ZeroAddress();
        if (bytes(name).length == 0) revert EmptyString();
        Insurer storage insurer = _insurers[account];
        if (insurer.addedAt != 0) revert AlreadyExists();

        insurer.account = account;
        insurer.name = name;
        insurer.license = license;
        insurer.capacity = capacity;
        insurer.active = true;
        insurer.addedAt = uint64(block.timestamp);
        _insurerAccounts.push(account);

        emit InsurerAdded(account, name, license, capacity, uint64(block.timestamp));
    }

    function removeInsurer(address account) external onlyAdmin {
        Insurer storage insurer = _insurers[account];
        if (insurer.addedAt == 0) revert NotFound();
        insurer.active = false;
        emit InsurerRemoved(account, uint64(block.timestamp));
    }

    function setInsurerStatus(address account, bool active) external onlyAdmin {
        Insurer storage insurer = _insurers[account];
        if (insurer.addedAt == 0) revert NotFound();
        if (insurer.active == active) revert InvalidStatus();
        insurer.active = active;
        emit InsurerStatusChanged(account, active, uint64(block.timestamp));
    }

    function setInsurerCapacity(address account, uint256 capacity) external onlyAdmin {
        Insurer storage insurer = _insurers[account];
        if (insurer.addedAt == 0) revert NotFound();
        insurer.capacity = capacity;
    }

    function fundInsurer() external payable {
        Insurer storage insurer = _insurers[msg.sender];
        if (insurer.addedAt == 0) revert NotFound();
        if (msg.value == 0) revert IncorrectValue();
        insurer.funds += msg.value;
        emit InsurerFunded(msg.sender, msg.value, insurer.funds, uint64(block.timestamp));
    }

    function withdrawFunds(uint256 amount) external nonReentrant {
        Insurer storage insurer = _insurers[msg.sender];
        if (insurer.addedAt == 0) revert NotFound();
        if (insurer.funds < amount) revert InsufficientFunds();
        insurer.funds -= amount;
        (bool ok, ) = payable(msg.sender).call{value: amount}("");
        if (!ok) revert TransferFailed();
        emit InsurerWithdrawn(msg.sender, amount, insurer.funds, uint64(block.timestamp));
    }

    function getInsurer(address account) external view returns (Insurer memory) {
        return _insurers[account];
    }

    function isInsurer(address account) external view returns (bool) {
        return _insurers[account].active;
    }

    function listInsurers() external view returns (Insurer[] memory list) {
        list = new Insurer[](_insurerAccounts.length);
        for (uint256 i = 0; i < _insurerAccounts.length; i++) {
            list[i] = _insurers[_insurerAccounts[i]];
        }
    }

    // Policies

    function issuePolicy(
        uint256 assetId,
        address holder,
        uint256 coverage,
        uint256 premium,
        uint64 durationDays
    ) external payable whenNotPaused returns (uint256 policyId) {
        address insurer = msg.sender;
        Insurer storage insurerRecord = _insurers[insurer];
        if (insurerRecord.addedAt == 0 || !insurerRecord.active) revert InsurerInactive();

        if (holder == address(0)) revert ZeroAddress();
        if (coverage == 0 || durationDays == 0) revert InvalidStatus();
        if (coverage > insurerRecord.capacity) revert ExceedsCapacity();
        if (msg.value != premium) revert IncorrectValue();
        if (registry.ownerOfAsset(assetId) != holder) revert NotAssetOwner();
        if (!registry.isVerified(assetId)) revert AssetNotEligible();
        uint8 status = registry.assetStatus(assetId);
        if (status != 1) revert AssetNotEligible();

        policyId = _policyIds.length + 1;
        uint64 startAt = uint64(block.timestamp);
        uint64 endAt = startAt + (durationDays * 1 days);

        _policies[policyId] = Policy({
            id: policyId,
            assetId: assetId,
            holder: holder,
            insurer: insurer,
            coverage: coverage,
            premium: premium,
            claimed: 0,
            startAt: startAt,
            endAt: endAt,
            active: true,
            createdAt: startAt
        });
        _policyIds.push(policyId);
        _policiesOf[holder].push(policyId);
        insurerRecord.policiesIssued += 1;
        insurerRecord.funds += msg.value;
        totalCoverage += coverage;

        emit PolicyIssued(policyId, assetId, holder, insurer, coverage, premium, endAt, startAt);
    }

    function cancelPolicy(uint256 policyId, string calldata reason) external onlyInsurerOrAdmin(_policies[policyId].insurer) {
        Policy storage policy = _policies[policyId];
        if (policy.id == 0) revert NotFound();
        if (!policy.active) revert InvalidStatus();
        policy.active = false;
        policy.endAt = uint64(block.timestamp);
        if (totalCoverage >= policy.coverage) totalCoverage -= policy.coverage;
        emit PolicyCancelled(policyId, reason, uint64(block.timestamp));
    }

    function getPolicy(uint256 policyId) external view returns (Policy memory) {
        return _policies[policyId];
    }

    function policiesOf(address holder) external view returns (uint256[] memory) {
        return _policiesOf[holder];
    }

    function totalPolicies() external view returns (uint256) {
        return _policyIds.length;
    }

    function listPolicies(uint256 offset, uint256 limit) external view returns (Policy[] memory page) {
        uint256 total = _policyIds.length;
        if (offset >= total || limit == 0) return new Policy[](0);
        uint256 end = offset + limit;
        if (end > total) end = total;
        page = new Policy[](end - offset);
        for (uint256 i = offset; i < end; i++) {
            page[i - offset] = _policies[_policyIds[i]];
        }
    }

    // Claims

    function fileClaim(
        uint256 policyId,
        uint256 amount,
        string calldata evidenceCID,
        string calldata description
    ) external whenNotPaused returns (uint256 claimId) {
        Policy storage policy = _policies[policyId];
        if (policy.id == 0) revert NotFound();
        if (!policy.active) revert InvalidStatus();
        if (msg.sender != policy.holder) revert NotAuthorized();
        if (block.timestamp > policy.endAt) revert ClaimWindowClosed();
        if (amount == 0) revert InvalidStatus();
        if (policy.claimed + amount > policy.coverage) revert ExceedsCoverage();
        if (bytes(evidenceCID).length == 0) revert EmptyString();

        claimId = _claimIds.length + 1;
        _claims[claimId] = Claim({
            id: claimId,
            policyId: policyId,
            assetId: policy.assetId,
            claimant: msg.sender,
            insurer: policy.insurer,
            amount: amount,
            evidenceCID: evidenceCID,
            description: description,
            status: ClaimStatus.Pending,
            reviewer: address(0),
            reviewNote: "",
            submittedAt: uint64(block.timestamp),
            reviewedAt: 0,
            settledAt: 0
        });
        _claimIds.push(claimId);
        _claimsByPolicy[policyId].push(claimId);
        policy.claimed += amount;

        emit ClaimSubmitted(claimId, policyId, policy.assetId, msg.sender, amount, evidenceCID, uint64(block.timestamp));
    }

    function reviewClaim(uint256 claimId, string calldata note) external {
        Claim storage claim = _claims[claimId];
        if (claim.id == 0) revert NotFound();
        if (msg.sender != claim.insurer && !hasRole(DEFAULT_ADMIN_ROLE, msg.sender)) revert NotAuthorized();
        if (claim.status != ClaimStatus.Pending) revert InvalidStatus();

        claim.status = ClaimStatus.UnderReview;
        claim.reviewer = msg.sender;
        claim.reviewNote = note;
        claim.reviewedAt = uint64(block.timestamp);

        emit ClaimReviewed(claimId, msg.sender, note, uint64(block.timestamp));
    }

    function approveClaim(uint256 claimId) external {
        Claim storage claim = _claims[claimId];
        if (claim.id == 0) revert NotFound();
        if (msg.sender != claim.insurer && !hasRole(DEFAULT_ADMIN_ROLE, msg.sender)) revert NotAuthorized();
        if (claim.status != ClaimStatus.Pending && claim.status != ClaimStatus.UnderReview) revert InvalidStatus();

        claim.status = ClaimStatus.Approved;
        claim.reviewer = msg.sender;
        claim.reviewedAt = uint64(block.timestamp);

        emit ClaimApproved(claimId, msg.sender, uint64(block.timestamp));
    }

    function rejectClaim(uint256 claimId, string calldata reason) external {
        Claim storage claim = _claims[claimId];
        if (claim.id == 0) revert NotFound();
        if (msg.sender != claim.insurer && !hasRole(DEFAULT_ADMIN_ROLE, msg.sender)) revert NotAuthorized();
        if (claim.status != ClaimStatus.Pending && claim.status != ClaimStatus.UnderReview) revert InvalidStatus();

        claim.status = ClaimStatus.Rejected;
        claim.reviewer = msg.sender;
        claim.reviewNote = reason;
        claim.reviewedAt = uint64(block.timestamp);
        _releaseClaimReserve(claim.policyId, claim.amount);

        emit ClaimRejected(claimId, msg.sender, reason, uint64(block.timestamp));
    }

    function payClaim(uint256 claimId) external nonReentrant {
        Claim storage claim = _claims[claimId];
        if (claim.id == 0) revert NotFound();
        if (msg.sender != claim.insurer && !hasRole(DEFAULT_ADMIN_ROLE, msg.sender)) revert NotAuthorized();
        if (claim.status != ClaimStatus.Approved) revert InvalidStatus();

        Insurer storage insurer = _insurers[claim.insurer];
        if (insurer.funds < claim.amount) revert InsufficientFunds();
        if (address(this).balance < claim.amount) revert InsufficientFunds();

        claim.status = ClaimStatus.Paid;
        claim.settledAt = uint64(block.timestamp);
        insurer.funds -= claim.amount;
        insurer.claimsPaid += claim.amount;
        totalPaid += claim.amount;

        (bool ok, ) = payable(claim.claimant).call{value: claim.amount}("");
        if (!ok) revert TransferFailed();

        emit ClaimPaid(claimId, claim.claimant, claim.amount, uint64(block.timestamp));
    }

    function _releaseClaimReserve(uint256 policyId, uint256 amount) private {
        Policy storage policy = _policies[policyId];
        if (policy.claimed >= amount) policy.claimed -= amount;
    }

    function getClaim(uint256 claimId) external view returns (Claim memory) {
        return _claims[claimId];
    }

    function totalClaims() external view returns (uint256) {
        return _claimIds.length;
    }

    function claimsOfPolicy(uint256 policyId) external view returns (uint256[] memory) {
        return _claimsByPolicy[policyId];
    }

    function listClaims(uint256 offset, uint256 limit) external view returns (Claim[] memory page) {
        uint256 total = _claimIds.length;
        if (offset >= total || limit == 0) return new Claim[](0);
        uint256 end = offset + limit;
        if (end > total) end = total;
        page = new Claim[](end - offset);
        for (uint256 i = offset; i < end; i++) {
            page[i - offset] = _claims[_claimIds[i]];
        }
    }

    function claimsByStatus(ClaimStatus status) external view returns (Claim[] memory page) {
        uint256 total = _claimIds.length;
        uint256 count;
        for (uint256 i = 0; i < total; i++) {
            if (_claims[_claimIds[i]].status == status) count += 1;
        }
        page = new Claim[](count);
        uint256 cursor;
        for (uint256 i = 0; i < total && cursor < count; i++) {
            Claim memory claim = _claims[_claimIds[i]];
            if (claim.status == status) {
                page[cursor] = claim;
                cursor += 1;
            }
        }
    }

    function stats() external view returns (Stats memory) {
        uint256 activePolicies;
        for (uint256 i = 0; i < _policyIds.length; i++) {
            if (_policies[_policyIds[i]].active) activePolicies += 1;
        }
        uint256 pending;
        uint256 approved;
        uint256 paid;
        for (uint256 i = 0; i < _claimIds.length; i++) {
            ClaimStatus status = _claims[_claimIds[i]].status;
            if (status == ClaimStatus.Pending || status == ClaimStatus.UnderReview) pending += 1;
            else if (status == ClaimStatus.Approved) approved += 1;
            else if (status == ClaimStatus.Paid) paid += 1;
        }
        uint256 activeInsurers;
        for (uint256 i = 0; i < _insurerAccounts.length; i++) {
            if (_insurers[_insurerAccounts[i]].active) activeInsurers += 1;
        }
        return
            Stats({
                totalInsurers: _insurerAccounts.length,
                activeInsurers: activeInsurers,
                totalPolicies: _policyIds.length,
                activePolicies: activePolicies,
                totalClaims: _claimIds.length,
                pendingClaims: pending,
                approvedClaims: approved,
                paidClaims: paid,
                totalCoverage: totalCoverage,
                totalPaid: totalPaid
            });
    }
}
