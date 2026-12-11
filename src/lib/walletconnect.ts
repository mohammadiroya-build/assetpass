import { chainParams, type NetworkConfig } from './deployment'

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

// The dialog lists the wallets that advertise the current chain, and neither
// Rabby nor OKX advertises LiteForge there, so both would be missing from the
// grid. Naming them makes the two show up alongside the rest; the pairing that
// follows is the ordinary WalletConnect one.
const extraWallets = [
  {
    id: '18388be9ac2d02726dbac9777c96efaac06d744b2f6d580fccdd4127a6d01fd1',
    name: 'Rabby',
    links: { native: 'rabby://' },
  },
  {
    id: '971e689d0a5be527bac79629b4ee9b925e82208e5168b733496a09c0faed0709',
    name: 'OKX Wallet',
    links: { native: 'okxwallet://', universal: 'https://web3.okx.com/download' },
  },
]

// A wallet only accepts a session for a chain it already knows, and almost none
// of them list LiteForge, so the session is opened on Ethereum mainnet, which
// every wallet supports. The wallet is then asked to move to LiteForge, and a
// wallet that cannot do that still holds a live session, with the interface
// showing its usual wrong network prompt.
const BASE_CHAIN_ID = 1
const BASE_RPC = 'https://ethereum-rpc.publicnode.com'

async function create(network: NetworkConfig, projectId: string): Promise<EthereumProviderInstance> {
  const { EthereumProvider } = await import('@walletconnect/ethereum-provider')
  const rpcMap: Record<number, string> = {
    [BASE_CHAIN_ID]: BASE_RPC,
    [network.chainId]: network.rpcUrl.replace(/\/$/, ''),
  }
  const provider = await EthereumProvider.init({
    projectId,
    optionalChains: [BASE_CHAIN_ID, network.chainId],
    rpcMap,
    showQrModal: true,
    qrModalOptions: { mobileWallets: extraWallets },
    metadata: {
      name: 'AssetPass',
      description: 'Verified asset passports, marketplace and insurance on LitVM LiteForge',
      url: origin(),
      icons: [`${origin()}/brand-mark.svg`],
    },
  })
  return provider as unknown as EthereumProviderInstance
}

// Best effort: a wallet that refuses to switch keeps the session open, and the
// rest of the interface already blocks writes until the network matches.
export async function moveWalletConnectToNetwork(
  provider: EthereumProviderInstance,
  network: NetworkConfig,
): Promise<void> {
  // A session only carries accounts for the chains the wallet approved at
  // pairing. Asking a wallet to move to a chain that is missing from the
  // session leaves the provider with no account to read, so the switch is left
  // to the interface, where the wallet can add the chain first.
  const sessionAccounts = (provider.session as any)?.namespaces?.eip155?.accounts as string[] | undefined
  if (sessionAccounts?.length && !sessionAccounts.some((entry) => entry.startsWith(`eip155:${network.chainId}:`))) {
    return
  }
  const params = chainParams(network)
  try {
    await provider.request({
      method: 'wallet_switchEthereumChain',
      params: [{ chainId: params.chainId }],
    })
  } catch (error: any) {
    const code = error?.code
    if (code === 4902 || code === -32603 || /Unrecognized chain/i.test(String(error?.message ?? ''))) {
      try {
        await provider.request({ method: 'wallet_addEthereumChain', params: [params] })
      } catch {
        /* the visitor can add the network from inside the wallet instead */
      }
    }
  }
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
