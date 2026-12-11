import type { NetworkConfig } from './deployment'

export const WALLETCONNECT_WALLET_ID = 'walletconnect'

// The provider is loaded on demand so the first paint never waits for the
// relay library, and a visitor who only uses an extension never downloads it.
type EthereumProviderInstance = {
  enable: () => Promise<string[]>
  disconnect: () => Promise<void>
  request: (args: { method: string; params?: unknown[] | Record<string, unknown> }) => Promise<any>
  on: (event: string, handler: (...args: any[]) => void) => void
  removeListener: (event: string, handler: (...args: any[]) => void) => void
  session?: unknown
}

let instance: EthereumProviderInstance | null = null
let pending: Promise<EthereumProviderInstance> | null = null
let instanceKey = ''

export function walletConnectProjectId(configured?: string | null): string {
  const fromEnv = String(import.meta.env.VITE_WALLETCONNECT_PROJECT_ID ?? '').trim()
  if (fromEnv) return fromEnv
  return String(configured ?? '').trim()
}

function origin(): string {
  return typeof window === 'undefined' ? 'https://assetpass.pages.dev' : window.location.origin
}

async function create(network: NetworkConfig, projectId: string): Promise<EthereumProviderInstance> {
  const { EthereumProvider } = await import('@walletconnect/ethereum-provider')
  const provider = await EthereumProvider.init({
    projectId,
    chains: [network.chainId],
    rpcMap: { [network.chainId]: network.rpcUrl.replace(/\/$/, '') },
    showQrModal: true,
    metadata: {
      name: 'AssetPass',
      description: 'Verified asset passports, marketplace and insurance on LitVM LiteForge',
      url: origin(),
      icons: [`${origin()}/brand-mark.svg`],
    },
  })
  return provider as unknown as EthereumProviderInstance
}

export async function ensureWalletConnect(
  network: NetworkConfig,
  projectId: string,
): Promise<EthereumProviderInstance> {
  const key = `${network.chainId}:${projectId}`
  if (instance && instanceKey === key) return instance
  if (pending && instanceKey === key) return pending
  instance = null
  instanceKey = key
  pending = create(network, projectId)
    .then((provider) => {
      instance = provider
      return provider
    })
    .catch((error) => {
      instance = null
      instanceKey = ''
      throw error
    })
    .finally(() => {
      pending = null
    })
  return pending
}

// Dropping the cached instance is what makes Disconnect final: the next
// connection starts a brand new session instead of resuming the old one.
export async function disconnectWalletConnect(): Promise<void> {
  const provider = instance
  instance = null
  pending = null
  instanceKey = ''
  if (!provider) return
  try {
    await provider.disconnect()
  } catch {
    /* the session may already be gone on the wallet side */
  }
}
