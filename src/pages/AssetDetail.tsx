import HowItWorks from '../components/HowItWorks'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { formatEther, parseEther } from 'ethers'
import { useWallet } from '../lib/wallet'
import { readContracts, sameAddress, writeContracts, zeroAddress } from '../lib/contracts'
import {
  fetchActiveListingFor,
  fetchAsset,
  fetchAssetHistory,
  fetchAssetTypes,
  fetchCategories,
  fetchVerifiers,
  type Asset,
  type AssetEvent,
  type AssetType,
  type Category,
  type Listing,
  type VerifierRecord,
} from '../lib/api'
import { fetchMetadata, gatewayUrl, ipfsUri, invalidateMetadata } from '../lib/ipfs'
import { uploadJson } from '../lib/ipfs'
import { explorerAddress, explorerToken, explorerTx } from '../lib/deployment'
import { formatAmount, formatDate, fromNow, formatNumber, shortAddress } from '../lib/format'
import { humanError } from '../lib/errors'
import { useToast } from '../lib/toast'
import { ASSET_STATUS, CopyValue, Field, Loading, Modal, Notice, StatusBadge } from '../components/ui'
import AssetImage from '../components/AssetImage'
import { IconExternal, IconFile, IconLock, IconRefresh, IconShield, IconTag, IconArrowLeft } from '../components/icons'

export default function AssetDetail() {
  const { assetId } = useParams()
  const id = Number(assetId)
  const { network, address, signer, networkReady, roles } = useWallet()
  const notify = useToast()
  const [asset, setAsset] = useState<Asset | null>(null)
  const [metadata, setMetadata] = useState<any>(null)
  const [metaLoading, setMetaLoading] = useState(false)
  const [categories, setCategories] = useState<Category[]>([])
  const [assetTypes, setAssetTypes] = useState<AssetType[]>([])
  const [verifiers, setVerifiers] = useState<VerifierRecord[]>([])
  const [listing, setListing] = useState<Listing | null>(null)
  const [history, setHistory] = useState<AssetEvent[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [activeImage, setActiveImage] = useState(0)
  const [busy, setBusy] = useState('')
  const [refreshKey, setRefreshKey] = useState(0)
  const [ownerModal, setOwnerModal] = useState(false)
  const [newOwner, setNewOwner] = useState('')
  const [metaModal, setMetaModal] = useState(false)
  const [metaDraft, setMetaDraft] = useState('')
  const [listModal, setListModal] = useState(false)
  const [price, setPrice] = useState('')
  const [reasonModal, setReasonModal] = useState<null | { action: 'lock' | 'unlock' | 'revoke' | 'archive'; title: string }>(null)
  const [reason, setReason] = useState('')

  const load = useCallback(async () => {
    if (!network || !Number.isFinite(id)) return
    setLoading(true)
    setError('')
    try {
      const record = await fetchAsset(network, id)
      setAsset(record)
      if (record) {
        const [nextCategories, nextTypes, nextVerifiers, nextListing, nextHistory] = await Promise.all([
          fetchCategories(network).catch(() => []),
          fetchAssetTypes(network).catch(() => []),
          fetchVerifiers(network).catch(() => []),
          fetchActiveListingFor(network, id).catch(() => null),
          fetchAssetHistory(network, id).catch(() => []),
        ])
        setCategories(nextCategories)
        setAssetTypes(nextTypes)
        setVerifiers(nextVerifiers)
        setListing(nextListing)
        setHistory(nextHistory)
        setMetaLoading(true)
        const record2 = await fetchMetadata(record.metadataCID)
        setMetadata(record2)
        setMetaLoading(false)
      }
    } catch (issue: any) {
      setError(issue?.message ?? 'The asset could not be loaded')
    } finally {
      setLoading(false)
    }
  }, [network, id])

  useEffect(() => {
    void load()
  }, [load, refreshKey])

  const isOwner = sameAddress(asset?.owner, address)
  const isVerifier = roles.verifier
  const isAdmin = roles.admin

  const category = categories.find((item) => item.id === asset?.categoryId)
  const assetType = assetTypes.find((item) => item.id === asset?.assetTypeId)
  const images = useMemo(() => {
    if (!metadata) return []
    const list = Array.isArray(metadata.images) && metadata.images.length > 0
      ? [...metadata.images]
      : metadata.image
        ? [{ cid: String(metadata.image).replace(/^ipfs:\/\//, ''), role: 'main', order: 0 }]
        : []
    return list.sort((a: any, b: any) => a.order - b.order)
  }, [metadata])

  const run = async (label: string, task: (contracts: any) => Promise<any>, success: string) => {
    if (!network || !signer) {
      notify({ title: 'Connect a wallet', body: 'This action is signed on chain', tone: 'error' })
      return false
    }
    if (!networkReady) {
      notify({ title: 'Wrong network', body: 'Switch the wallet to the registry network first', tone: 'error' })
      return false
    }
    setBusy(label)
    try {
      const contracts = writeContracts(network, signer)
      const tx = await task(contracts)
      await tx.wait()
      notify({ title: success, tone: 'success' })
      setRefreshKey((value) => value + 1)
      return true
    } catch (issue: any) {
      notify({ title: 'Transaction failed', body: humanError(issue), tone: 'error' })
      return false
    } finally {
      setBusy('')
    }
  }

  const submitOwner = async () => {
    if (!/^0x[a-fA-F0-9]{40}$/.test(newOwner.trim())) {
      notify({ title: 'Invalid address', body: 'Enter a complete 0x address', tone: 'error' })
      return
    }
    if (!network) return
    const allowed = await readContracts(network).passport.isTransferable(id).catch(() => false)
    if (!allowed) {
      notify({
        title: 'Passport is frozen',
        body: 'The registry only allows transfers while the asset is active',
        tone: 'error',
      })
      return
    }
    const ok = await run(
      'owner',
      (contracts) => contracts.passport.safeTransferFrom(address, newOwner.trim(), id),
      'Passport transferred',
    )
    if (ok) {
      setOwnerModal(false)
      setNewOwner('')
    }
  }

  const submitMetadata = async () => {
    if (!network || !signer) return
    let parsed: any
    try {
      parsed = JSON.parse(metaDraft)
    } catch {
      notify({ title: 'Invalid JSON', body: 'The metadata record must be valid JSON', tone: 'error' })
      return
    }
    setBusy('metadata')
    try {
      const record = await uploadJson(parsed, `asset-${id}.json`)
      const contracts = writeContracts(network, signer)
      const tx = await contracts.registry.updateAssetMetadata(id, record.cid)
      await tx.wait()
      invalidateMetadata(asset?.metadataCID ?? '')
      notify({ title: 'Metadata updated', body: ipfsUri(record.cid), tone: 'success' })
      setMetaModal(false)
      setRefreshKey((value) => value + 1)
    } catch (issue: any) {
      notify({ title: 'Update failed', body: humanError(issue), tone: 'error' })
    } finally {
      setBusy('')
    }
  }

  const submitListing = async () => {
    if (!price.trim() || Number(price) <= 0) {
      notify({ title: 'Enter a price', body: 'The listing price must be greater than zero', tone: 'error' })
      return
    }
    try {
      parseEther(price.trim())
    } catch {
      notify({ title: 'Invalid price', tone: 'error' })
      return
    }
    if (!network || !signer || !asset) return
    setBusy('listing')
    try {
      const contracts = writeContracts(network, signer)
      const amount = parseEther(price.trim())
      // The page can hold an older view, so the live listing is read before
      // choosing between a fresh listing and a price change.
      const current = listing ?? (await fetchActiveListingFor(network, id).catch(() => null))
      if (current) {
        const updated = await contracts.marketplace.updateListingPrice(current.id, amount)
        await updated.wait()
        notify({ title: 'Listing price updated', tone: 'success' })
        setListModal(false)
        setPrice('')
        setRefreshKey((value) => value + 1)
        return
      }
      if (!sameAddress(asset.owner, address)) {
        notify({ title: 'Not the owner', body: 'Only the wallet holding this passport can list it', tone: 'error' })
        return
      }
      if (contracts.passport && contracts.marketplace) {
        const approved = await contracts.passport.isApprovedForAll(address, await contracts.marketplace.getAddress())
        if (!approved) {
          const approveTx = await contracts.passport.setApprovalForAll(await contracts.marketplace.getAddress(), true)
          await approveTx.wait()
        }
      }
      const tx = await contracts.marketplace.createListing(id, amount)
      await tx.wait()
      notify({ title: 'Passport listed', tone: 'success' })
      setListModal(false)
      setPrice('')
      setRefreshKey((value) => value + 1)
    } catch (issue: any) {
      notify({ title: 'Listing failed', body: humanError(issue), tone: 'error' })
    } finally {
      setBusy('')
    }
  }

  const submitReason = async () => {
    if (!reasonModal) return
    const action = reasonModal.action
    await run(action, (contracts) =>
      action === 'lock'
        ? contracts.registry.lockAsset(id, reason.trim())
        : action === 'unlock'
          ? contracts.registry.unlockAsset(id, reason.trim())
          : action === 'revoke'
            ? contracts.registry.revokeAsset(id, reason.trim())
            : contracts.registry.archiveAsset(id, reason.trim()),
      action === 'lock'
        ? 'Asset locked'
        : action === 'unlock'
          ? 'Asset unlocked'
          : action === 'revoke'
            ? 'Asset revoked'
            : 'Asset archived',
    )
    setReasonModal(null)
    setReason('')
  }

  if (loading && !asset) return <Loading label="Loading passport" />
  if (!asset) {
    return (
      <div className="stack" style={{ gap: 16 }}>
        <Link className="btn btn-sm btn-ghost" to="/assets" style={{ alignSelf: 'flex-start' }}>
          <IconArrowLeft size={14} /> Back to assets
        </Link>
        <div className="card empty-detail">
          <span className="eyebrow">Passport unavailable</span>
          <h1>Asset #{assetId} is not on this registry</h1>
          <p className="muted">
            {error || 'No passport exists for this identifier on the selected network. It may have been registered on another chain, or the identifier is wrong'}
          </p>
          <div className="flex wrap" style={{ gap: 10 }}>
            <Link className="btn btn-primary" to="/assets">
              Open the registry
            </Link>
            <Link className="btn" to="/inspect">
              Inspect a document
            </Link>
          </div>
        </div>
      </div>
    )
  }

  const cover = images[activeImage]
  const documents: any[] = metadata?.documents ?? metadata?.properties?.documents ?? []
  const specs: Array<{ label: string; value: string; unit?: string }> = metadata?.properties?.technical_specs ?? []
  const identity = metadata?.properties?.identity ?? {}
  const location = metadata?.properties?.location ?? {}
  const inspection = metadata?.properties?.inspection ?? {}
  const attributes: Array<{ trait_type: string; value: any }> = metadata?.attributes ?? []

  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="flex between wrap" style={{ gap: 10 }}>
        <Link className="btn btn-sm btn-ghost" to="/assets">
          Back to assets
        </Link>
        <div className="flex wrap" style={{ gap: 8 }}>
          <button type="button" className="btn btn-sm" onClick={() => setRefreshKey((value) => value + 1)} disabled={!!busy}>
            <IconRefresh size={14} /> Refresh
          </button>
          {network && asset ? (
            <a
              className="btn btn-sm"
              href={explorerAddress(network, network.contracts.AssetRegistry?.address ?? '')}
              target="_blank"
              rel="noreferrer"
            >
              <IconExternal size={14} /> Registry
            </a>
          ) : null}
        </div>
      </div>

      <section className="page-head" style={{ marginBottom: 0 }}>
        <div style={{ minWidth: 0 }}>
          <div className="flex wrap" style={{ gap: 8 }}>
            <span className="eyebrow">Passport #{asset.id}</span>
            <StatusBadge status={asset.status} verified={asset.verified} />
          </div>
          <h1 style={{ overflowWrap: 'anywhere' }}>{asset.name}</h1>
          <p className="mono small">{asset.assetRef}</p>
        </div>
        <div className="flex wrap" style={{ gap: 8 }}>
          {isOwner ? (
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setListModal(true)} disabled={!!busy}>
              <IconTag size={14} /> {listing ? 'Update listing' : 'List for sale'}
            </button>
          ) : null}
          {isOwner ? (
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => {
                setMetaDraft(JSON.stringify(metadata?.raw ?? {}, null, 2))
                setMetaModal(true)
              }}
              disabled={!!busy}
            >
              <IconFile size={14} /> Update record
            </button>
          ) : null}
          {isVerifier && !asset.verified && asset.status === 1 ? (
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => run('verify', (contracts) => contracts.registry.verifyAsset(id, 'Attested through the verifier console'), 'Asset attested')}
              disabled={!!busy}
            >
              <IconShield size={14} /> Attest
            </button>
          ) : null}
        </div>
      </section>

      <HowItWorks
        items={[
          'Each passport follows one asset through its whole life',
          'Verifiers sign off the record before it becomes active',
          'Owners can list, transfer or insure an active asset',
        ]}
      />

      {busy ? (
        <div className="progress-note">
          <span className="spinner" /> Confirming {busy} transaction
        </div>
      ) : null}

      <div className="asset-detail">
        <div className="stack">
          <div>
            <div className="hero">
              {cover ? (
                <img src={gatewayUrl(cover.cid)} alt={asset.name} />
              ) : (
                <AssetImage cid={asset.metadataCID} name={asset.name} />
              )}
            </div>
            {images.length > 1 ? (
              <div className="gallery-strip">
                {images.map((image: any, index: number) => (
                  <button key={image.cid + index} type="button" aria-current={index === activeImage} onClick={() => setActiveImage(index)}>
                    <img src={gatewayUrl(image.cid)} alt={`${asset.name} ${index + 1}`} />
                  </button>
                ))}
              </div>
            ) : null}
          </div>

          <section className="card">
            <div className="panel-title">
              <h2>Description</h2>
              {metadata?.schema ? <span className="hint mono">{metadata.schema}</span> : null}
            </div>
            {metaLoading ? (
              <p className="small muted">Loading the pinned record...</p>
            ) : asset.metadataCID && !metadata ? (
              <Notice tone="warn">
                The metadata record could not be read from the gateway. The on-chain CID stays authoritative:
                <span className="mono small"> {asset.metadataCID}</span>
              </Notice>
            ) : (
              <p className="small" style={{ whiteSpace: 'pre-wrap', lineHeight: 1.6, color: 'var(--muted)' }}>
                {metadata?.description || 'No description was written into the record'}
              </p>
            )}
          </section>

          <section className="card">
            <div className="panel-title">
              <h2>Technical record</h2>
              <span className="hint">{specs.length + Object.values(identity).filter(Boolean).length} fields</span>
            </div>
            <div className="spec-list">
              {identity.manufacturer ? <SpecRow label="Manufacturer" value={identity.manufacturer} /> : null}
              {identity.model ? <SpecRow label="Model" value={identity.model} /> : null}
              {identity.serial_number ? <SpecRow label="Serial number" value={identity.serial_number} mono /> : null}
              {identity.year ? <SpecRow label="Year" value={identity.year} /> : null}
              {identity.condition ? <SpecRow label="Condition" value={identity.condition} /> : null}
              {[location.city, location.country].filter(Boolean).length > 0 ? (
                <SpecRow label="Location" value={[location.city, location.country].filter(Boolean).join(', ')} />
              ) : null}
              {specs.map((spec, index) => (
                <SpecRow key={`${spec.label}-${index}`} label={spec.label} value={`${spec.value}${spec.unit ? ` ${spec.unit}` : ''}`} />
              ))}
              {specs.length === 0 && !identity.manufacturer ? (
                <p className="small muted">No technical specifications were recorded for this asset</p>
              ) : null}
            </div>
          </section>

          {inspection?.date || inspection?.body || inspection?.result || inspection?.note ? (
            <section className="card">
              <div className="panel-title">
                <h2>Inspection record</h2>
                {inspection.result ? <span className="badge">{inspection.result}</span> : null}
              </div>
              <div className="spec-list">
                {inspection.date ? <SpecRow label="Inspection date" value={inspection.date} /> : null}
                {inspection.body ? <SpecRow label="Inspection body" value={inspection.body} /> : null}
                {inspection.result ? <SpecRow label="Result" value={inspection.result} /> : null}
                {inspection.note ? <SpecRow label="Note" value={inspection.note} /> : null}
              </div>
            </section>
          ) : null}

          {attributes.length > 0 ? (
            <section className="card">
              <div className="panel-title">
                <h2>Traits</h2>
                <span className="hint">ERC-721 attributes</span>
              </div>
              <div className="chips">
                {attributes.map((attribute, index) => (
                  <span key={`${attribute.trait_type}-${index}`} className="chip">
                    <span className="faint">{attribute.trait_type}</span>
                    {String(attribute.value)}
                  </span>
                ))}
              </div>
            </section>
          ) : null}

          {documents.length > 0 ? (
            <section className="card">
              <div className="panel-title">
                <h2>Documents</h2>
                <span className="hint">{documents.length} files</span>
              </div>
              <div className="docs-list">
                {documents.map((doc: any, index: number) => (
                  <a key={`${doc.cid}-${index}`} href={gatewayUrl(doc.cid)} target="_blank" rel="noreferrer">
                    <IconFile size={15} />
                    <span className="grow">{doc.name ?? `Document ${index + 1}`}</span>
                    <span className="small faint mono">{String(doc.cid).slice(0, 10)}...</span>
                  </a>
                ))}
              </div>
            </section>
          ) : null}

          <section className="card">
            <div className="panel-title">
              <h2>History</h2>
              <span className="hint">{history.length} events</span>
            </div>
            {history.length === 0 ? (
              <p className="small muted">No event has been indexed for this passport yet</p>
            ) : (
              <div className="timeline">
                {history.map((event, index) => (
                  <div key={`${event.type}-${event.at}-${index}`} className="timeline-item">
                    <span className="node" />
                    <div>
                      <div className="flex between" style={{ gap: 8 }}>
                        <p className="strong small">{event.type}</p>
                        {network && event.txHash ? (
                          <a className="small link" href={explorerTx(network, event.txHash)} target="_blank" rel="noreferrer">
                            tx
                          </a>
                        ) : null}
                      </div>
                      <p className="small muted">{event.detail}</p>
                      <div className="when">
                        {formatDate(event.at)} · {fromNow(event.at)}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        <div className="stack">
          <section className="card">
            <div className="panel-title">
              <h2>On-chain record</h2>
              <span className={`badge ${asset.status === 1 ? 'ok' : asset.status === 3 ? 'bad' : 'neutral'}`}>{ASSET_STATUS[asset.status] ?? asset.status}</span>
            </div>
            <dl className="kv">
              <dt>Owner</dt>
              <dd>
                <CopyValue value={asset.owner} display={shortAddress(asset.owner, 6)} />
              </dd>
              <dt>Verifier</dt>
              <dd>
                {zeroAddress(asset.verifier) ? (
                  <span className="muted">Not attested yet</span>
                ) : (
                  <CopyValue value={asset.verifier} display={shortAddress(asset.verifier, 6)} />
                )}
              </dd>
              <dt>Category</dt>
              <dd>{category?.name ?? asset.categoryId}</dd>
              <dt>Asset type</dt>
              <dd>{assetType?.name ?? asset.assetTypeId}</dd>
              <dt>Metadata</dt>
              <dd>
                <CopyValue value={ipfsUri(asset.metadataCID)} display={`${asset.metadataCID.slice(0, 18)}...`} />
              </dd>
              <dt>Registered</dt>
              <dd>{formatDate(asset.registeredAt)}</dd>
              <dt>Updated</dt>
              <dd>{formatDate(asset.updatedAt)}</dd>
              <dt>Passport</dt>
              <dd>
                {network && network.contracts.AssetPassport?.address ? (
                  <a
                    className="link small"
                    href={explorerToken(network, network.contracts.AssetPassport.address, String(asset.id))}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Token #{asset.id}
                  </a>
                ) : (
                  'Not available'
                )}
              </dd>
            </dl>
            {metadata?.external_url ? (
              <div style={{ marginTop: 12 }}>
                <a className="btn btn-sm btn-block" href={metadata.external_url} target="_blank" rel="noreferrer">
                  <IconExternal size={14} /> External reference
                </a>
              </div>
            ) : null}
          </section>

          <section className="card">
            <div className="panel-title">
              <h2>Secondary market</h2>
              {listing ? <span className="badge ok">Listed</span> : <span className="badge neutral">Not listed</span>}
            </div>
            {listing ? (
              <div className="stack-sm">
                <div className="flex between">
                  <span className="small muted">Price</span>
                  <span className="strong">{formatAmount(formatEther(listing.price))} {network?.nativeCurrency.symbol}</span>
                </div>
                <div className="flex between">
                  <span className="small muted">Seller</span>
                  <span className="mono small">{shortAddress(listing.seller, 6)}</span>
                </div>
                <div className="flex between">
                  <span className="small muted">Listed</span>
                  <span className="small">{formatDate(listing.createdAt)}</span>
                </div>
                {isOwner ? (
                  <button
                    type="button"
                    className="btn btn-sm btn-danger btn-block"
                    disabled={!!busy}
                    onClick={() => run('cancel', (contracts) => contracts.marketplace.cancelListing(listing.id), 'Listing cancelled')}
                  >
                    Cancel listing
                  </button>
                ) : (
                  <Link className="btn btn-sm btn-primary btn-block" to="/marketplace">
                    View on the marketplace
                  </Link>
                )}
              </div>
            ) : (
              <p className="small muted">
                {isOwner ? 'List the passport to open it up for resale. The buyer receives the token and the record together' : 'The holder has not offered this passport on the secondary market'}
              </p>
            )}
          </section>

          {isOwner || isAdmin ? (
            <section className="card">
              <div className="panel-title">
                <h2>Controls</h2>
                <span className="hint">{isAdmin ? 'Admin' : 'Owner'}</span>
              </div>
              <div className="stack-sm">
                {isOwner ? (
                  <button type="button" className="btn btn-sm btn-block" onClick={() => setOwnerModal(true)} disabled={!!busy}>
                    Transfer passport
                  </button>
                ) : null}
                {isVerifier && !asset.verified && asset.status === 1 ? (
                  <button
                    type="button"
                    className="btn btn-sm btn-block"
                    disabled={!!busy}
                    onClick={() => run('verify', (contracts) => contracts.registry.verifyAsset(id, 'Attested from the passport'), 'Attestation recorded')}
                  >
                    Attest this passport
                  </button>
                ) : null}
                {isAdmin && asset.status === 1 ? (
                  <button
                    type="button"
                    className="btn btn-sm btn-block"
                    onClick={() => setReasonModal({ action: 'lock', title: 'Lock the asset' })}
                    disabled={!!busy}
                  >
                    <IconLock size={14} /> Lock asset
                  </button>
                ) : null}
                {isAdmin && asset.status === 2 ? (
                  <button
                    type="button"
                    className="btn btn-sm btn-block"
                    disabled={!!busy}
                    onClick={() => setReasonModal({ action: 'unlock', title: 'Unlock the asset' })}
                  >
                    Unlock asset
                  </button>
                ) : null}
                {isAdmin && (asset.status === 1 || asset.status === 2) ? (
                  <button
                    type="button"
                    className="btn btn-sm btn-danger btn-block"
                    onClick={() => setReasonModal({ action: 'revoke', title: 'Revoke the asset' })}
                    disabled={!!busy}
                  >
                    Revoke asset
                  </button>
                ) : null}
                {isAdmin && asset.status !== 4 ? (
                  <button
                    type="button"
                    className="btn btn-sm btn-block"
                    onClick={() => setReasonModal({ action: 'archive', title: 'Archive the asset' })}
                    disabled={!!busy}
                  >
                    Archive asset
                  </button>
                ) : null}
                {!isOwner && !isAdmin && !isVerifier ? <p className="small muted">No controls available for this wallet</p> : null}
              </div>
            </section>
          ) : null}

          <section className="card">
            <div className="panel-title">
              <h2>Attestations</h2>
            </div>
            {verifiers.length === 0 ? (
              <p className="small muted">No verifier is enrolled on this network yet</p>
            ) : (
              <div className="stack-sm">
                {verifiers.slice(0, 4).map((verifier) => (
                  <div key={verifier.account} className="flex between" style={{ gap: 8 }}>
                    <div style={{ minWidth: 0 }}>
                      <div className="small">{verifier.name || shortAddress(verifier.account)}</div>
                      <div className="small faint">{verifier.region || 'Global'}</div>
                    </div>
                    <span className={`badge ${verifier.active ? 'ok' : 'neutral'}`}>{verifier.attestations} attestations</span>
                  </div>
                ))}
              </div>
            )}
            <div className="divider" />
            <Link className="btn btn-sm btn-block" to="/insurance">
              <IconShield size={14} /> Insurance cover
            </Link>
          </section>
        </div>
      </div>

      <Modal
        open={ownerModal}
        title="Transfer passport"
        subtitle="Hand the ERC-721 passport to another wallet"
        onClose={() => setOwnerModal(false)}
        footer={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setOwnerModal(false)}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" onClick={submitOwner} disabled={busy === 'owner'}>
              Transfer
            </button>
          </>
        }
      >
        <Field label="New owner address" required>
          <input value={newOwner} onChange={(event) => setNewOwner(event.target.value)} placeholder="0x..." />
        </Field>
        <Notice tone="warn">
          <span className="small">
            The passport moves immediately and cannot be recalled. The registry custodian recorded against the asset is
            updated by the marketplace, so sell through the secondary market when buyer and seller need both records
            to agree
          </span>
        </Notice>
      </Modal>

      <Modal
        open={metaModal}
        title="Update the metadata record"
        subtitle="Edit the JSON, pin it and anchor the new CID"
        onClose={() => setMetaModal(false)}
        width={820}
        footer={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setMetaModal(false)}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" onClick={submitMetadata} disabled={busy === 'metadata'}>
              {busy === 'metadata' ? <span className="spinner" /> : null} Pin and update
            </button>
          </>
        }
      >
        <div className="stack">
          <textarea
            className="mono"
            style={{ minHeight: 320, fontSize: 12 }}
            value={metaDraft}
            onChange={(event) => setMetaDraft(event.target.value)}
            spellCheck={false}
          />
          <Notice>
            The record is pinned to a new content address and the registry is updated. Earlier versions stay retrievable
          </Notice>
        </div>
      </Modal>

      <Modal
        open={listModal}
        title={listing ? 'Update the listing price' : 'List the passport'}
        subtitle="Payment and token transfer settle in the same transaction"
        onClose={() => setListModal(false)}
        footer={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setListModal(false)}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" onClick={submitListing} disabled={busy === 'listing'}>
              {busy === 'listing' ? <span className="spinner" /> : null} {listing ? 'Publish price' : 'List passport'}
            </button>
          </>
        }
      >
        <div className="stack">
          <Field label={`Price in ${network?.nativeCurrency.symbol ?? 'native token'}`} required>
            <input value={price} onChange={(event) => setPrice(event.target.value)} placeholder="0.5" inputMode="decimal" />
          </Field>
          <Notice>
            The marketplace escrows the passport and settles the payment atomically. A protocol fee is deducted from the sale
          </Notice>
        </div>
      </Modal>

      <Modal
        open={!!reasonModal}
        title={reasonModal?.title ?? ''}
        subtitle="The reason is stored on chain with the status change"
        onClose={() => setReasonModal(null)}
        footer={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setReasonModal(null)}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" onClick={submitReason} disabled={!!busy}>
              Confirm
            </button>
          </>
        }
      >
        <Field label="Reason" hint="Shown in the passport history">
          <textarea rows={3} value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Documented reason for this status change" />
        </Field>
      </Modal>
    </div>
  )
}

function SpecRow({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="spec-item">
      <span className="k">{label}</span>
      <span className={`v ${mono ? 'mono' : ''}`}>{value}</span>
    </div>
  )
}
