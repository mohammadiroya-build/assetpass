import { useEffect, useRef, useState } from 'react'
import { useWallet } from '../lib/wallet'
import { shortAddress } from '../lib/format'
import { IconCheck, IconCopy, IconExternal, IconWallet } from './icons'
import { explorerAddress } from '../lib/deployment'
import { Modal } from './ui'


const PHONE_WALLETS = [
  {
    name: 'MetaMask',
    href: (url: string) => `https://link.metamask.io/dapp/${url.replace(/^https?:\/\//, '')}`,
  },
  {
    name: 'Trust Wallet',
    href: (url: string) => `https://link.trustwallet.com/open_url?coin_id=60&url=${encodeURIComponent(url)}`,
  },
  {
    name: 'Coinbase Wallet',
    href: (url: string) => `https://go.cb-w.com/dapp?cb_url=${encodeURIComponent(url)}`,
  },
]

function isPhoneBrowser(): boolean {
  if (typeof navigator === 'undefined') return false
  return (
    /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ||
    (navigator.maxTouchPoints > 1 && window.matchMedia('(pointer: coarse)').matches)
  )
}

function WalletAvatar({ name, icon, size = 22 }: { name: string; icon?: string | null; size?: number }) {
  const [broken, setBroken] = useState(false)
  if (icon && !broken) {
    return (
      <img
        src={icon}
        alt=""
        width={size}
        height={size}
        onError={() => setBroken(true)}
        style={{ borderRadius: 6, display: 'block', flex: '0 0 auto' }}
      />
    )
  }
  return (
    <span
      aria-hidden
      style={{
        width: size,
        height: size,
        borderRadius: 6,
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontSize: Math.max(9, size * 0.45),
        fontWeight: 700,
        letterSpacing: '0.02em',
        background: 'rgba(var(--accent-rgb), 0.16)',
        color: 'var(--accent)',
        flex: '0 0 auto',
      }}
    >
      {name.replace(/[^A-Za-z]/g, '').slice(0, 2).toUpperCase() || 'W'}
    </span>
  )
}

export default function ConnectButton() {
  const {
    available,
    wallets,
    walletName,
    walletIcon,
    connecting,
    address,
    connect,
    disconnect,
    switchAccount,
    networkReady,
    switchNetwork,
    network,
    roles,
  } = useWallet()
  const [open, setOpen] = useState(false)
  const [picker, setPicker] = useState(false)
  const [copied, setCopied] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const phone = isPhoneBrowser()
  const injected = wallets.filter((wallet) => wallet.connector !== 'walletconnect')
  const walletConnect = wallets.find((wallet) => wallet.connector === 'walletconnect') ?? null
  const dappUrl =
    typeof window === 'undefined' ? '' : `${window.location.origin}${window.location.pathname}`

  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onClick)
    return () => document.removeEventListener('mousedown', onClick)
  }, [])

  useEffect(() => {
    if (!copied) return
    const timer = window.setTimeout(() => setCopied(false), 1600)
    return () => window.clearTimeout(timer)
  }, [copied])

  const copyAddress = async () => {
    if (!address) return
    try {
      await navigator.clipboard.writeText(address)
      setCopied(true)
    } catch {
      /* clipboard may be blocked on insecure origins */
    }
  }

  const startConnect = () => {
    if (wallets.length > 1 || (phone && wallets.length === 0)) {
      setPicker(true)
      return
    }
    void connect(wallets[0]?.id)
  }

  const leave = async () => {
    setLeaving(true)
    try {
      await disconnect()
      setOpen(false)
    } finally {
      setLeaving(false)
    }
  }

  if (!address) {
    return (
      <>
        <button type="button" className="btn btn-primary" onClick={startConnect} disabled={connecting}>
          {connecting ? <span className="spinner" /> : <IconWallet size={16} />}
          {connecting ? 'Connecting' : 'Connect wallet'}
        </button>
        <Modal
          open={picker}
          title={phone && injected.length === 0 ? 'Connect on your phone' : 'Choose a wallet'}
          subtitle={
            phone && injected.length === 0
              ? 'Stay in this browser and connect with WalletConnect, or open the page inside a wallet app'
              : 'Connect an extension or use WalletConnect'
          }
          onClose={() => setPicker(false)}
          width={420}
          footer={
            <a
              className="btn btn-sm btn-ghost"
              href="https://ethereum.org/en/wallets/find-wallet/"
              target="_blank"
              rel="noreferrer"
            >
              <IconExternal size={14} /> Get a wallet
            </a>
          }
        >
          <div className="stack-sm">
            {injected.map((wallet) => (
              <button
                key={wallet.id}
                type="button"
                className="btn btn-block"
                style={{ justifyContent: 'flex-start', gap: 12, padding: '10px 12px' }}
                onClick={async () => {
                  setPicker(false)
                  await connect(wallet.id)
                }}
              >
                <WalletAvatar name={wallet.name} icon={wallet.icon} size={26} />
                <span className="strong">{wallet.name}</span>
              </button>
            ))}
            {walletConnect ? (
              <button
                type="button"
                className="btn btn-block"
                style={{
                  justifyContent: 'flex-start',
                  gap: 12,
                  padding: '10px 12px',
                  textAlign: 'left',
                  whiteSpace: 'normal',
                }}
                onClick={async () => {
                  setPicker(false)
                  await connect(walletConnect.id)
                }}
              >
                <WalletAvatar name="WC" size={26} />
                <span className="stack-sm" style={{ gap: 2 }}>
                  <span className="strong">WalletConnect</span>
                  <span className="small muted">
                    {phone
                      ? 'Connect a wallet on this phone without an extension'
                      : 'Scan a code with a wallet on your phone'}
                  </span>
                </span>
              </button>
            ) : null}
            {injected.length === 0 && !phone && !walletConnect ? (
              <p className="hint">
                No injected wallet answered. Install MetaMask, Rabby or Coinbase Wallet, then reload this page
              </p>
            ) : null}
            {phone && injected.length === 0 ? (
              <>
                <p className="hint">
                  The wallet opens this dapp in its own browser so it can sign transactions
                </p>
                <div className="stack-sm">
                  {PHONE_WALLETS.map((wallet) => (
                    <a
                      key={wallet.name}
                      className="btn btn-block"
                      style={{ justifyContent: 'flex-start', gap: 12, padding: '10px 12px' }}
                      href={wallet.href(dappUrl)}
                      rel="noreferrer"
                    >
                      <WalletAvatar name={wallet.name} size={26} />
                      <span className="strong">Open in {wallet.name}</span>
                      <IconExternal size={14} style={{ marginLeft: 'auto' }} />
                    </a>
                  ))}
                </div>
              </>
            ) : null}
          </div>
        </Modal>
      </>
    )
  }

  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button type="button" className="btn" onClick={() => setOpen((value) => !value)} aria-expanded={open}>
        <span className="dot" style={networkReady ? undefined : { background: 'var(--warning)' }} />
        <WalletAvatar name={walletName ?? 'Wallet'} icon={walletIcon} size={18} />
        {networkReady ? shortAddress(address) : 'Wrong network'}
      </button>

      {open ? (
        <div
          className="card"
          style={{
            position: 'absolute',
            right: 0,
            top: 'calc(100% + 8px)',
            minWidth: 292,
            zIndex: 60,
            background: 'var(--panel-solid)',
            boxShadow: 'var(--shadow)',
          }}
        >
          <div className="stack-sm">
            <div className="flex" style={{ gap: 10, alignItems: 'center' }}>
              <WalletAvatar name={walletName ?? 'Wallet'} icon={walletIcon} size={30} />
              <div style={{ minWidth: 0 }}>
                <div className="strong small">{walletName ?? 'Connected wallet'}</div>
                <div className="small muted">Connected wallet</div>
              </div>
            </div>

            <div className="flex between" style={{ gap: 8 }}>
              <span className="mono small" style={{ overflowWrap: 'anywhere' }}>
                {shortAddress(address, 8)}
              </span>
              <button
                type="button"
                className="icon-btn"
                onClick={copyAddress}
                title={copied ? 'Copied' : 'Copy address'}
                aria-label="Copy wallet address"
              >
                {copied ? <IconCheck size={14} /> : <IconCopy size={14} />}
              </button>
            </div>

            <div className="chips">
              <span className={`badge ${networkReady ? 'ok' : 'warn'}`}>
                {networkReady ? 'Correct network' : 'Wrong network'}
              </span>
              {roles.admin ? <span className="badge violet">Admin</span> : null}
              {roles.verifier ? <span className="badge info">Verifier</span> : null}
              {roles.minter ? <span className="badge neutral">Minter</span> : null}
            </div>

            {!networkReady ? (
              <button type="button" className="btn btn-primary btn-sm btn-block" onClick={switchNetwork}>
                Switch to {network?.name ?? 'the registry network'}
              </button>
            ) : null}

            <div className="stack-sm" style={{ gap: 6 }}>
              <button type="button" className="btn btn-sm btn-ghost btn-block" onClick={switchAccount}>
                Switch account
              </button>
              {network ? (
                <a
                  className="btn btn-sm btn-ghost btn-block"
                  href={explorerAddress(network, address)}
                  target="_blank"
                  rel="noreferrer"
                >
                  <IconExternal size={14} /> View on explorer
                </a>
              ) : null}
              <button type="button" className="btn btn-sm btn-danger btn-block" onClick={leave} disabled={leaving}>
                {leaving ? <span className="spinner" /> : null} Disconnect
              </button>
            </div>

            {!available ? <p className="hint">No injected wallet was detected in this browser</p> : null}
          </div>
        </div>
      ) : null}
    </div>
  )
}
