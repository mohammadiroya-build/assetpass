export type ContractKey = 'AssetRegistry' | 'AssetPassport' | 'AssetMarketplace' | 'AssetInsurance'

export interface NetworkContract {
  address: string
  txHash?: string
  blockNumber?: number
  verified?: boolean
  fullyVerified?: boolean
  contractSize?: number
  explorerUrl?: string
}

export interface NetworkConfig {
  key: string
  name: string
  chainId: number
  rpcUrl: string
  explorerUrl: string
  explorerApiUrl?: string
  faucetUrl?: string
  nativeCurrency: { name: string; symbol: string; decimals: number }
  enabled: boolean
  isDefault?: boolean
  environment?: string
  status?: string
  contracts: Partial<Record<ContractKey, NetworkContract>>
}

export interface WalletConnectConfig {
  projectId?: string
}

export interface DeploymentFile {
  schemaVersion: number
  generatedAt: string
  project: string
  walletConnect?: WalletConnectConfig
  networks: NetworkConfig[]
}

export interface LocalDeployment {
  networkKey: string
  savedAt: string
  contracts: Record<string, NetworkContract>
}

export const LOCAL_DEPLOYMENT_KEY = 'assetpass.deployment.local'

let cached: DeploymentFile | null = null

export function readLocalDeployment(): LocalDeployment | null {
  try {
    const raw = localStorage.getItem(LOCAL_DEPLOYMENT_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as LocalDeployment
    if (!parsed?.contracts || typeof parsed.contracts !== 'object') return null
    return parsed
  } catch {
    return null
  }
}

export function saveLocalDeployment(deployment: LocalDeployment): void {
  localStorage.setItem(LOCAL_DEPLOYMENT_KEY, JSON.stringify(deployment))
  cached = null
}

export function clearLocalDeployment(): void {
  localStorage.removeItem(LOCAL_DEPLOYMENT_KEY)
  cached = null
}

function applyLocal(file: DeploymentFile): DeploymentFile {
  const local = readLocalDeployment()
  if (!local) return file
  const networks = file.networks.map((network) => {
    if (network.key !== local.networkKey) return network
    // a local override only wins when it is newer than deployment.json
    const shippedAt = Date.parse((network as any).deployedAt ?? file.generatedAt)
    const storedAt = Date.parse(local.savedAt)
    if (Number.isFinite(shippedAt) && Number.isFinite(storedAt) && storedAt <= shippedAt) return network
    const contracts = { ...network.contracts }
    for (const [key, value] of Object.entries(local.contracts)) {
      if (!value?.address) continue
      contracts[key as ContractKey] = {
        ...(contracts[key as ContractKey] ?? {}),
        ...value,
        explorerUrl: value.explorerUrl ?? `${network.explorerUrl.replace(/\/$/, '')}/address/${value.address}`,
      }
    }
    return { ...network, contracts }
  })
  return { ...file, networks, generatedAt: local.savedAt }
}

async function requestDeployment(): Promise<DeploymentFile> {
  const res = await fetch(`${import.meta.env.BASE_URL}deployment.json`, { cache: 'no-store' })
  if (!res.ok) throw new Error('Deployment configuration could not be loaded')
  const json = (await res.json()) as DeploymentFile
  if (!Array.isArray(json.networks) || json.networks.length === 0) {
    throw new Error('Deployment configuration is malformed')
  }
  return json
}

export async function loadDeployment(): Promise<DeploymentFile> {
  if (cached) return cached
  let file: DeploymentFile
  try {
    file = await requestDeployment()
  } catch {
    // one retry while a fresh release propagates
    await new Promise((resolve) => setTimeout(resolve, 700))
    file = await requestDeployment()
  }
  cached = applyLocal(file)
  return cached
}

export function defaultNetwork(file: DeploymentFile): NetworkConfig | null {
  const enabled = file.networks.filter((n) => n.enabled && n.contracts.AssetRegistry?.address)
  return enabled.find((n) => n.isDefault) ?? enabled[0] ?? null
}

export function addressOf(network: NetworkConfig, key: ContractKey): string | null {
  const entry = network.contracts[key]
  return entry?.address && /^0x[a-fA-F0-9]{40}$/.test(entry.address) ? entry.address : null
}

export function explorerAddress(network: NetworkConfig, address: string): string {
  return network.explorerUrl ? `${network.explorerUrl.replace(/\/$/, '')}/address/${address}` : ''
}

export function explorerTx(network: NetworkConfig, hash: string): string {
  return network.explorerUrl ? `${network.explorerUrl.replace(/\/$/, '')}/tx/${hash}` : ''
}

export function explorerToken(network: NetworkConfig, token: string, id: string): string {
  return network.explorerUrl ? `${network.explorerUrl.replace(/\/$/, '')}/token/${token}?a=${id}` : ''
}

export function chainParams(network: NetworkConfig) {
  const rpc = network.rpcUrl.replace(/\/$/, '')
  return {
    chainId: `0x${network.chainId.toString(16)}`,
    chainName: network.name,
    nativeCurrency: network.nativeCurrency,
    rpcUrls: [rpc],
    blockExplorerUrls: network.explorerUrl ? [network.explorerUrl] : [],
  }
}
