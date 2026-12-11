import { Interface } from 'ethers'
import { ABIS } from './contracts'

const FRIENDLY: Array<[RegExp, string]> = [
  [/user rejected|user denied|rejected the request|ACTION_REJECTED/i, 'The transaction was rejected in the wallet'],
  [/insufficient funds/i, 'The wallet does not hold enough of the native token for gas'],
  [/AlreadyExists/i, 'That reference is already registered'],
  [/UnknownCategory/i, 'The selected category is not active on this network'],
  [/UnknownAssetType/i, 'The selected asset type is not active on this network'],
  [/CategoryMismatch/i, 'The asset type does not belong to the selected category'],
  [/NotAuthorized/i, 'The connected wallet is not allowed to perform this action'],
  [/NotAssetOwner/i, 'Only the asset owner can perform this action'],
  [/AccessControlUnauthorizedAccount/i, 'The connected wallet is missing the required role'],
  [/EnforcedPause|Paused/i, 'The contract is paused right now'],
  [/NotApproved/i, 'Approve the passport contract before listing'],
  [/NotTransferable/i, 'The passport is frozen because the asset is not active'],
  [/InvalidStatus/i, 'The asset is not in a state that allows this action'],
  [/EmptyString/i, 'A required field was left empty'],
  [/ZeroAddress/i, 'A valid address is required'],
  [/NotFound/i, 'The requested record does not exist on this network'],
  [/ReferenceInUse/i, 'That reference is already in use'],
  [/AssetNotVerified/i, 'The asset has to be verified before it can be listed'],
  [/AssetNotTransferable/i, 'The passport cannot change hands while the asset is locked or archived'],
  [/AssetNotEligible/i, 'The asset is not eligible for cover in its current state'],
  [/AlreadyListed/i, 'This passport already has an open listing'],
  [/UnknownListing/i, 'That listing does not exist'],
  [/ListingInactive/i, 'The listing has been closed or already sold'],
  [/NotSeller/i, 'Only the seller can change this listing'],
  [/SellerCannotBuy/i, 'You cannot buy your own listing'],
  [/PriceZero|InvalidPrice/i, 'Enter a price above zero'],
  [/IncorrectValue/i, 'The amount sent does not match the required value'],
  [/FeeTooHigh/i, 'The protocol fee is above the allowed limit'],
  [/TransferFailed/i, 'The payment transfer failed'],
  [/InsurerInactive/i, 'The insurer is not active'],
  [/ExceedsCapacity/i, 'The coverage is above the insurer capacity'],
  [/ExceedsCoverage/i, 'The claim is larger than the remaining coverage'],
  [/InsufficientFunds/i, 'The insurer does not hold enough funds for this payout'],
  [/ClaimWindowClosed/i, 'The policy period has ended, claims are closed'],
  [/AlreadyMinted/i, 'A passport for this asset has already been issued'],
  [/ERC721NonexistentToken/i, 'That passport does not exist'],
  [/ERC721InsufficientApproval|ERC721InvalidApprover|ERC721InvalidOperator/i, 'The wallet is not approved to move this passport'],
  [/ERC721IncorrectOwner|ERC721InvalidOwner|ERC721InvalidSender/i, 'The connected wallet does not own this passport'],
  [/ERC721InvalidReceiver/i, 'The receiving address cannot accept passports'],
  [/ExpectedPause/i, 'The contract is not paused'],
  [/ReentrancyGuardReentrantCall/i, 'The call was blocked, please retry'],
  [/AccessControlBadConfirmation/i, 'Role renouncement must come from the same account'],
  [/nonce/i, 'The wallet nonce is out of sync, reset the account in the wallet and retry'],
  [/CALL_EXCEPTION|execution reverted/i, 'The contract rejected the call'],
  [/network/i, 'The RPC endpoint could not be reached'],
]

const ERROR_INTERFACES = Object.values(ABIS)
  .map((abi) => {
    try {
      return new Interface(abi as any)
    } catch {
      return null
    }
  })
  .filter((item): item is Interface => !!item)

// The contracts answer with custom errors, so the revert name is read from the
// payload the node returns rather than from the readable message.
function revertName(error: any): string | null {
  const data = error?.data ?? error?.revert?.data ?? error?.info?.error?.data ?? error?.error?.data
  if (typeof data !== 'string' || !/^0x[0-9a-fA-F]{8}/.test(data)) return null
  for (const iface of ERROR_INTERFACES) {
    try {
      const parsed = iface.parseError(data)
      if (parsed?.name) return parsed.name
    } catch {
      /* the payload belongs to another contract */
    }
  }
  return null
}

export function humanError(error: any): string {
  const candidates = [
    revertName(error) ?? '',
    error?.shortMessage,
    error?.reason,
    error?.info?.error?.message,
    error?.error?.message,
    error?.data?.message,
    error?.message,
  ].filter((value): value is string => typeof value === 'string' && value.length > 0)
  const raw = candidates.join(' ') || 'Something went wrong'
  for (const [pattern, message] of FRIENDLY) {
    if (pattern.test(raw)) return message
  }
  const shortened = raw.replace(/\(action=.*?\)/i, '').replace(/\s+/g, ' ').trim()
  return shortened.length > 180 ? `${shortened.slice(0, 177)}...` : shortened
}

export function isUserRejection(error: any): boolean {
  return /user rejected|user denied|ACTION_REJECTED|rejected the request/i.test(
    [error?.code, error?.message, error?.shortMessage].filter(Boolean).join(' '),
  )
}
