import { useEffect, useState, type ReactNode } from 'react'
import { Link, NavLink, useLocation } from 'react-router-dom'
import { useWallet } from '../lib/wallet'
import BrandMark from './BrandMark'
import ConnectButton from './ConnectButton'
import { IconClose, IconGithub, IconMenu, IconMoon, IconSparkles, IconSun } from './icons'
import { SOURCE_REPO_URL } from '../lib/links'

const NAV = [
  { to: '/', label: 'Dashboard', end: true },
  { to: '/assets', label: 'Assets' },
  { to: '/testing-library', label: 'Testing Library' },
  { to: '/marketplace', label: 'Marketplace' },
  { to: '/insurance', label: 'Insurance' },
  { to: '/verifier', label: 'Verifier' },
  { to: '/admin', label: 'Admin' },
  { to: '/deploy', label: 'Deploy' },
  { to: '/inspect', label: 'Inspector' },
]

type Theme = 'dark' | 'light' | 'aurora'

function readTheme(): Theme {
  const stored = localStorage.getItem('assetpass.theme')
  return stored === 'light' || stored === 'aurora' ? stored : 'dark'
}

export default function Shell({ children }: { children: ReactNode }) {
  const { network, networkReady, chainId, configError, reloadConfig, roles, address } = useWallet()
  const [theme, setTheme] = useState<Theme>(readTheme)
  const [menuOpen, setMenuOpen] = useState(false)
  const location = useLocation()

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    localStorage.setItem('assetpass.theme', theme)
    const meta = document.querySelector('meta[name="theme-color"]')
    if (meta) {
      meta.setAttribute('content', theme === 'light' ? '#f5f8f7' : theme === 'aurora' ? '#0b0714' : '#060a09')
    }
  }, [theme])

  useEffect(() => {
    setMenuOpen(false)
  }, [location.pathname])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const adminOnly = new Set(['/admin', '/deploy'])
  const canVerify = Boolean(address) && (roles.admin || roles.verifier)
  const nav = NAV.filter((item) => {
    if (item.to === '/verifier') return canVerify
    return !adminOnly.has(item.to) || (Boolean(address) && roles.admin)
  })

  return (
    <div className="app-shell">
      <header className="topbar">
        <Link to="/" className="brand" aria-label="AssetPass home">
          <span className="brand-mark">
            <BrandMark />
          </span>
          <span className="brand-text">
            <strong>AssetPass</strong>
            <small>Verified asset passports</small>
          </span>
        </Link>

        <nav className="nav" aria-label="Primary">
          {nav.map((item) => (
            <NavLink key={item.to} to={item.to} end={(item as any).end} className={({ isActive }) => (isActive ? 'active' : '')}>
              {item.label}
            </NavLink>
          ))}
        </nav>

        <div className="topbar-right">
          <span className="net-pill" title={network ? `${network.rpcUrl}` : 'Loading network'}>
            <span className={`dot ${networkReady ? '' : 'warn'}`} />
            {network ? network.name : 'Loading network'}
          </span>
          <button
            type="button"
            className="icon-btn"
            onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
            title={theme === 'light' ? 'Switch to dark theme' : 'Switch to light theme'}
            aria-label="Toggle colour theme"
          >
            {theme === 'light' ? <IconMoon size={17} /> : <IconSun size={17} />}
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={() => setTheme(theme === 'aurora' ? 'dark' : 'aurora')}
            title="Aurora palette"
            aria-label="Toggle aurora palette"
            style={theme === 'aurora' ? { color: 'var(--accent)', borderColor: 'rgba(var(--accent-rgb),0.4)' } : undefined}
          >
            <IconSparkles size={17} />
          </button>
          <a
            className="icon-btn"
            href={SOURCE_REPO_URL}
            target="_blank"
            rel="noreferrer"
            title="Source code on GitHub"
            aria-label="Source code on GitHub"
          >
            <IconGithub size={17} />
          </a>
          <ConnectButton />
          <button type="button" className="icon-btn menu-btn" onClick={() => setMenuOpen(true)} aria-label="Open menu">
            <IconMenu size={18} />
          </button>
        </div>
      </header>

      {configError ? (
        <div className="main" style={{ paddingBottom: 0 }}>
          <div className="banner error" role="alert">
            <span>Network configuration unavailable: {configError}</span>
            <button type="button" className="btn btn-sm" onClick={reloadConfig}>
              Try again
            </button>
          </div>
        </div>
      ) : null}

      <main className="main">{children}</main>

      <footer className="footer">
        <span>
          AssetPass · passports, technical records, secondary market and cover on one registry
          {network ? ` ${network.name} · chain ${chainId ?? network.chainId}` : ''}
        </span>
        <span className="flex wrap" style={{ gap: 16 }}>
          <Link to="/inspect">Metadata inspector</Link>
          {network?.explorerUrl ? (
            <a href={network.explorerUrl} target="_blank" rel="noreferrer">
              Block explorer
            </a>
          ) : null}
          {network?.faucetUrl ? (
            <a href={network.faucetUrl} target="_blank" rel="noreferrer">
              Faucet
            </a>
          ) : null}
        </span>
      </footer>

      <div className={`sheet${menuOpen ? ' open' : ''}`}>
        <div className="scrim" onClick={() => setMenuOpen(false)} />
        <div className="panel" role="dialog" aria-modal="true" aria-label="Menu">
          <div className="flex between" style={{ marginBottom: 10 }}>
            <span className="strong">Menu</span>
            <button type="button" className="icon-btn" onClick={() => setMenuOpen(false)} aria-label="Close menu">
              <IconClose size={16} />
            </button>
          </div>
          {nav.map((item) => (
            <NavLink key={item.to} to={item.to} end={(item as any).end} className={({ isActive }) => (isActive ? 'active' : '')}>
              {item.label}
            </NavLink>
          ))}
          <div className="flex" style={{ gap: 8, marginTop: 8 }}>
            <button type="button" className="btn btn-sm" onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}>
              {theme === 'light' ? <IconMoon size={15} /> : <IconSun size={15} />} {theme === 'light' ? 'Dark theme' : 'Light theme'}
            </button>
            <button type="button" className="btn btn-sm" onClick={() => setTheme(theme === 'aurora' ? 'dark' : 'aurora')}>
              <IconSparkles size={15} /> Aurora
            </button>
          </div>
          <div className="net-pill" style={{ display: 'inline-flex', marginTop: 12, alignSelf: 'flex-start' }}>
            <span className={`dot ${networkReady ? '' : 'warn'}`} />
            {network?.name ?? 'No network'}
          </div>
        </div>
      </div>
    </div>
  )
}
