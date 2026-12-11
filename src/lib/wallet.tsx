import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { BrowserProvider, Contract, type Signer } from 'ethers'
import { ABIS } from './contracts'
import { addressOf, chainParams, loadDeployment, type NetworkConfig } from './deployment'
import {
  WALLETCONNECT_WALLET_ID,
  disconnectWalletConnect,
  ensureWalletConnect,
  moveWalletConnectToNetwork,
  walletConnectProjectId,
} from './walletconnect'

type Toast = (t: { title: string; body?: string; tone?: 'success' | 'error' | 'info' }) => void

export interface WalletOption {
  id: string
  name: string
  icon: string | null
  provider: any
  connector?: 'injected' | 'walletconnect'
}

export interface WalletState {
  available: boolean
  wallets: WalletOption[]
  walletName: string | null
  walletIcon: string | null
  connecting: boolean
  address: string | null
  chainId: number | null
  provider: BrowserProvider | null
  signer: Signer | null
  network: NetworkConfig | null
  networkReady: boolean
  configError: string | null
  reloadConfig: () => void
  roles: { admin: boolean; verifier: boolean; minter: boolean }
  connect: (walletId?: string) => Promise<void>
  disconnect: () => Promise<void>
  switchAccount: () => Promise<void>
  switchNetwork: () => Promise<void>
  refreshRoles: () => Promise<void>
}

const WalletContext = createContext<WalletState | null>(null)
const CONNECTED_KEY = 'assetpass.wallet.connected'
const WALLET_KEY = 'assetpass.wallet.id'

function brandName(provider: any): string {
  if (!provider) return 'Injected wallet'
  if (provider.isRabby) return 'Rabby'
  if (provider.isMetaMask) return 'MetaMask'
  if (provider.isCoinbaseWallet) return 'Coinbase Wallet'
  if (provider.isBraveWallet) return 'Brave Wallet'
  if (provider.isTrust || provider.isTrustWallet) return 'Trust Wallet'
  if (provider.isZerion) return 'Zerion'
  if (provider.isFrame) return 'Frame'
  return 'Browser wallet'
}

function injectedOptions(): WalletOption[] {
  const eth = (window as any).ethereum
  if (!eth) return []
  const list = Array.isArray(eth.providers) ? eth.providers : [eth]
  const seen = new Set<string>()
  const options: WalletOption[] = []
  for (const provider of list) {
    if (!provider) continue
    const name = brandName(provider)
    if (seen.has(name)) continue
    seen.add(name)
    options.push({ id: `injected:${name}`, name, icon: null, provider })
  }
  return options
}

function errorMessage(error: any, fallback: string): string {
  if (error?.code === 4001) return 'The request was rejected in the wallet'
  return error?.shortMessage ?? error?.reason ?? error?.message ?? fallback
}

export function WalletProvider({ children, notify }: { children: ReactNode; notify: Toast }) {
  const [network, setNetwork] = useState<NetworkConfig | null>(null)
  const [configError, setConfigError] = useState<string | null>(null)
  const [injected, setInjected] = useState<WalletOption[]>([])
  const [wcProject, setWcProject] = useState<string | null>(null)
  const [connecting, setConnecting] = useState(false)
  const [address, setAddress] = useState<string | null>(null)
  const [chainId, setChainId] = useState<number | null>(null)
  const [provider, setProvider] = useState<BrowserProvider | null>(null)
  const [signer, setSigner] = useState<Signer | null>(null)
  const [roles, setRoles] = useState({ admin: false, verifier: false, minter: false })
  const [activeWallet, setActiveWallet] = useState<WalletOption | null>(null)
  const [configAttempt, setConfigAttempt] = useState(0)

  // The provider the user picked most recently, plus a guard so a manual
  // disconnect is never undone by a silent reconnect on the next render.
  const chosen = useRef<WalletOption | null>(null)
  const walletList = useRef<WalletOption[]>([])
  const silent = useRef(false)
  const boundEth = useRef<any>(null)

  useEffect(() => {
    let alive = true
    setConfigError(null)
    loadDeployment()
      .then((file) => {
        if (!alive) return
        const enabled = file.networks.filter((n) => n.enabled && n.contracts.AssetRegistry?.address)
        const fallback = enabled.find((n) => n.isDefault) ?? enabled[0] ?? null
        const stored = localStorage.getItem('assetpass.network')
        const next = (stored && enabled.find((n) => n.key === stored)) || fallback
        setNetwork(next)
        setWcProject(walletConnectProjectId(file.walletConnect?.projectId))
        if (!next) setConfigError('deployment.json does not list an enabled network with a registry address')
      })
      .catch(() => {
        if (!alive) return
        setNetwork(null)
        setConfigError('The network configuration could not be loaded from this site')
      })
    return () => {
      alive = false
    }
  }, [configAttempt])

  const reloadConfig = useCallback(() => setConfigAttempt((n) => n + 1), [])

  // Wallet discovery follows EIP-6963, so every installed wallet shows up with
  // its own name and icon instead of whichever extension won the window.ethereum race.
  useEffect(() => {
    const announce = (event: any) => {
      const detail = event?.detail
      const info = detail?.info
      if (!info?.uuid || !detail?.provider) return
      setInjected((current) => {
        if (current.some((wallet) => wallet.id === info.uuid)) return current
        return [
          ...current,
          { id: info.uuid, name: info.name || 'Wallet', icon: info.icon ?? null, provider: detail.provider, connector: 'injected' },
        ]
      })
    }
    window.addEventListener('eip6963:announceProvider', announce as EventListener)
    window.dispatchEvent(new Event('eip6963:requestProvider'))

    const timer = window.setTimeout(() => {
      setInjected((current) => {
        if (current.length > 0) return current
        const options = injectedOptions()
        return options.length > 0 ? options : current
      })
    }, 250)

    return () => {
      window.removeEventListener('eip6963:announceProvider', announce as EventListener)
      window.clearTimeout(timer)
    }
  }, [])

  // WalletConnect sits in the same picker as the extensions, so a phone without
  // an extension can connect and keep working in its own browser.
  const wallets = useMemo<WalletOption[]>(() => {
    if (!wcProject) return injected
    return [
      ...injected,
      {
        id: WALLETCONNECT_WALLET_ID,
        name: 'WalletConnect',
        icon: null,
        provider: null,
        connector: 'walletconnect',
      },
    ]
  }, [injected, wcProject])

  const bind = useCallback(async (wallet: WalletOption, accounts: string[]) => {
    if (!wallet?.provider || accounts.length === 0) {
      setAddress(null)
      setSigner(null)
      setProvider(null)
      setChainId(null)
      setActiveWallet(null)
      return
    }
    const browserProvider = new BrowserProvider(wallet.provider)
    const nextSigner = await browserProvider.getSigner()
    const net = await browserProvider.getNetwork()
    setProvider(browserProvider)
    setSigner(nextSigner)
    setAddress(accounts[0])
    setChainId(Number(net.chainId))
    setActiveWallet(wallet)
    chosen.current = wallet
  }, [])

  useEffect(() => {
    walletList.current = wallets
  }, [wallets])

  const pickWallet = useCallback(
    (walletId?: string): WalletOption | null => {
      const list = wallets.length > 0 ? wallets : injectedOptions()
      if (walletId) {
        const match = list.find((wallet) => wallet.id === walletId)
        if (match) return match
      }
      const stored = localStorage.getItem(WALLET_KEY)
      if (stored) {
        const match = list.find((wallet) => wallet.id === stored)
        if (match) return match
      }
      return list[0] ?? null
    },
    [wallets],
  )

  const connect = useCallback(
    async (walletId?: string) => {
      let wallet = pickWallet(walletId)
      if (!wallet) {
        // A slow extension can still be announcing itself when the button is
        // pressed, so give discovery a moment before calling it missing.
        window.dispatchEvent(new Event('eip6963:requestProvider'))
        for (let attempt = 0; attempt < 12 && !wallet; attempt += 1) {
          await new Promise((resolve) => setTimeout(resolve, 50))
          const list = walletList.current.length > 0 ? walletList.current : injectedOptions()
          wallet = (walletId ? list.find((item) => item.id === walletId) : null) ?? list[0] ?? null
        }
      }
      if (!wallet) {
        notify({
          title: 'No wallet detected',
          body: 'Install MetaMask, Rabby, Coinbase Wallet or another EIP-1193 wallet, then reload the page',
          tone: 'error',
        })
        return
      }
      setConnecting(true)
      try {
        let accounts: string[] = []
        if (wallet.connector === 'walletconnect') {
          if (!network || !wcProject) {
            notify({
              title: 'WalletConnect is unavailable',
              body: 'This build has no WalletConnect project id, so the mobile connection cannot start',
              tone: 'error',
            })
            return
          }
          const relay = await ensureWalletConnect(network, wcProject)
          accounts = await relay.enable()
          // The session opens on a chain every wallet knows, so ask for
          // LiteForge before anything reads the network.
          await moveWalletConnectToNetwork(relay, network)
          wallet = { ...wallet, provider: relay }
        } else {
          accounts = await wallet.provider.request({ method: 'eth_requestAccounts' })
        }
        if (!accounts?.length) {
          notify({ title: 'No account shared', body: 'The wallet did not return an account', tone: 'error' })
          return
        }
        await bind(wallet, accounts)
        localStorage.setItem(CONNECTED_KEY, '1')
        localStorage.setItem(WALLET_KEY, wallet.id)
      } catch (error: any) {
        notify({ title: 'Wallet connection cancelled', body: errorMessage(error, 'The request was rejected'), tone: 'error' })
      } finally {
        setConnecting(false)
      }
    },
    [bind, network, notify, pickWallet, wcProject],
  )

  const disconnect = useCallback(async () => {
    const eth = chosen.current?.provider ?? boundEth.current
    const relay = chosen.current?.connector === 'walletconnect'
    chosen.current = null
    silent.current = false
    boundEth.current = null
    localStorage.removeItem(CONNECTED_KEY)
    localStorage.removeItem(WALLET_KEY)
    sessionStorage.removeItem('assetpass.wallet.session')
    setAddress(null)
    setSigner(null)
    setProvider(null)
    setChainId(null)
    setActiveWallet(null)
    setRoles({ admin: false, verifier: false, minter: false })
    // Best effort: ask the extension to forget this site so the next visit
    // starts clean instead of silently handing the account back.
    try {
      if (relay) {
        await disconnectWalletConnect()
      } else {
        await eth?.request?.({ method: 'wallet_revokePermissions', params: [{ eth_accounts: {} }] })
      }
    } catch {
      /* wallet does not support revocation; local state is already cleared */
    }
  }, [])

  const switchAccount = useCallback(async () => {
    const current = chosen.current
    const eth = current?.provider ?? boundEth.current
    if (!current || !eth) return
    if (current.connector !== 'walletconnect') {
      try {
        await eth.request({ method: 'wallet_requestPermissions', params: [{ eth_accounts: {} }] })
        const accounts: string[] = await eth.request({ method: 'eth_accounts' })
        if (accounts?.length) await bind(current, accounts)
      } catch (error: any) {
        notify({ title: 'Could not switch account', body: errorMessage(error, 'The wallet rejected the request'), tone: 'error' })
      }
      return
    }
    // A WalletConnect session stays tied to the account the visitor approved
    // when pairing, and the permission request that extensions answer is not
    // part of that session, so a fresh pairing is the reliable way to land on
    // another account: the visitor picks it in the wallet itself.
    if (!network || !wcProject) {
      notify({
        title: 'WalletConnect is unavailable',
        body: 'This build has no WalletConnect project id, so the session cannot be reopened',
        tone: 'error',
      })
      return
    }
    setConnecting(true)
    try {
      await disconnectWalletConnect()
      const relay = await ensureWalletConnect(network, wcProject)
      const accounts: string[] = await relay.enable()
      if (!accounts?.length) return
      await moveWalletConnectToNetwork(relay, network)
      await bind({ ...current, provider: relay }, accounts)
    } catch (error: any) {
      notify({ title: 'Could not switch account', body: errorMessage(error, 'The wallet rejected the request'), tone: 'error' })
    } finally {
      setConnecting(false)
    }
  }, [bind, network, notify, wcProject])

  const switchNetwork = useCallback(async () => {
    const eth = chosen.current?.provider ?? boundEth.current
    if (!eth || !network) return
    const params = chainParams(network)
    // A phone wallet reports the new chain in its own time, so the state is
    // refreshed here too; an extension announces the change by itself and this
    // read simply confirms what it already reported.
    const refreshChain = async () => {
      if (chosen.current?.connector !== 'walletconnect') return
      try {
        const accounts: string[] = await eth.request({ method: 'eth_accounts' })
        if (accounts?.length && chosen.current) await bind(chosen.current, accounts)
      } catch {
        /* the wallet can still report the chain when it is ready */
      }
    }
    try {
      await eth.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: params.chainId }] })
      await refreshChain()
    } catch (error: any) {
      if (error?.code === 4902 || error?.code === -32603 || /Unrecognized chain/i.test(error?.message ?? '')) {
        try {
          await eth.request({ method: 'wallet_addEthereumChain', params: [params] })
          await refreshChain()
          return
        } catch (addError: any) {
          notify({ title: 'Could not add the network', body: errorMessage(addError, 'The wallet rejected the request'), tone: 'error' })
          return
        }
      }
      notify({ title: 'Could not switch network', body: errorMessage(error, 'The wallet rejected the request'), tone: 'error' })
    }
  }, [bind, network, notify])

  const refreshRoles = useCallback(async () => {
    if (!provider || !address || !network) {
      setRoles({ admin: false, verifier: false, minter: false })
      return
    }
    try {
      const registryAddress = addressOf(network, 'AssetRegistry')
      const passportAddress = addressOf(network, 'AssetPassport')
      const registry = registryAddress ? new Contract(registryAddress, ABIS.AssetRegistry, provider) : null
      const passport = passportAddress ? new Contract(passportAddress, ABIS.AssetPassport, provider) : null
      const [adminRole, verifierRole, minterRole] = await Promise.all([
        registry ? registry.ADMIN_ROLE() : Promise.resolve('0x'),
        registry ? registry.VERIFIER_ROLE() : Promise.resolve('0x'),
        passport ? passport.MINTER_ROLE() : Promise.resolve('0x'),
      ])
      const [isAdmin, isVerifier, isMinter] = await Promise.all([
        registry ? registry.hasRole(adminRole, address).catch(() => false) : Promise.resolve(false),
        registry ? registry.hasRole(verifierRole, address).catch(() => false) : Promise.resolve(false),
        passport ? passport.hasRole(minterRole, address).catch(() => false) : Promise.resolve(false),
      ])
      setRoles({ admin: isAdmin, verifier: isVerifier, minter: isMinter })
    } catch {
      setRoles({ admin: false, verifier: false, minter: false })
    }
  }, [provider, address, network])

  // Some mobile wallets only report an account change when the session is
  // updated, so a wallet that switched accounts while the tab was hidden can
  // leave a stale address behind. Re-reading the account on return is a cheap
  // read that never prompts, and it rebinds only when the address differs.
  useEffect(() => {
    const wallet = activeWallet
    if (wallet?.connector !== 'walletconnect' || !address) return
    const check = () => {
      const eth = wallet.provider
      if (!eth) return
      eth
        .request({ method: 'eth_accounts' })
        .then((accounts: string[]) => {
          if (accounts?.length && accounts[0].toLowerCase() !== address.toLowerCase()) void bind(wallet, accounts)
        })
        .catch(() => undefined)
    }
    document.addEventListener('visibilitychange', check)
    window.addEventListener('focus', check)
    return () => {
      document.removeEventListener('visibilitychange', check)
      window.removeEventListener('focus', check)
    }
  }, [activeWallet, address, bind])

  // A single listener set, rebound whenever the active provider changes.
  useEffect(() => {
    const wallet = activeWallet
    const eth = wallet?.provider
    if (!eth || !wallet) return
    boundEth.current = eth

    const onAccounts = (accounts: string[]) => {
      // A locked or briefly unavailable wallet can report an empty list. The
      // session stays connected until the visitor uses Disconnect, so a wallet
      // hiccup never signs them out on its own.
      if (accounts.length > 0) void bind(wallet, accounts)
    }
    const onDisconnect = () => {
      // A WalletConnect session can end from the wallet side; mirror that here
      // so the interface never shows an address the wallet no longer holds.
      if (wallet.connector === 'walletconnect') void disconnect()
    }
    const onChain = () => {
      // Re-read the account list rather than trusting the previous render's
      // value: a chain switch can also reset which accounts are exposed.
      eth
        .request({ method: 'eth_accounts' })
        .then((accounts: string[]) => (accounts?.length ? bind(wallet, accounts) : undefined))
        .catch(() => undefined)
    }

    eth.on?.('accountsChanged', onAccounts)
    eth.on?.('chainChanged', onChain)
    eth.on?.('disconnect', onDisconnect)
    return () => {
      eth.removeListener?.('accountsChanged', onAccounts)
      eth.removeListener?.('chainChanged', onChain)
      eth.removeListener?.('disconnect', onDisconnect)
    }
    // address is read through the closure on purpose; re-binding on every change
    // would drop listeners mid-session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeWallet, bind, disconnect])

  // Silent restore only when the visitor connected before and did not press
  // Disconnect. Nothing is read from the wallet otherwise.
  useEffect(() => {
    if (silent.current || wallets.length === 0) return
    if (localStorage.getItem(CONNECTED_KEY) !== '1') return
    // Wait for the wallet used last time instead of taking whichever option is
    // listed first: an extension can take a moment to announce itself on load,
    // and WalletConnect is already in the list by then.
    const storedId = localStorage.getItem(WALLET_KEY)
    const wallet = storedId
      ? wallets.find((item) => item.id === storedId)
      : wallets.find((item) => item.connector !== 'walletconnect')
    if (!wallet) return
    silent.current = true
    const resume = async () => {
      let active = wallet
      if (wallet.connector === 'walletconnect') {
        if (!network || !wcProject) return
        // init picks the stored session back up without opening the modal
        const relay = await ensureWalletConnect(network, wcProject)
        await moveWalletConnectToNetwork(relay, network)
        active = { ...wallet, provider: relay }
      }
      const accounts: string[] = await active.provider.request({ method: 'eth_accounts' })
      if (accounts?.length) await bind(active, accounts)
    }
    void resume().catch(() => undefined)
  }, [wallets, bind, network, wcProject])

  useEffect(() => {
    void refreshRoles()
  }, [refreshRoles])

  const networkReady = !!network && !!chainId && chainId === network.chainId

  const value = useMemo<WalletState>(
    () => ({
      available: wallets.length > 0,
      wallets,
      walletName: activeWallet?.name ?? null,
      walletIcon: activeWallet?.icon ?? null,
      connecting,
      address,
      chainId,
      provider,
      signer,
      network,
      networkReady,
      configError,
      reloadConfig,
      roles,
      connect,
      disconnect,
      switchAccount,
      switchNetwork,
      refreshRoles,
    }),
    [
      wallets,
      activeWallet,
      connecting,
      address,
      chainId,
      provider,
      signer,
      network,
      networkReady,
      configError,
      reloadConfig,
      roles,
      connect,
      disconnect,
      switchAccount,
      switchNetwork,
      refreshRoles,
    ],
  )

  return <WalletContext.Provider value={value}>{children}</WalletContext.Provider>
}

export function useWallet(): WalletState {
  const ctx = useContext(WalletContext)
  if (!ctx) throw new Error('useWallet must be used inside WalletProvider')
  return ctx
}
