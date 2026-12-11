import HowItWorks from '../components/HowItWorks'
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useWallet } from '../lib/wallet'
import { writeContracts, sameAddress } from '../lib/contracts'
import { fetchAssets, fetchVerifiers, type Asset, type VerifierRecord } from '../lib/api'
import { formatDate, formatNumber, shortAddress } from '../lib/format'
import { humanError } from '../lib/errors'
import { useToast } from '../lib/toast'
import AssetImage from '../components/AssetImage'
import ReviewModal from '../components/ReviewModal'
import { listSubmissions, type Submission } from '../lib/review'
import { gatewayUrl } from '../lib/ipfs'
import { ASSET_TYPES, CATEGORIES } from '../lib/taxonomy'
import { EmptyState, Field, Loading, Modal, Notice } from '../components/ui'
import { IconCheck, IconRefresh, IconShield } from '../components/icons'

export default function Verifier() {
  const { network, address, signer, networkReady, roles } = useWallet()
  const notify = useToast()
  const [assets, setAssets] = useState<Asset[]>([])
  const [verifiers, setVerifiers] = useState<VerifierRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [refreshKey, setRefreshKey] = useState(0)
  const [target, setTarget] = useState<Asset | null>(null)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [submissions, setSubmissions] = useState<Submission[]>([])
  const [subError, setSubError] = useState('')
  const [reviewing, setReviewing] = useState<Submission | null>(null)

  const allowed = Boolean(address) && (roles.admin || roles.verifier)

  useEffect(() => {
    if (!allowed) {
      setSubmissions([])
      setSubError('')
      return
    }
    let alive = true
    setSubError('')
    listSubmissions('pending')
      .then((rows) => alive && setSubmissions(rows.sort((a, b) => a.created - b.created)))
      .catch((issue) => alive && setSubError(issue?.message ?? 'Submissions could not be loaded'))
    return () => {
      alive = false
    }
  }, [refreshKey, allowed])

  useEffect(() => {
    if (!network || !allowed) {
      setLoading(false)
      return
    }
    let alive = true
    setLoading(true)
    setError('')
    Promise.all([fetchAssets(network, 0, 200), fetchVerifiers(network)])
      .then(([nextAssets, nextVerifiers]) => {
        if (!alive) return
        setAssets(nextAssets)
        setVerifiers(nextVerifiers)
      })
      .catch((issue) => alive && setError(issue?.message ?? 'The verification queue could not be loaded'))
      .finally(() => alive && setLoading(false))
    return () => {
      alive = false
    }
  }, [network, refreshKey, allowed])

  const record = useMemo(
    () => (address ? verifiers.find((item) => sameAddress(item.account, address)) ?? null : null),
    [verifiers, address],
  )

  const queue = useMemo(() => assets.filter((asset) => !asset.verified && asset.status === 1), [assets])
  const verified = useMemo(() => assets.filter((asset) => asset.verified).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 12), [assets])

  const attest = async () => {
    if (!target || !network || !signer) return
    if (!networkReady) {
      notify({ title: 'Wrong network', body: 'Switch the wallet to the registry network', tone: 'error' })
      return
    }
    setBusy(true)
    try {
      const contracts = writeContracts(network, signer)
      const tx = await contracts.registry.verifyAsset(target.id, note.trim())
      await tx.wait()
      notify({ title: 'Asset attested', body: `Asset #${target.id} is now verified`, tone: 'success' })
      setTarget(null)
      setNote('')
      setRefreshKey((value) => value + 1)
    } catch (issue: any) {
      notify({ title: 'Attestation failed', body: humanError(issue), tone: 'error' })
    } finally {
      setBusy(false)
    }
  }

  if (!allowed) {
    return (
      <div className="stack" style={{ gap: 18 }}>
        <section className="page-head">
          <div>
            <span className="eyebrow">Attestation desk</span>
            <h1>Verifier workspace</h1>
            <p>This queue is available to enrolled verifiers and registry administrators only</p>
          </div>
        </section>
        <EmptyState
          title={address ? 'Verifier access required' : 'Connect a verifier wallet'}
          description={
            address
              ? `The connected account ${shortAddress(address)} does not hold the verifier role`
              : 'Connect the wallet enrolled as a verifier or the registry administrator'
          }
        />
      </div>
    )
  }

  return (
    <div className="stack" style={{ gap: 18 }}>
      <section className="page-head">
        <div>
          <span className="eyebrow">Attestation desk</span>
          <h1>Verifier workspace</h1>
          <p>
            Review the documents and technical record attached to a passport, then attest it. The attestation is signed
            by the verifier account and stays in the passport history
          </p>
        </div>
        <button type="button" className="btn" onClick={() => setRefreshKey((value) => value + 1)}>
          <IconRefresh size={16} /> Refresh
        </button>
      </section>

      <HowItWorks
        items={[
          'Review the submitted record and its documents',
          'Approve to register the asset, reject to send it back',
          'Only enrolled verifiers see the queue',
        ]}
      />

      {error ? <div className="banner error">{error}</div> : null}

      <section className="grid-3">
        <div className="stat">
          <div className="stat-label">Awaiting review</div>
          <div className="stat-value">{loading ? '…' : formatNumber(submissions.length + queue.length)}</div>
          <div className="stat-foot">
            {formatNumber(submissions.length)} submitted · {formatNumber(queue.length)} unverified
          </div>
        </div>
        <div className="stat">
          <div className="stat-label">Verified</div>
          <div className="stat-value">{loading ? '…' : formatNumber(assets.filter((asset) => asset.verified).length)}</div>
          <div className="stat-foot">Attested passports</div>
        </div>
        <div className="stat">
          <div className="stat-label">Enrolled verifiers</div>
          <div className="stat-value">{loading ? '…' : formatNumber(verifiers.length)}</div>
          <div className="stat-foot">{formatNumber(verifiers.filter((item) => item.active).length)} active</div>
        </div>
      </section>

      {!loading && verifiers.filter((item) => item.active).length === 0 ? (
        <Notice tone="warn">
          No verifier is enrolled on this registry yet, so only an administrator wallet can approve or reject a
          submission. Enrol the wallets that will do the checking from Admin → Verifiers, then this page becomes
          the operational queue
        </Notice>
      ) : null}

      {address && !record ? (
        <Notice tone="warn">
          The connected account is not an enrolled verifier. Attestation will revert until a registry administrator adds
          it on the admin console
        </Notice>
      ) : null}

      {record ? (
        <div className="card">
          <div className="flex between wrap" style={{ gap: 12 }}>
            <div>
              <div className="flex" style={{ gap: 8 }}>
                <IconShield size={18} />
                <strong>{record.name || shortAddress(record.account)}</strong>
                <span className={`badge ${record.active ? 'ok' : 'neutral'}`}>{record.active ? 'Active' : 'Suspended'}</span>
              </div>
              <div className="small faint">
                {record.region || 'No region set'} · enrolled {formatDate(record.addedAt)} · {formatNumber(record.attestations)} attestations
              </div>
            </div>
            <span className="ref mono">{record.account}</span>
          </div>
        </div>
      ) : null}

      <h2 style={{ fontSize: 18 }}>Submitted by owners</h2>
      {subError ? <div className="banner error">{subError}</div> : null}
      {submissions.length === 0 && !subError ? (
        <EmptyState title="No submissions right now" description="When an owner sends an asset for review it shows up here with its photos and details" />
      ) : (
        <div className="asset-grid">
          {submissions.map((item) => {
            const cover = item.draft.images.find((image) => image.role === 'main') ?? item.draft.images[0]
            const categoryName = CATEGORIES.find((entry) => entry.id === item.draft.categoryId)?.name ?? item.draft.categoryId
            const typeName = ASSET_TYPES.find((entry) => entry.id === item.draft.assetTypeId)?.name ?? item.draft.assetTypeId
            const place = [item.draft.city, item.draft.country].filter(Boolean).join(', ')
            return (
              <div key={item.id} className="asset-card">
                <button type="button" className="thumb thumb-button" onClick={() => setReviewing(item)} aria-label={`Review ${item.name}`}>
                  {cover ? <img src={gatewayUrl(cover.cid)} alt={item.name} loading="lazy" /> : null}
                </button>
                <div className="body">
                  <div className="flex between" style={{ gap: 8 }}>
                    <span className="ref mono">{item.reference}</span>
                    <span className="badge warn">Waiting</span>
                  </div>
                  <h3 title={item.name}>{item.name}</h3>
                  <div className="small faint">
                    {categoryName} · {typeName}
                  </div>
                  <div className="small faint">
                    {place ? `${place} · ` : ''}
                    {item.draft.images.length} photo{item.draft.images.length === 1 ? '' : 's'} · {item.draft.documents.length} doc
                    {item.draft.documents.length === 1 ? '' : 's'}
                  </div>
                  <div className="small faint">
                    {shortAddress(item.submitter)} · {formatDate(Math.floor(item.created / 1000))}
                  </div>
                  <button type="button" className="btn btn-sm btn-primary" style={{ justifyContent: 'center' }} onClick={() => setReviewing(item)}>
                    <IconCheck size={14} /> Review
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      )}

      <h2 style={{ fontSize: 18 }}>Registered but not verified</h2>
      {loading && assets.length === 0 ? (
        <Loading label="Loading queue" />
      ) : queue.length === 0 ? (
        <EmptyState
          title="Nothing is waiting for review"
          description="Passports registered by an administrator without an attestation appear here"
          action={
            <Link className="btn btn-sm" to="/assets">
              Open the registry
            </Link>
          }
        />
      ) : (
        <div className="asset-grid">
          {queue.map((asset) => (
            <div key={asset.id} className="asset-card">
              <Link to={`/assets/${asset.id}`} className="thumb">
                <AssetImage cid={asset.metadataCID} name={asset.name} />
              </Link>
              <div className="body">
                <div className="flex between">
                  <span className="ref mono">#{asset.id}</span>
                  <span className="badge neutral">Unverified</span>
                </div>
                <Link to={`/assets/${asset.id}`}>
                  <h3 style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{asset.name}</h3>
                </Link>
                <div className="ref mono">{asset.assetRef}</div>
                <div className="small faint">
                  Owner {shortAddress(asset.owner)} · {formatDate(asset.registeredAt)}
                </div>
                <div className="flex" style={{ gap: 8 }}>
                  <Link className="btn btn-sm" to={`/assets/${asset.id}`} style={{ flex: 1, justifyContent: 'center' }}>
                    Inspect
                  </Link>
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    style={{ flex: 1, justifyContent: 'center' }}
                    onClick={() => {
                      setTarget(asset)
                      setNote('')
                    }}
                  >
                    <IconCheck size={14} /> Attest
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {verified.length > 0 ? (
        <>
          <h2 style={{ fontSize: 18 }}>Recently attested</h2>
          <div className="rows card flush">
            {verified.map((asset) => (
              <div key={asset.id} className="row">
                <div>
                  <Link className="strong small" to={`/assets/${asset.id}`}>
                    {asset.name}
                  </Link>
                  <div className="small faint">
                    #{asset.id} · {asset.assetRef} · verifier {shortAddress(asset.verifier)}
                  </div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <span className="badge ok">Verified</span>
                  <div className="small faint">{formatDate(asset.updatedAt)}</div>
                </div>
              </div>
            ))}
          </div>
        </>
      ) : null}

      {network && reviewing ? (
        <ReviewModal
          submission={reviewing}
          onClose={() => setReviewing(null)}
          onDone={() => {
            setReviewing(null)
            setRefreshKey((value) => value + 1)
          }}
          network={network}
          categories={CATEGORIES}
          assetTypes={ASSET_TYPES}
          existingRefs={assets.map((asset) => asset.assetRef)}
        />
      ) : null}

      <Modal
        open={!!target}
        title={`Attest asset #${target?.id ?? ''}`}
        subtitle="The note is stored with the attestation and shown on the passport"
        onClose={() => setTarget(null)}
        footer={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setTarget(null)}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" onClick={attest} disabled={busy}>
              {busy ? <span className="spinner" /> : <IconCheck size={14} />} Sign attestation
            </button>
          </>
        }
      >
        <Field label="Attestation note" hint={`${note.length}/160`}>
          <textarea
            rows={3}
            maxLength={160}
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder="Documents, serial number and technical record match the physical asset"
          />
        </Field>
        {target ? (
          <div className="small faint" style={{ marginTop: 10 }}>
            {target.name} · {target.assetRef} · owner {shortAddress(target.owner)}
          </div>
        ) : null}
      </Modal>
    </div>
  )
}
