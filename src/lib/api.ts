import type { Contract } from 'ethers'
import { readContracts } from './contracts'
import type { NetworkConfig } from './deployment'
import { CATEGORIES } from './taxonomy'

export interface Asset {
  id: number
  assetRef: string
  name: string
  categoryId: string
  assetTypeId: string
  metadataCID: string
  owner: string
  verifier: string
  status: number
  verified: boolean
  registeredAt: number
  updatedAt: number
}

export interface Category {
  id: string
  name: string
  description: string
  active: boolean
  addedAt: number
}

export interface AssetType {
  id: string
  name: string
  categoryId: string
  active: boolean
  addedAt: number
}

export interface VerifierRecord {
  account: string
  name: string
  region: string
  active: boolean
  addedAt: number
  attestations: number
}

export interface RegistryStats {
  total: number
  active: number
  locked: number
  revoked: number
  archived: number
  verifiers: number
  categories: number
  assetTypes: number
  attestations: number
}

export interface Listing {
  id: number
  assetId: number
  seller: string
  price: bigint
  active: boolean
  cancelledByAdmin: boolean
  createdAt: number
  updatedAt: number
}

export interface Policy {
  id: number
  assetId: number
  holder: string
  insurer: string
  coverage: bigint
  premium: bigint
  claimed: bigint
  startAt: number
  endAt: number
  active: boolean
  createdAt: number
}

export interface Claim {
  id: number
  policyId: number
  assetId: number
  claimant: string
  insurer: string
  amount: bigint
  evidenceCID: string
  description: string
  status: number
  reviewer: string
  reviewNote: string
  submittedAt: number
  reviewedAt: number
  settledAt: number
}

export interface Insurer {
  account: string
  name: string
  license: string
  capacity: bigint
  funds: bigint
  active: boolean
  addedAt: number
  policiesIssued: number
  claimsPaid: number
}

export interface AssetEvent {
  type: string
  at: number
  detail: string
  actor?: string
  txHash?: string
}

function num(value: any): number {
  return Number(value ?? 0)
}

function mapAsset(raw: any): Asset {
  return {
    id: num(raw.id),
    assetRef: raw.assetRef,
    name: raw.name,
    categoryId: raw.categoryId,
    assetTypeId: raw.assetTypeId,
    metadataCID: raw.metadataCID,
    owner: raw.owner,
    verifier: raw.verifier,
    status: num(raw.status),
    verified: !!raw.verified,
    registeredAt: num(raw.registeredAt),
    updatedAt: num(raw.updatedAt),
  }
}

function mapListing(raw: any): Listing {
  return {
    id: num(raw.id),
    assetId: num(raw.assetId),
    seller: raw.seller,
    price: BigInt(raw.price ?? 0),
    active: !!raw.active,
    cancelledByAdmin: !!raw.cancelledByAdmin,
    createdAt: num(raw.createdAt),
    updatedAt: num(raw.updatedAt),
  }
}

function mapPolicy(raw: any): Policy {
  return {
    id: num(raw.id),
    assetId: num(raw.assetId),
    holder: raw.holder,
    insurer: raw.insurer,
    coverage: BigInt(raw.coverage ?? 0),
    premium: BigInt(raw.premium ?? 0),
    claimed: BigInt(raw.claimed ?? 0),
    startAt: num(raw.startAt),
    endAt: num(raw.endAt),
    active: !!raw.active,
    createdAt: num(raw.createdAt),
  }
}

function mapClaim(raw: any): Claim {
  return {
    id: num(raw.id),
    policyId: num(raw.policyId),
    assetId: num(raw.assetId),
    claimant: raw.claimant,
    insurer: raw.insurer,
    amount: BigInt(raw.amount ?? 0),
    evidenceCID: raw.evidenceCID ?? '',
    description: raw.description ?? '',
    status: num(raw.status),
    reviewer: raw.reviewer,
    reviewNote: raw.reviewNote ?? '',
    submittedAt: num(raw.submittedAt),
    reviewedAt: num(raw.reviewedAt),
    settledAt: num(raw.settledAt),
  }
}

export async function fetchStats(network: NetworkConfig): Promise<RegistryStats | null> {
  const { registry } = readContracts(network)
  if (!registry) return null
  const raw = await registry.stats()
  return {
    total: num(raw.totalAssets),
    active: num(raw.activeAssets),
    locked: num(raw.lockedAssets),
    revoked: num(raw.revokedAssets),
    archived: num(raw.archivedAssets),
    verifiers: num(raw.totalVerifiers),
    categories: num(raw.totalCategories),
    assetTypes: num(raw.totalAssetTypes),
    attestations: num(raw.totalAttestations),
  }
}

export async function fetchAssets(network: NetworkConfig, offset: number, limit: number): Promise<Asset[]> {
  const { registry } = readContracts(network)
  if (!registry) return []
  const page = await registry.listAssets(offset, limit)
  return page.map(mapAsset)
}

export async function fetchAsset(network: NetworkConfig, assetId: number): Promise<Asset | null> {
  const { registry } = readContracts(network)
  if (!registry) return null
  const exists = await registry.assetExists(assetId)
  if (!exists) return null
  return mapAsset(await registry.getAsset(assetId))
}

export async function fetchCategories(network: NetworkConfig): Promise<Category[]> {
  const { registry } = readContracts(network)
  if (!registry) return []
  const list = await registry.listCategories()
  return list.map((raw: any) => ({
    id: raw.id,
    name: CATEGORIES.find((category) => category.id === raw.id)?.name ?? raw.name,
    description: raw.description,
    active: !!raw.active,
    addedAt: num(raw.addedAt),
  }))
}

export async function fetchAssetTypes(network: NetworkConfig): Promise<AssetType[]> {
  const { registry } = readContracts(network)
  if (!registry) return []
  const list = await registry.listAssetTypes()
  return list.map((raw: any) => ({
    id: raw.id,
    name: raw.name,
    categoryId: raw.categoryId,
    active: !!raw.active,
    addedAt: num(raw.addedAt),
  }))
}

export async function fetchVerifiers(network: NetworkConfig): Promise<VerifierRecord[]> {
  const { registry } = readContracts(network)
  if (!registry) return []
  const list = await registry.listVerifiers()
  return list.map((raw: any) => ({
    account: raw.account,
    name: raw.name,
    region: raw.region,
    active: !!raw.active,
    addedAt: num(raw.addedAt),
    attestations: num(raw.attestations),
  }))
}

export async function fetchAssetsOf(network: NetworkConfig, account: string): Promise<Asset[]> {
  const { registry } = readContracts(network)
  if (!registry) return []
  const ids: bigint[] = await registry.assetsOf(account)
  if (ids.length === 0) return []
  const records = await Promise.all(ids.map((id) => registry.getAsset(id).catch(() => null)))
  return records.filter(Boolean).map(mapAsset)
}

export async function fetchListings(network: NetworkConfig, offset: number, limit: number): Promise<Listing[]> {
  const { marketplace } = readContracts(network)
  if (!marketplace) return []
  const page = await marketplace.listActiveListings(offset, limit)
  return page.map(mapListing)
}

export async function fetchListing(network: NetworkConfig, listingId: number): Promise<Listing | null> {
  const { marketplace } = readContracts(network)
  if (!marketplace) return null
  const raw = await marketplace.getListing(listingId)
  return num(raw.id) === 0 && num(raw.assetId) === 0 ? null : mapListing(raw)
}

export async function fetchActiveListingFor(network: NetworkConfig, assetId: number): Promise<Listing | null> {
  const { marketplace } = readContracts(network)
  if (!marketplace) return null
  const id = await marketplace.activeListingFor(assetId)
  if (num(id) === 0) return null
  return fetchListing(network, num(id))
}

export async function fetchMarketplaceStats(network: NetworkConfig) {
  const { marketplace } = readContracts(network)
  if (!marketplace) return null
  const [total, sales, volume, paused, feeBps] = await Promise.all([
    marketplace.totalListings(),
    marketplace.totalSales(),
    marketplace.totalVolume(),
    marketplace.paused(),
    marketplace.feeBps(),
  ])
  return {
    total: num(total),
    sales: num(sales),
    volume: BigInt(volume ?? 0),
    paused: !!paused,
    feeBps: num(feeBps),
  }
}

export async function fetchPolicies(network: NetworkConfig, offset: number, limit: number): Promise<Policy[]> {
  const { insurance } = readContracts(network)
  if (!insurance) return []
  const page = await insurance.listPolicies(offset, limit)
  return page.map(mapPolicy)
}

export async function fetchClaims(network: NetworkConfig, offset: number, limit: number): Promise<Claim[]> {
  const { insurance } = readContracts(network)
  if (!insurance) return []
  const page = await insurance.listClaims(offset, limit)
  return page.map(mapClaim)
}

export async function fetchInsurers(network: NetworkConfig): Promise<Insurer[]> {
  const { insurance } = readContracts(network)
  if (!insurance) return []
  const list = await insurance.listInsurers()
  return list.map((raw: any) => ({
    account: raw.account,
    name: raw.name,
    license: raw.license,
    capacity: BigInt(raw.capacity ?? 0),
    funds: BigInt(raw.funds ?? 0),
    active: !!raw.active,
    addedAt: num(raw.addedAt),
    policiesIssued: num(raw.policiesIssued),
    claimsPaid: num(raw.claimsPaid),
  }))
}

export async function fetchInsuranceStats(network: NetworkConfig) {
  const { insurance } = readContracts(network)
  if (!insurance) return null
  const raw = await insurance.stats()
  return {
    insurers: num(raw.totalInsurers),
    activeInsurers: num(raw.activeInsurers),
    policies: num(raw.totalPolicies),
    activePolicies: num(raw.activePolicies),
    claims: num(raw.totalClaims),
    pendingClaims: num(raw.pendingClaims),
    approvedClaims: num(raw.approvedClaims),
    paidClaims: num(raw.paidClaims),
    coverage: BigInt(raw.totalCoverage ?? 0),
    paid: BigInt(raw.totalPaid ?? 0),
  }
}

export async function fetchPoliciesOf(network: NetworkConfig, account: string): Promise<Policy[]> {
  const { insurance } = readContracts(network)
  if (!insurance) return []
  const ids: bigint[] = await insurance.policiesOf(account)
  const rows = await Promise.all(ids.map((id) => insurance.getPolicy(id).catch(() => null)))
  return rows.filter(Boolean).map(mapPolicy)
}

/** Rebuilds the on-chain history of a passport from registry events. */
export async function fetchAssetHistory(network: NetworkConfig, assetId: number): Promise<AssetEvent[]> {
  const { registry } = readContracts(network)
  if (!registry) return []
  const events: AssetEvent[] = []
  const idFilter = assetId
  const collect = async (eventName: string, handler: (args: any) => AssetEvent) => {
    try {
      const contract = registry as Contract
      const logs = await (contract as any).queryFilter((contract as any).filters[eventName](idFilter), 0, 'latest')
      for (const log of logs) {
        const parsed = contract.interface.parseLog({ topics: [...log.topics], data: log.data })
        if (!parsed) continue
        events.push({ ...handler(parsed.args), txHash: log.transactionHash })
      }
    } catch {
      /* event may not exist on every deployment */
    }
  }
  await collect('AssetRegistered', (args) => ({
    type: 'Registered',
    at: num(args.timestamp),
    detail: `Reference ${args.assetRef} registered by ${String(args.owner).slice(0, 10)}...`,
    actor: args.owner,
  }))
  await collect('AssetVerified', (args) => ({
    type: 'Verified',
    at: num(args.timestamp),
    detail: args.note ? `Attested: ${args.note}` : 'Attested by a registry verifier',
    actor: args.verifier,
  }))
  await collect('AssetOwnerChanged', (args) => ({
    type: 'Owner changed',
    at: num(args.timestamp),
    detail: `Owner moved to ${String(args.newOwner).slice(0, 10)}...`,
    actor: args.newOwner,
  }))
  await collect('AssetStatusChanged', (args) => ({
    type: 'Status changed',
    at: num(args.timestamp),
    detail: `${['Active', 'Locked', 'Revoked', 'Archived'][num(args.newStatus)] ?? 'Updated'}${
      args.reason ? ` · ${args.reason}` : ''
    }`,
    actor: args.operator,
  }))
  await collect('AssetMetadataUpdated', (args) => ({
    type: 'Metadata updated',
    at: num(args.timestamp),
    detail: `New metadata CID ${args.metadataCID.slice(0, 14)}...`,
  }))
  return events.sort((a, b) => b.at - a.at)
}
