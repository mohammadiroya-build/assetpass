import HowItWorks from '../components/HowItWorks'
import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useWallet } from '../lib/wallet'
import { writeContracts } from '../lib/contracts'
import { useToast } from '../lib/toast'
import { humanError } from '../lib/errors'
import { cancelSubmission } from '../lib/review'
import { purgeStoredFiles } from '../lib/adminStorage'
import {
  fetchAssetTypes,
  fetchAssets,
  fetchAssetsOf,
  fetchCategories,
  fetchStats,
  fetchActiveListingFor,
  type Asset,
  type AssetType,
  type Category,
  type RegistryStats,
} from '../lib/api'
import { formatDate } from '../lib/format'
import AssetImage from '../components/AssetImage'
import RegisterModal from '../components/RegisterModal'
import { listSubmissions, REVIEW_NOTE, type Submission } from '../lib/review'
import { fetchMetadata, gatewayUrl } from '../lib/ipfs'
import { buildLibraryPrefill, loadLibraryAsset, type LibraryPrefill } from '../lib/library'
import { ASSET_TYPES, CATEGORIES } from '../lib/taxonomy'
import { EmptyState, Loading, Modal, Notice, Pagination, StatusBadge, Tabs } from '../components/ui'
import { IconPlus, IconRefresh, IconSearch, IconTrash } from '../components/icons'

const PAGE_SIZE = 6

export default function Assets() {
  const { network, address, signer, roles } = useWallet()
  const notify = useToast()
  const [submissions, setSubmissions] = useState<Submission[]>([])
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const [assets, setAssets] = useState<Asset[]>([])
  const [mine, setMine] = useState<Asset[] | null>(null)
  const [categories, setCategories] = useState<Category[]>([])
  const [assetTypes, setAssetTypes] = useState<AssetType[]>([])
  const [stats, setStats] = useState<RegistryStats | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [tab, setTab] = useState<'all' | 'mine'>('all')
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('all')
  const [category, setCategory] = useState('all')
  const [page, setPage] = useState(0)
  const [registerOpen, setRegisterOpen] = useState(params.get('register') === '1')
  const [refreshKey, setRefreshKey] = useState(0)
  const [prefill, setPrefill] = useState<LibraryPrefill | null>(null)
  const [prefillNote, setPrefillNote] = useState('')
  const [removeTarget, setRemoveTarget] = useState<Asset | null>(null)
  const [removing, setRemoving] = useState(false)

  useEffect(() => {
    if (params.get('register') === '1') setRegisterOpen(true)
  }, [params])

  const librarySlug = params.get('library')

  useEffect(() => {
    if (!librarySlug) {
      setPrefill(null)
      return
    }
    let alive = true
    setRegisterOpen(true)
    setPrefillNote('')
    loadLibraryAsset(librarySlug)
      .then((asset) => buildLibraryPrefill(asset))
      .then((next) => {
        if (!alive) return
        setPrefill(next)
        if (!next.asset.category.key) setPrefillNote('Select a category to continue')
      })
      .catch((issue) => alive && setPrefillNote(issue?.message ?? 'The sample record could not be prepared'))
    return () => {
      alive = false
    }
  }, [librarySlug])

  useEffect(() => {
    if (!network) return
    let alive = true
    setLoading(true)
    setError('')
    Promise.all([fetchStats(network), fetchCategories(network), fetchAssetTypes(network)])
      .then(([nextStats, nextCategories, nextTypes]) => {
        if (!alive) return
        setStats(nextStats)
        setCategories(nextCategories)
        setAssetTypes(nextTypes)
      })
      .catch((issue) => alive && setError(issue?.message ?? 'The registry could not be reached'))
      .finally(() => alive && setLoading(false))
    return () => {
      alive = false
    }
  }, [network, refreshKey])

  useEffect(() => {
    if (!network) return
    let alive = true
    setLoading(true)
    const task =
      tab === 'mine'
        ? address
          ? fetchAssetsOf(network, address)
          : Promise.resolve([])
        : fetchAssets(network, 0, 500)
    task
      .then((rows) => {
        if (!alive) return
        if (tab === 'mine') setMine(rows)
        else setAssets(rows)
      })
      .catch((issue) => alive && setError(issue?.message ?? 'Assets could not be loaded'))
      .finally(() => alive && setLoading(false))
    return () => {
      alive = false
    }
  }, [network, tab, address, refreshKey])

  useEffect(() => {
    if (!address) {
      setSubmissions([])
      return
    }
    let alive = true
    listSubmissions('all', address)
      .then((rows) => alive && setSubmissions(rows.filter((item) => item.status !== 'approved' || Date.now() - item.created < 7 * 86400000)))
      .catch(() => alive && setSubmissions([]))
    return () => {
      alive = false
    }
  }, [address, refreshKey])

  const source = tab === 'mine' ? mine ?? [] : assets

  const removeAsset = async () => {
    if (!network || !signer || !removeTarget) return
    setRemoving(true)
    try {
      const listing = await fetchActiveListingFor(network, removeTarget.id)
      const contracts = writeContracts(network, signer)
      if (listing?.active) {
        const tx = await contracts.marketplace.adminCancelListing(listing.id, 'Removed by the administrator')
        await tx.wait()
      }
      const archived = await contracts.registry.archiveAsset(removeTarget.id, 'Removed by the administrator')
      await archived.wait()

      const metadata = await fetchMetadata(removeTarget.metadataCID).catch(() => null)
      const images = Array.isArray(metadata?.images) ? metadata.images.map((image: any) => image?.cid) : []
      const documents = Array.isArray(metadata?.documents) ? metadata.documents.map((item: any) => item?.cid) : []
      const propertyDocs = Array.isArray(metadata?.properties?.documents)
        ? metadata.properties.documents.map((item: any) => item?.cid)
        : []
      let storageNote = ''
      try {
        const result = await purgeStoredFiles(signer, [removeTarget.metadataCID, metadata?.image, ...images, ...documents, ...propertyDocs])
        if (result.failed.length > 0) storageNote = ` ${result.failed.length} files stayed in storage`
      } catch (issue: any) {
        storageNote = ` Stored files were kept: ${humanError(issue)}`
      }
      notify({ title: 'Asset removed', body: `Passport #${removeTarget.id} is archived and hidden${storageNote}`, tone: 'success' })
      setRemoveTarget(null)
      setRefreshKey((value) => value + 1)
    } catch (issue: any) {
      notify({ title: 'Could not remove the asset', body: humanError(issue), tone: 'error' })
    } finally {
      setRemoving(false)
    }
  }

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase()
    return source
      .filter((asset) => (status === 'all' ? asset.status !== 4 : String(asset.status) === status))
      .filter((asset) => (category === 'all' ? true : asset.categoryId === category))
      .filter((asset) =>
        term
          ? asset.name.toLowerCase().includes(term) ||
            asset.assetRef.toLowerCase().includes(term) ||
            asset.assetTypeId.toLowerCase().includes(term) ||
            asset.categoryId.toLowerCase().includes(term) ||
            String(asset.id) === term
          : true,
      )
      .sort((a, b) => b.id - a.id)
  }, [source, search, status, category])

  const pageRows = filtered.slice(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE)

  useEffect(() => {
    setPage(0)
  }, [search, status, category, tab])

  useEffect(() => {
    const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
    if (page > pages - 1) setPage(pages - 1)
  }, [filtered.length, page])

  const closeRegister = () => {
    setRegisterOpen(false)
    setPrefill(null)
    setPrefillNote('')
    if (params.get('register') || params.get('library')) {
      params.delete('register')
      params.delete('library')
      setParams(params, { replace: true })
    }
  }

  const onRegistered = (assetId: number) => {
    setRefreshKey((value) => value + 1)
    if (assetId) navigate(`/assets/${assetId}`)
  }

  return (
    <div className="stack" style={{ gap: 18 }}>
      <section className="page-head">
        <div>
          <span className="eyebrow">Asset registry</span>
          <h1>Assets</h1>
          <p>
            Every registered asset carries a passport NFT, a pinned metadata record with its technical specifications and its
            whole history on chain
          </p>
        </div>
        <div className="flex wrap" style={{ gap: 10 }}>
          <button type="button" className="btn" onClick={() => setRefreshKey((value) => value + 1)} title="Refresh">
            <IconRefresh size={16} /> Refresh
          </button>
          <button type="button" className="btn btn-primary" onClick={() => setRegisterOpen(true)}>
            <IconPlus size={16} /> Register asset
          </button>
        </div>
      </section>

      <HowItWorks
        items={[
          'Open an asset to view its passport and documents',
          'Register a new asset and send it to a verifier',
          'Approved assets become tradable and insurable',
        ]}
      />

      {error ? <div className="banner error">{error}</div> : null}
      {prefillNote ? <div className="banner error">{prefillNote}</div> : null}

      {submissions.length > 0 ? (
        <section className="card submissions-card">
          <div className="panel-title">
            <h2 style={{ fontSize: 15 }}>Your submissions</h2>
            <span className="hint">{REVIEW_NOTE}</span>
          </div>
          <div className="rows">
            {submissions.map((item) => {
              const cover = item.draft.images.find((image) => image.role === 'main') ?? item.draft.images[0]
              return (
                <div key={item.id} className="row submission-row">
                  <div className="submission-thumb">{cover ? <img src={gatewayUrl(cover.cid)} alt="" loading="lazy" /> : null}</div>
                  <div className="grow" style={{ minWidth: 0 }}>
                    <div className="strong small">{item.name}</div>
                    <div className="small faint">
                      {item.reference} · sent {formatDate(Math.floor(item.created / 1000))}
                    </div>
                    {item.status === 'rejected' && item.review?.reason ? (
                      <div className="small" style={{ color: 'var(--danger)', marginTop: 4 }}>
                        {item.review.reason}
                      </div>
                    ) : null}
                  </div>
                  {item.status === 'approved' && item.review?.assetId ? (
                    <Link className="badge ok" to={`/assets/${item.review.assetId}`}>
                      Verified
                    </Link>
                  ) : item.status === 'pending' && signer ? (
                    <div className="flex" style={{ gap: 8, alignItems: 'center' }}>
                      <span className="badge warn">In review</span>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={async () => {
                          try {
                            await cancelSubmission(signer, item.id)
                            setSubmissions((list) => list.filter((entry) => entry.id !== item.id))
                            notify({ title: 'Submission withdrawn', body: 'The reference is free again', tone: 'success' })
                          } catch (error: any) {
                            notify({ title: 'Could not withdraw', body: humanError(error), tone: 'error' })
                          }
                        }}
                      >
                        Withdraw
                      </button>
                    </div>
                  ) : (
                    <span className={`badge ${item.status === 'rejected' ? 'bad' : 'warn'}`}>
                      {item.status === 'rejected' ? 'Needs changes' : 'In review'}
                    </span>
                  )}
                </div>
              )
            })}
          </div>
        </section>
      ) : null}

      <div className="flex wrap between" style={{ gap: 10 }}>
        <Tabs
          tabs={[
            { id: 'all', label: 'All assets', count: stats?.total ?? assets.length },
            { id: 'mine', label: 'My assets', count: mine?.length },
          ]}
          value={tab}
          onChange={(value) => setTab(value as 'all' | 'mine')}
        />
      </div>

      <div className="toolbar">
        <div className="search">
          <IconSearch size={16} />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search by name, reference, type or ID"
            aria-label="Search assets"
          />
        </div>
        <select value={status} onChange={(event) => setStatus(event.target.value)} aria-label="Filter by status">
          <option value="all">All statuses</option>
          <option value="1">Active</option>
          <option value="2">Locked</option>
          <option value="3">Revoked</option>
          <option value="4">Archived</option>
        </select>
        <select value={category} onChange={(event) => setCategory(event.target.value)} aria-label="Filter by category">
          <option value="all">All categories</option>
          {categories.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
        <span className="result-count">
          {filtered.length} result{filtered.length === 1 ? '' : 's'}
        </span>
      </div>

      {tab === 'mine' && !address ? (
        <EmptyState title="Connect a wallet" description="Connect the wallet that owns the passports you want to see" />
      ) : loading && source.length === 0 ? (
        <Loading label="Loading passports" />
      ) : pageRows.length === 0 ? (
        <EmptyState
          title={source.length === 0 ? 'No assets registered yet' : 'No assets match'}
          description={
            source.length === 0
              ? 'Issue the first passport: add images, a technical datasheet and publish the metadata record'
              : 'Try a different filter or search term'
          }
          action={
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setRegisterOpen(true)}>
              <IconPlus size={14} /> Register asset
            </button>
          }
        />
      ) : (
        <div className="asset-grid asset-grid-6">
          {pageRows.map((asset) => (
            <div key={asset.id} className="asset-card-wrap">
              <Link to={`/assets/${asset.id}`} className="asset-card">
              <div className="thumb">
                <AssetImage cid={asset.metadataCID} name={asset.name} />
              </div>
              <div className="body">
                <div className="flex between" style={{ gap: 8 }}>
                  <span className="ref mono">#{asset.id}</span>
                  <StatusBadge status={asset.status} verified={asset.verified} />
                </div>
                <h3 title={asset.name}>{asset.name}</h3>
                <div className="ref mono">{asset.assetRef}</div>
                <div className="meta">
                  <span className="small faint">
                    {categories.find((item) => item.id === asset.categoryId)?.name ?? asset.categoryId}
                  </span>
                  <span className="small faint">{formatDate(asset.registeredAt).split(',')[0]}</span>
                </div>
              </div>
              </Link>
              {roles.admin ? (
                <button
                  type="button"
                  className="asset-remove"
                  onClick={() => setRemoveTarget(asset)}
                  aria-label={`Remove ${asset.name}`}
                  title="Remove asset"
                >
                  <IconTrash size={14} />
                </button>
              ) : null}
            </div>
          ))}
        </div>
      )}

      <Pagination page={page} pageSize={PAGE_SIZE} total={filtered.length} onPage={setPage} />

      {network ? (
        <RegisterModal
          open={registerOpen}
          onClose={closeRegister}
          onSubmitted={() => setRefreshKey((value) => value + 1)}
          onRegistered={onRegistered}
          network={network}
          categories={categories.length > 0 ? categories : CATEGORIES}
          assetTypes={assetTypes.length > 0 ? assetTypes : ASSET_TYPES}
          prefill={prefill}
        />
      ) : null}

      <Modal
        open={Boolean(removeTarget)}
        title="Remove this asset"
        subtitle="The passport is archived and its files leave storage"
        onClose={() => (removing ? null : setRemoveTarget(null))}
        width={520}
        footer={
          <>
            <button type="button" className="btn" onClick={() => setRemoveTarget(null)} disabled={removing}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" onClick={removeAsset} disabled={removing}>
              <IconTrash size={15} /> {removing ? 'Removing' : 'Remove asset'}
            </button>
          </>
        }
      >
        <div className="stack" style={{ gap: 12 }}>
          <p className="muted" style={{ margin: 0 }}>
            Passport #{removeTarget?.id} {removeTarget?.name} will disappear from the registry view and any open listing is cancelled
          </p>
          <Notice tone="warn">
            Stored files are deleted from the storage worker and cannot be restored. The on chain record stays archived for audit
          </Notice>
        </div>
      </Modal>
    </div>
  )
}
