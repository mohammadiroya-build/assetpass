import HowItWorks from '../components/HowItWorks'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { formatEther } from 'ethers'
import { useWallet } from '../lib/wallet'
import { writeContracts, sameAddress } from '../lib/contracts'
import { fetchAsset, fetchListings, fetchMarketplaceStats, type Asset, type Listing } from '../lib/api'
import { formatAmount, formatDate, formatNumber, shortAddress } from '../lib/format'
import { humanError } from '../lib/errors'
import { useToast } from '../lib/toast'
import AssetImage from '../components/AssetImage'
import { EmptyState, Loading, Notice, Pagination } from '../components/ui'
import { IconRefresh, IconTag } from '../components/icons'

const PAGE_SIZE = 6

interface Row extends Listing {
  asset: Asset | null
}

export default function Marketplace() {
  const { network, address, signer, networkReady } = useWallet()
  const notify = useToast()
  const [rows, setRows] = useState<Row[]>([])
  const [stats, setStats] = useState<{ total: number; sales: number; volume: bigint; paused: boolean; feeBps: number } | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [page, setPage] = useState(0)
  const [busy, setBusy] = useState(0)
  const [refreshKey, setRefreshKey] = useState(0)

  useEffect(() => {
    if (!network) return
    let alive = true
    setLoading(true)
    setError('')
    Promise.all([fetchListings(network, 0, 200), fetchMarketplaceStats(network)])
      .then(async ([listings, nextStats]) => {
        if (!alive) return
        setStats(nextStats)
        const assets = await Promise.all(listings.map((listing) => fetchAsset(network, listing.assetId).catch(() => null)))
        if (!alive) return
        setRows(listings.map((listing, index) => ({ ...listing, asset: assets[index] })).sort((a, b) => b.id - a.id))
      })
      .catch((issue) => alive && setError(issue?.message ?? 'Listings could not be loaded'))
      .finally(() => alive && setLoading(false))
    return () => {
      alive = false
    }
  }, [network, refreshKey])

  const buy = async (listing: Row) => {
    if (!network || !signer) {
      notify({ title: 'Connect a wallet', body: 'The purchase settles on chain', tone: 'error' })
      return
    }
    if (!networkReady) {
      notify({ title: 'Wrong network', body: 'Switch the wallet to the registry network', tone: 'error' })
      return
    }
    setBusy(listing.id)
    try {
      const contracts = writeContracts(network, signer)
      const tx = await contracts.marketplace.buy(listing.id, { value: listing.price })
      await tx.wait()
      notify({ title: 'Passport transferred', body: `Paid ${formatAmount(formatEther(listing.price))} ${network.nativeCurrency.symbol}`, tone: 'success' })
      setRefreshKey((value) => value + 1)
    } catch (issue: any) {
      notify({ title: 'Purchase failed', body: humanError(issue), tone: 'error' })
    } finally {
      setBusy(0)
    }
  }

  const pageRows = rows.slice(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE)

  useEffect(() => {
    const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE))
    if (page > pages - 1) setPage(pages - 1)
  }, [rows.length, page])

  return (
    <div className="stack" style={{ gap: 18 }}>
      <section className="page-head">
        <div>
          <span className="eyebrow">Secondary market</span>
          <h1>Marketplace</h1>
          <p>
            Trade verified asset passports at a price the holder sets. The transfer and the payment settle in one
            transaction, so the passport never leaves custody in between
          </p>
        </div>
        <div className="flex wrap" style={{ gap: 10 }}>
          <button type="button" className="btn" onClick={() => setRefreshKey((value) => value + 1)}>
            <IconRefresh size={16} /> Refresh
          </button>
          <Link className="btn btn-primary" to="/assets">
            <IconTag size={16} /> List an asset
          </Link>
        </div>
      </section>

      <HowItWorks
        items={[
          'Sellers list an active passport at a fixed price',
          'Buyers pay in the network token and receive the passport',
          'The protocol fee is taken from each sale',
        ]}
      />

      {error ? <div className="banner error">{error}</div> : null}
      {stats?.paused ? <Notice tone="warn">The marketplace is paused right now, new listings and purchases are blocked</Notice> : null}

      <section className="grid-4">
        <div className="stat">
          <div className="stat-label">Active listings</div>
          <div className="stat-value">{loading ? '…' : formatNumber(rows.length)}</div>
          <div className="stat-foot">{formatNumber(stats?.total ?? 0)} created in total</div>
        </div>
        <div className="stat">
          <div className="stat-label">Sales</div>
          <div className="stat-value">{loading ? '…' : formatNumber(stats?.sales ?? 0)}</div>
          <div className="stat-foot">Settled transfers</div>
        </div>
        <div className="stat">
          <div className="stat-label">Volume</div>
          <div className="stat-value">{loading || !stats ? '…' : formatAmount(formatEther(stats.volume))}</div>
          <div className="stat-foot">{network?.nativeCurrency.symbol ?? 'Native token'}</div>
        </div>
        <div className="stat">
          <div className="stat-label">Protocol fee</div>
          <div className="stat-value">{loading || !stats ? '…' : `${(stats.feeBps / 100).toFixed(2)}%`}</div>
          <div className="stat-foot">Charged on settlement</div>
        </div>
      </section>

      {loading && rows.length === 0 ? (
        <Loading label="Loading listings" />
      ) : pageRows.length === 0 ? (
        <EmptyState
          title="No passport is listed"
          description="When a holder lists a passport it appears here with its cover image, price and seller"
          action={
            <Link className="btn btn-sm btn-primary" to="/assets">
              Browse assets
            </Link>
          }
        />
      ) : (
        <div className="asset-grid asset-grid-6">
          {pageRows.map((row) => (
            <div key={row.id} className="asset-card">
              <Link to={`/assets/${row.assetId}`} className="thumb">
                <AssetImage cid={row.asset?.metadataCID} name={row.asset?.name ?? `Asset ${row.assetId}`} />
              </Link>
              <div className="body">
                <div className="flex between" style={{ gap: 8 }}>
                  <span className="ref mono">#{row.assetId}</span>
                  {row.asset?.verified ? <span className="badge info">Verified</span> : <span className="badge neutral">Unverified</span>}
                </div>
                <Link to={`/assets/${row.assetId}`}>
                  <h3 style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {row.asset?.name ?? `Asset ${row.assetId}`}
                  </h3>
                </Link>
                <div className="ref mono">{row.asset?.assetRef ?? ''}</div>
                <div className="flex between" style={{ marginTop: 2 }}>
                  <span className="strong">
                    {formatAmount(formatEther(row.price))} {network?.nativeCurrency.symbol}
                  </span>
                  <span className="small faint">{formatDate(row.createdAt).split(',')[0]}</span>
                </div>
                <div className="small faint">Seller {shortAddress(row.seller)}</div>
                {sameAddress(row.seller, address) ? (
                  <Link className="btn btn-sm btn-block" to={`/assets/${row.assetId}`}>
                    Manage listing
                  </Link>
                ) : (
                  <button type="button" className="btn btn-primary btn-sm btn-block" onClick={() => buy(row)} disabled={busy === row.id}>
                    {busy === row.id ? <span className="spinner" /> : null} Buy passport
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      <Pagination page={page} pageSize={PAGE_SIZE} total={rows.length} onPage={setPage} />
    </div>
  )
}
