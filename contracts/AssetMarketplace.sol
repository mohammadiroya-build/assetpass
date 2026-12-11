// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {IERC721} from "@openzeppelin/contracts/token/ERC721/IERC721.sol";

interface IAssetRegistryMarket {
    function ownerOfAsset(uint256 assetId) external view returns (address);

    function isTransferable(uint256 assetId) external view returns (bool);

    function isVerified(uint256 assetId) external view returns (bool);

    function setAssetOwner(uint256 assetId, address newOwner) external;
}

/**
 * @title AssetMarketplace
 * @notice Fixed-price secondary market for asset passports. Only verified and
 *         active assets can be listed. The protocol fee is paid to a treasury
 *         address controlled by the admin.
 */
contract AssetMarketplace is AccessControl, ReentrancyGuard, Pausable {
    struct Listing {
        uint256 id;
        uint256 assetId;
        address seller;
        uint256 price;
        bool active;
        bool cancelledByAdmin;
        uint64 createdAt;
        uint64 updatedAt;
    }

    IAssetRegistryMarket public registry;
    IERC721 public passport;

    uint256 public feeBps = 250;
    uint256 public constant MAX_FEE_BPS = 1000;
    uint256 public constant BPS_DENOMINATOR = 10_000;
    address public feeRecipient;
    uint256 public totalVolume;
    uint256 public totalSales;

    mapping(uint256 => Listing) private _listings;
    uint256[] private _listingIds;
    mapping(uint256 => uint256) private _activeListingForAsset;
    mapping(address => uint256[]) private _listingsBySeller;
    mapping(uint256 => uint256[]) private _listingsByAsset;

    event ListingCreated(
        uint256 indexed listingId,
        uint256 indexed assetId,
        address indexed seller,
        uint256 price,
        uint64 timestamp
    );
    event ListingPriceUpdated(uint256 indexed listingId, uint256 previousPrice, uint256 newPrice, uint64 timestamp);
    event ListingCancelled(uint256 indexed listingId, address indexed seller, string reason, uint64 timestamp);
    event ListingFilled(
        uint256 indexed listingId,
        uint256 indexed assetId,
        address indexed seller,
        address buyer,
        uint256 price,
        uint256 fee,
        uint64 timestamp
    );
    event FeesUpdated(uint256 feeBps, uint64 timestamp);
    event FeeRecipientUpdated(address indexed recipient, uint64 timestamp);

    error NotAssetOwner();
    error NotSeller();
    error PriceZero();
    error AlreadyListed();
    error UnknownListing();
    error ListingInactive();
    error InvalidPrice();
    error NotApproved();
    error AssetNotTransferable();
    error AssetNotVerified();
    error FeeTooHigh();
    error SellerCannotBuy();
    error IncorrectValue();
    error TransferFailed();
    error ZeroAddress();
    error NotAuthorized();

    constructor(address admin, address registry_, address passport_, address feeRecipient_) {
        if (registry_ == address(0) || passport_ == address(0) || feeRecipient_ == address(0)) revert ZeroAddress();
        registry = IAssetRegistryMarket(registry_);
        passport = IERC721(passport_);
        feeRecipient = feeRecipient_;
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
    }

    modifier onlyAdmin() {
        if (!hasRole(DEFAULT_ADMIN_ROLE, msg.sender)) revert NotAuthorized();
        _;
    }

    // Trading

    function createListing(uint256 assetId, uint256 price) external whenNotPaused returns (uint256 listingId) {
        if (price == 0) revert PriceZero();
        if (registry.ownerOfAsset(assetId) != msg.sender) revert NotAssetOwner();
        if (!registry.isTransferable(assetId)) revert AssetNotTransferable();
        if (!registry.isVerified(assetId)) revert AssetNotVerified();
        if (!_isApproved(assetId, msg.sender)) revert NotApproved();
        if (_activeListingForAsset[assetId] != 0) revert AlreadyListed();

        listingId = _listingIds.length + 1;
        _listings[listingId] = Listing({
            id: listingId,
            assetId: assetId,
            seller: msg.sender,
            price: price,
            active: true,
            cancelledByAdmin: false,
            createdAt: uint64(block.timestamp),
            updatedAt: uint64(block.timestamp)
        });
        _listingIds.push(listingId);
        _activeListingForAsset[assetId] = listingId;
        _listingsBySeller[msg.sender].push(listingId);
        _listingsByAsset[assetId].push(listingId);

        emit ListingCreated(listingId, assetId, msg.sender, price, uint64(block.timestamp));
    }

    function updateListingPrice(uint256 listingId, uint256 newPrice) external whenNotPaused {
        Listing storage listing = _listings[listingId];
        if (listing.id == 0) revert UnknownListing();
        if (listing.seller != msg.sender) revert NotSeller();
        if (!listing.active) revert ListingInactive();
        if (newPrice == 0) revert InvalidPrice();

        uint256 previous = listing.price;
        listing.price = newPrice;
        listing.updatedAt = uint64(block.timestamp);
        emit ListingPriceUpdated(listingId, previous, newPrice, uint64(block.timestamp));
    }

    function cancelListing(uint256 listingId) external whenNotPaused {
        Listing storage listing = _listings[listingId];
        if (listing.id == 0) revert UnknownListing();
        if (listing.seller != msg.sender) revert NotSeller();
        if (!listing.active) revert ListingInactive();
        _cancel(listingId, "seller");
    }

    function adminCancelListing(uint256 listingId, string calldata reason) external onlyAdmin {
        Listing storage listing = _listings[listingId];
        if (listing.id == 0) revert UnknownListing();
        if (!listing.active) revert ListingInactive();
        listing.cancelledByAdmin = true;
        _cancel(listingId, reason);
    }

    function _cancel(uint256 listingId, string memory reason) private {
        Listing storage listing = _listings[listingId];
        listing.active = false;
        listing.updatedAt = uint64(block.timestamp);
        delete _activeListingForAsset[listing.assetId];
        emit ListingCancelled(listingId, listing.seller, reason, uint64(block.timestamp));
    }

    function buy(uint256 listingId) external payable nonReentrant whenNotPaused {
        Listing storage listing = _listings[listingId];
        if (listing.id == 0) revert UnknownListing();
        if (!listing.active) revert ListingInactive();
        if (listing.seller == msg.sender) revert SellerCannotBuy();
        if (msg.value != listing.price) revert IncorrectValue();
        if (!registry.isTransferable(listing.assetId)) revert AssetNotTransferable();

        uint256 price = listing.price;
        address seller = listing.seller;
        uint256 assetId = listing.assetId;
        uint256 fee = (price * feeBps) / BPS_DENOMINATOR;
        uint256 sellerProceeds = price - fee;

        listing.active = false;
        listing.updatedAt = uint64(block.timestamp);
        delete _activeListingForAsset[assetId];
        totalVolume += price;
        totalSales += 1;

        registry.setAssetOwner(assetId, msg.sender);
        passport.transferFrom(seller, msg.sender, assetId);

        if (fee > 0) {
            (bool feeOk, ) = payable(feeRecipient).call{value: fee}("");
            if (!feeOk) revert TransferFailed();
        }
        (bool sellerOk, ) = payable(seller).call{value: sellerProceeds}("");
        if (!sellerOk) revert TransferFailed();

        emit ListingFilled(listingId, assetId, seller, msg.sender, price, fee, uint64(block.timestamp));
    }

    function _isApproved(uint256 assetId, address owner_) private view returns (bool) {
        return passport.getApproved(assetId) == address(this) || passport.isApprovedForAll(owner_, address(this));
    }

    // Admin

    function setFee(uint256 feeBps_) external onlyAdmin {
        if (feeBps_ > MAX_FEE_BPS) revert FeeTooHigh();
        feeBps = feeBps_;
        emit FeesUpdated(feeBps_, uint64(block.timestamp));
    }

    function setFeeRecipient(address recipient) external onlyAdmin {
        if (recipient == address(0)) revert ZeroAddress();
        feeRecipient = recipient;
        emit FeeRecipientUpdated(recipient, uint64(block.timestamp));
    }

    function pause() external onlyAdmin {
        _pause();
    }

    function unpause() external onlyAdmin {
        _unpause();
    }

    // Views

    function getListing(uint256 listingId) external view returns (Listing memory) {
        return _listings[listingId];
    }

    function totalListings() external view returns (uint256) {
        return _listingIds.length;
    }

    function activeListingFor(uint256 assetId) external view returns (uint256) {
        return _activeListingForAsset[assetId];
    }

    function listListings(uint256 offset, uint256 limit) external view returns (Listing[] memory page) {
        uint256 total = _listingIds.length;
        if (offset >= total || limit == 0) return new Listing[](0);
        uint256 end = offset + limit;
        if (end > total) end = total;
        page = new Listing[](end - offset);
        for (uint256 i = offset; i < end; i++) {
            page[i - offset] = _listings[_listingIds[i]];
        }
    }

    function listActiveListings(uint256 offset, uint256 limit) external view returns (Listing[] memory page) {
        uint256 total = _listingIds.length;
        if (offset >= total || limit == 0) return new Listing[](0);

        uint256 count;
        for (uint256 i = offset; i < total && count < limit; i++) {
            if (_listings[_listingIds[i]].active) count += 1;
        }
        page = new Listing[](count);
        uint256 cursor;
        for (uint256 i = offset; i < total && cursor < count; i++) {
            Listing memory listing = _listings[_listingIds[i]];
            if (listing.active) {
                page[cursor] = listing;
                cursor += 1;
            }
        }
    }

    function listingsOf(address seller) external view returns (uint256[] memory) {
        return _listingsBySeller[seller];
    }

    function historyOfAsset(uint256 assetId) external view returns (uint256[] memory) {
        return _listingsByAsset[assetId];
    }
}
