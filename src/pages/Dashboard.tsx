import HowItWorks from '../components/HowItWorks'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useWallet } from '../lib/wallet'
import { fetchAssets, fetchCategories, fetchStats, fetchVerifiers, type Asset, type Category, type RegistryStats, type VerifierRecord } from '../lib/api'
import { uploadHealth } from '../lib/ipfs'
import { formatNumber } from '../lib/format'
import AssetImage from '../components/AssetImage'
import HeroScene from '../components/HeroScene'
import { StatusBadge } from '../components/ui'
import { IconBox, IconLock, IconShield, IconSparkles, IconUpload } from '../components/icons'

export default function Dashboard() {
  const { network, networkReady, address, roles } = useWallet()
  const [stats, setStats] = useState<RegistryStats | null>(null)
  const [assets, setAssets] = useState<Asset[]>([])
  const [categories, setCategories] = useState<Category[]>([])
  const [verifiers, setVerifiers] = useState<VerifierRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [pinning, setPinning] = useState<{ ok: boolean; storage?: string } | null>(null)

  useEffect(() => {
    if (!network) return
    let alive = true
    setLoading(true)
    setError('')
    Promise.all([
      fetchStats(network),
      fetchAssets(network, 0, 24),
      fetchCategories(network).catch(() => []),
      fetchVerifiers(network).catch(() => []),
    ])
      .then(([nextStats, nextAssets, nextCategories, nextVerifiers]) => {
        if (!alive) return
        setStats(nextStats)
        setAssets(nextAssets.filter((asset) => asset.status !== 4).slice(0, 6))
        setCategories(nextCategories)
        setVerifiers(nextVerifiers)
      })
      .catch((issue) => alive && setError(issue?.message ?? 'The registry could not be reached'))
      .finally(() => alive && setLoading(false))
    uploadHealth().then((health) => alive && setPinning(health))
    return () => {
      alive = false
    }
  }, [network, networkReady])

  const taxonomyReady = (stats?.categories ?? 0) > 0 && (stats?.assetTypes ?? 0) > 0

  return (
    <div className="stack" style={{ gap: 22 }}>
      {!address ? (
        <div className="banner">
          <span>Connect a wallet to register assets, trade passports or manage insurance claims</span>
          <Link className="btn btn-sm" to="/assets">
            Browse the registry
          </Link>
        </div>
      ) : null}

      <section className="hero">
        <div>
          <span className="eyebrow">Real-world asset registry</span>
          <h1>
            Every asset, one <span className="accent">verifiable passport</span>
          </h1>
          <p className="lead">
            AssetPass binds real-world assets to an ERC-721 passport, a pinned metadata record with its technical
            specifications and a complete on-chain history of ownership, verification and cover
          </p>
          <div className="hero-actions">
            <Link className="btn btn-primary" to="/assets?register=1">
              <IconUpload size={16} /> Register asset
            </Link>
            <Link className="btn" to="/inspect">
              <IconSparkles size={16} /> Inspect metadata
            </Link>
          </div>
          <ul className="hero-points">
            <li>Content-addressed records</li>
            <li>Verifier attestations</li>
            <li>Market and insurance ready</li>
          </ul>
        </div>
        <HeroScene />
      </section>

      <HowItWorks
        items={[
          'Connect a wallet to register, trade or insure an asset',
          'Verifiers review each record before it goes live',
          'Every action settles on chain and stays auditable',
        ]}
      />

      {error ? <div className="banner error">{error}</div> : null}

      <section className="grid-4">
        <div className="stat">
          <div className="stat-label">
            <IconBox size={13} /> Passports
          </div>
          <div className="stat-value">{loading ? '…' : formatNumber(stats?.total ?? 0)}</div>
          <div className="stat-foot">{formatNumber(stats?.active ?? 0)} active</div>
        </div>
        <div className="stat">
          <div className="stat-label">
            <IconLock size={13} /> Restricted
          </div>
          <div className="stat-value">{loading ? '…' : formatNumber((stats?.locked ?? 0) + (stats?.revoked ?? 0))}</div>
          <div className="stat-foot">{formatNumber(stats?.archived ?? 0)} archived</div>
        </div>
        <div className="stat">
          <div className="stat-label">
            <IconShield size={13} /> Attestations
          </div>
          <div className="stat-value">{loading ? '…' : formatNumber(stats?.attestations ?? 0)}</div>
          <div className="stat-foot">{formatNumber(stats?.verifiers ?? 0)} verifiers enrolled</div>
        </div>
        <div className="stat">
          <div className="stat-label">Taxonomy</div>
          <div className="stat-value">{loading ? '…' : formatNumber(stats?.assetTypes ?? 0)}</div>
          <div className="stat-foot">{formatNumber(stats?.categories ?? 0)} categories</div>
        </div>
      </section>

      <div className="grid-2" style={{ alignItems: 'start' }}>
        <section className="card">
          <div className="panel-title">
            <h2>Latest passports</h2>
            <Link className="small link" to="/assets">
              View all
            </Link>
          </div>
          {assets.length === 0 ? (
            <p className="small muted">
              Nothing registered yet. The first passport you issue appears here with its cover image and status
            </p>
          ) : (
            <div className="rows" style={{ margin: '0 -22px -22px' }}>
              {assets.map((asset) => (
                <Link key={asset.id} to={`/assets/${asset.id}`} className="row">
                  <div className="flex" style={{ minWidth: 0, gap: 12 }}>
                    <span style={{ width: 44, height: 44, borderRadius: 10, overflow: 'hidden', flex: 'none' }}>
                      <AssetImage cid={asset.metadataCID} name={asset.name} />
                    </span>
                    <div style={{ minWidth: 0 }}>
                      <div className="strong small" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {asset.name}
                      </div>
                      <div className="small faint">
                        #{asset.id} · {asset.assetRef}
                      </div>
                    </div>
                  </div>
                  <StatusBadge status={asset.status} verified={asset.verified} />
                </Link>
              ))}
            </div>
          )}
        </section>

        <div className="stack">
          <section className="card">
            <div className="panel-title">
              <h2>Registry readiness</h2>
              <span className={`badge ${taxonomyReady ? 'ok' : 'warn'}`}>{taxonomyReady ? 'Ready' : 'Needs setup'}</span>
            </div>
            <div className="stack-sm">
              <div className="flex between small">
                <span className="muted">Categories</span>
                <span className="mono">{stats?.categories ?? 0}</span>
              </div>
              <div className="flex between small">
                <span className="muted">Asset types</span>
                <span className="mono">{stats?.assetTypes ?? 0}</span>
              </div>
              <div className="flex between small">
                <span className="muted">Active verifiers</span>
                <span className="mono">{verifiers.filter((verifier) => verifier.active).length}</span>
              </div>
              <div className="flex between small">
                <span className="muted">Pinning service</span>
                <span className={`badge ${pinning?.ok ? 'ok' : 'warn'}`}>{pinning?.ok ? (pinning.storage ?? 'online') : 'unreachable'}</span>
              </div>
            </div>
            {!taxonomyReady ? (
              <div className="divider" />
            ) : null}
            {!taxonomyReady ? (
              <p className="small muted">
                Registration needs an active category and asset type, so {roles.admin ? 'open the admin console to publish the taxonomy in one transaction' : 'ask a registry administrator to publish the taxonomy'}
              </p>
            ) : null}
            {roles.admin ? (
              <div className="divider" />
            ) : null}
            {roles.admin ? (
              <Link className="btn btn-sm btn-block" to="/admin">
                Open admin console
              </Link>
            ) : null}
          </section>

          <section className="card">
            <div className="panel-title">
              <h2>How a passport works</h2>
            </div>
            <ol className="small muted" style={{ paddingLeft: 18, margin: 0, display: 'grid', gap: 8, lineHeight: 1.5 }}>
              <li>Images and documents are pinned to content addresses, then a standards-compliant metadata record is written</li>
              <li>The record CID is anchored on chain and the registry mints the passport to the owner</li>
              <li>A verifier attests the asset, which unlocks the secondary market and insurance cover</li>
            </ol>
          </section>
        </div>
      </div>

      <section className="card">
        <div className="panel-title">
          <h2>Categories on this network</h2>
          <span className="hint">{categories.filter((category) => category.active).length} active</span>
        </div>
        {categories.length === 0 ? (
          <p className="small muted">No category has been published yet</p>
        ) : (
          <div className="chips">
            {categories.map((category) => (
              <span key={category.id} className="chip" title={category.description}>
                {category.name}
              </span>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
