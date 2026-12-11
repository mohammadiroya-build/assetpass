import { useEffect, useState } from 'react'
import { isAddress } from 'ethers'
import { useWallet } from '../lib/wallet'
import { writeContracts } from '../lib/contracts'
import { buildMetadata } from '../lib/metadata'
import { gatewayUrl, uploadJson } from '../lib/ipfs'
import { sendReview, type Draft, type Submission } from '../lib/review'
import { formatDate, shortAddress } from '../lib/format'
import { humanError, isUserRejection } from '../lib/errors'
import { useToast } from '../lib/toast'
import type { AssetType, Category } from '../lib/api'
import { Field, Modal, Notice } from './ui'
import SpecsEditor from './SpecsEditor'
import { IconCheck, IconClose, IconExternal, IconFile, IconSliders, IconStar, IconTrash } from './icons'

const pendingKey = (id: string) => `assetpass.review.${id}`

export default function ReviewModal({
  submission,
  onClose,
  onDone,
  network,
  categories,
  assetTypes,
  existingRefs,
}: {
  submission: Submission | null
  onClose: () => void
  onDone: () => void
  network: any
  categories: Category[]
  assetTypes: AssetType[]
  existingRefs: string[]
}) {
  const { signer, networkReady, address } = useWallet()
  const notify = useToast()
  const [draft, setDraft] = useState<Draft | null>(null)
  const [editing, setEditing] = useState(false)
  const [rejecting, setRejecting] = useState(false)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState('')
  const [shown, setShown] = useState(0)
  const [savedTx, setSavedTx] = useState('')

  useEffect(() => {
    if (!submission) return
    setDraft(JSON.parse(JSON.stringify(submission.draft)))
    setEditing(false)
    setRejecting(false)
    setReason('')
    setBusy('')
    setShown(0)
    setSavedTx(localStorage.getItem(pendingKey(submission.id)) ?? '')
  }, [submission])

  if (!submission || !draft) return <Modal open={false} title="" onClose={onClose}>{null}</Modal>

  const set = (patch: Partial<Draft>) => setDraft((current) => (current ? { ...current, ...patch } : current))
  const category = categories.find((item) => item.id === draft.categoryId)
  const types = assetTypes.filter((item) => item.active && item.categoryId === draft.categoryId)
  const assetType = types.find((item) => item.id === draft.assetTypeId)
  const images = [...draft.images].sort((a, b) => (a.role === 'main' ? -1 : b.role === 'main' ? 1 : a.order - b.order))
  const current = images[Math.min(shown, images.length - 1)]
  const place = [draft.city, draft.country].filter(Boolean).join(', ')
  const taken = !savedTx && existingRefs.some((ref) => ref.toLowerCase() === draft.reference.trim().toLowerCase())

  const problems: string[] = []
  if (!draft.name.trim()) problems.push('The asset needs a name')
  if (!draft.reference.trim()) problems.push('The asset needs a reference')
  if (!category) problems.push('Pick a category')
  if (!assetType) problems.push('Pick a type that belongs to the category')
  if (draft.images.length === 0) problems.push('Keep at least one photo')
  if (draft.owner && !isAddress(draft.owner)) problems.push('The owner address is not valid')
  if (draft.year && !/^\d{4}$/.test(draft.year)) problems.push('The year must have four digits')
  if (taken) problems.push('This reference is already registered, change it or reject the submission')

  const ready = (): boolean => {
    if (!signer) {
      notify({ title: 'Connect a wallet', body: 'Reviews are signed by a verifier or administrator', tone: 'error' })
      return false
    }
    if (!networkReady) {
      notify({ title: 'Wrong network', body: 'Switch the wallet to the registry network first', tone: 'error' })
      return false
    }
    return true
  }

  const finish = async (txHash: string) => {
    setBusy('Sign the review in the wallet')
    await sendReview(signer!, submission.id, 'approve', txHash)
    localStorage.removeItem(pendingKey(submission.id))
    notify({ title: 'Approved', body: `${draft.name} is registered and verified`, tone: 'success' })
    onDone()
  }

  const approve = async () => {
    if (busy || !ready()) return
    if (selfReview) {
      notify({ title: 'Second verifier required', body: 'A wallet cannot approve the submission it sent', tone: 'error' })
      return
    }
    try {
      if (savedTx) {
        await finish(savedTx)
        return
      }
      if (problems.length) {
        setEditing(true)
        notify({ title: 'Needs a fix', body: problems[0], tone: 'error' })
        return
      }
      setBusy('Publishing metadata')
      const metadata = buildMetadata({
        name: draft.name,
        description: draft.description,
        reference: draft.reference,
        externalUrl: draft.externalUrl,
        category: { key: draft.categoryId, label: category?.name ?? draft.categoryId },
        assetType: { key: draft.assetTypeId, label: assetType?.name ?? draft.assetTypeId },
        images: images.map((image, index) => ({ ...image, order: index })),
        specs: draft.specs,
        documents: draft.documents,
        manufacturer: draft.manufacturer,
        model: draft.model,
        serialNumber: draft.serialNumber,
        year: draft.year,
        condition: draft.condition,
        location: { country: draft.country, city: draft.city },
        inspection: draft.inspection,
        network: network?.name,
        owner: draft.owner || submission.submitter,
      })
      const record = await uploadJson(metadata, `${draft.reference.trim() || 'asset'}.json`)
      setBusy('Confirm the registration in the wallet')
      const contracts = writeContracts(network, signer!)
      if (!contracts.registry) throw new Error('The registry contract is not configured for this network')
      const tx = await contracts.registry.registerAsset(
        draft.reference.trim(),
        draft.name.trim(),
        draft.categoryId,
        draft.assetTypeId,
        record.cid,
        draft.owner || submission.submitter,
      )
      setBusy('Waiting for confirmation')
      await tx.wait()
      localStorage.setItem(pendingKey(submission.id), tx.hash)
      setSavedTx(tx.hash)
      await finish(tx.hash)
    } catch (error: any) {
      if (localStorage.getItem(pendingKey(submission.id))) {
        notify({
          title: 'Registered, review still open',
          body: isUserRejection(error) ? 'The asset is on chain. Sign the review to close it' : humanError(error),
          tone: 'error',
        })
      } else {
        notify({ title: 'Approval failed', body: humanError(error), tone: 'error' })
      }
    } finally {
      setBusy('')
    }
  }

  const reject = async () => {
    if (busy || !ready()) return
    if (selfReview) {
      notify({ title: 'Second verifier required', body: 'A wallet cannot reject the submission it sent', tone: 'error' })
      return
    }
    if (reason.trim().length < 4) {
      notify({ title: 'Add a reason', body: 'Tell the owner what to fix so they can send it again', tone: 'error' })
      return
    }
    try {
      setBusy('Sign the review in the wallet')
      await sendReview(signer!, submission.id, 'reject', reason.trim())
      notify({ title: 'Rejected', body: 'The owner will see your note on the Assets page', tone: 'success' })
      onDone()
    } catch (error: any) {
      notify({ title: 'Could not reject', body: humanError(error), tone: 'error' })
    } finally {
      setBusy('')
    }
  }

  const removeImage = (cid: string) => {
    const next = draft.images.filter((image) => image.cid !== cid)
    if (next.length && !next.some((image) => image.role === 'main')) next[0] = { ...next[0], role: 'main' }
    set({ images: next })
    setShown(0)
  }

  const makeCover = (cid: string) => {
    set({ images: draft.images.map((image) => ({ ...image, role: image.cid === cid ? 'main' : 'gallery' })) })
    setShown(0)
  }

  const selfReview = !!address && address.toLowerCase() === submission.submitter.toLowerCase()

  const facts: Array<[string, string]> = [
    ['Reference', draft.reference],
    ['Category', category?.name ?? draft.categoryId],
    ['Type', assetType?.name ?? draft.assetTypeId],
    ['Manufacturer', draft.manufacturer],
    ['Model', draft.model],
    ['Serial', draft.serialNumber],
    ['Year', draft.year],
    ['Condition', draft.condition],
    ['Location', place],
    ['Inspection date', draft.inspection?.date ?? ''],
    ['Inspection body', draft.inspection?.body ?? ''],
    ['Inspection result', draft.inspection?.result ?? ''],
    ['Inspection note', draft.inspection?.note ?? ''],
    ['Owner', draft.owner || submission.submitter],
  ]

  return (
    <Modal
      open
      title="Review submission"
      subtitle={`Sent by ${shortAddress(submission.submitter)} on ${formatDate(Math.floor(submission.created / 1000))}`}
      onClose={() => !busy && onClose()}
      width={920}
      footer={
        <>
          <div className="grow small muted" style={{ minWidth: 0 }}>
            {busy ? (
              <span className="progress-note">
                <span className="spinner" /> {busy}
              </span>
            ) : selfReview ? (
              'This submission came from the connected wallet. A second verifier has to decide on it'
            ) : !address ? (
              'Connect a verifier wallet to review'
            ) : null}
          </div>
          {rejecting ? (
            <>
              <button type="button" className="btn btn-ghost" onClick={() => setRejecting(false)} disabled={!!busy}>
                Back
              </button>
              <button type="button" className="btn btn-danger" onClick={reject} disabled={!!busy}>
                <IconClose size={14} /> Send rejection
              </button>
            </>
          ) : (
            <>
              {!savedTx ? (
                <button type="button" className="btn" onClick={() => setRejecting(true)} disabled={!!busy || selfReview}>
                  <IconClose size={14} /> Reject
                </button>
              ) : null}
              {!savedTx ? (
                <button type="button" className="btn" onClick={() => setEditing((value) => !value)} disabled={!!busy}>
                  <IconSliders size={14} /> {editing ? 'Done editing' : 'Edit'}
                </button>
              ) : null}
              <button type="button" className="btn btn-primary" onClick={approve} disabled={!!busy || selfReview}>
                {busy ? <span className="spinner" /> : <IconCheck size={14} />} {savedTx ? 'Finish approval' : 'Approve'}
              </button>
            </>
          )}
        </>
      }
    >
      <div className="review-layout">
        <div className="review-media">
          <div className="review-photo">
            {current ? <img src={gatewayUrl(current.cid)} alt={draft.name} /> : <span>No photo</span>}
          </div>
          {images.length > 1 || editing ? (
            <div className="review-strip">
              {images.map((image, index) => (
                <div key={image.cid} className={`review-thumb ${index === shown ? 'on' : ''}`}>
                  <button type="button" onClick={() => setShown(index)} aria-label={`Photo ${index + 1}`}>
                    <img src={gatewayUrl(image.cid)} alt="" />
                  </button>
                  {editing ? (
                    <div className="review-thumb-tools">
                      <button type="button" title="Use as cover" onClick={() => makeCover(image.cid)} disabled={image.role === 'main'}>
                        <IconStar size={12} />
                      </button>
                      <button type="button" title="Remove photo" onClick={() => removeImage(image.cid)}>
                        <IconTrash size={12} />
                      </button>
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          ) : null}

          <div className="review-docs">
            <div className="small faint">Documents</div>
            {draft.documents.length === 0 ? <div className="small muted">No documents attached</div> : null}
            {draft.documents.map((doc) => (
              <div key={doc.cid} className="review-doc">
                <IconFile size={14} />
                <a className="link" href={gatewayUrl(doc.cid)} target="_blank" rel="noreferrer">
                  {doc.name}
                </a>
                <IconExternal size={12} />
                {editing ? (
                  <button
                    type="button"
                    className="icon-btn"
                    title="Remove document"
                    onClick={() => set({ documents: draft.documents.filter((item) => item.cid !== doc.cid) })}
                  >
                    <IconTrash size={12} />
                  </button>
                ) : null}
              </div>
            ))}
          </div>
        </div>

        <div className="review-info">
          {savedTx ? <Notice tone="ok">The asset is already on chain. Sign the review to close it</Notice> : null}
          {!editing && problems.length ? (
            <Notice tone="warn">
              <div className="stack-sm">
                {problems.map((problem) => (
                  <span key={problem}>· {problem}</span>
                ))}
              </div>
            </Notice>
          ) : null}

          {rejecting ? (
            <Field label="What should the owner fix?" hint={`${reason.length}/500`}>
              <textarea
                rows={4}
                maxLength={500}
                value={reason}
                autoFocus
                onChange={(event) => setReason(event.target.value)}
                placeholder="The title deed is missing and the photos don't show the building"
              />
            </Field>
          ) : null}

          {!editing ? (
            <>
              <div>
                <h3 className="review-title">{draft.name}</h3>
                {draft.description ? <p className="small muted review-desc">{draft.description}</p> : null}
              </div>
              <dl className="kv">
                {facts
                  .filter(([, value]) => value)
                  .map(([label, value]) => (
                    <div key={label} style={{ display: 'contents' }}>
                      <dt>{label}</dt>
                      <dd className={label === 'Owner' || label === 'Reference' ? 'mono' : undefined} style={{ overflowWrap: 'anywhere' }}>
                        {value}
                      </dd>
                    </div>
                  ))}
              </dl>
              {draft.specs.length ? (
                <div className="spec-list">
                  {draft.specs.map((spec) => (
                    <div key={spec.id} className="spec-item">
                      <span className="k">{spec.label}</span>
                      <span className="v">
                        {spec.value}
                        {spec.unit ? ` ${spec.unit}` : ''}
                      </span>
                    </div>
                  ))}
                </div>
              ) : null}
              {draft.externalUrl ? (
                <a className="link small" href={draft.externalUrl} target="_blank" rel="noreferrer">
                  {draft.externalUrl}
                </a>
              ) : null}
            </>
          ) : (
            <div className="stack">
              <div className="form-grid">
                <Field label="Reference" required>
                  <input value={draft.reference} maxLength={64} onChange={(event) => set({ reference: event.target.value })} />
                </Field>
                <Field label="Name" required>
                  <input value={draft.name} maxLength={120} onChange={(event) => set({ name: event.target.value })} />
                </Field>
                <Field label="Category" required>
                  <select
                    value={draft.categoryId}
                    onChange={(event) => {
                      const next = event.target.value
                      const first = assetTypes.find((item) => item.active && item.categoryId === next)
                      set({ categoryId: next, assetTypeId: first?.id ?? '' })
                    }}
                  >
                    <option value="">Select a category</option>
                    {categories
                      .filter((item) => item.active)
                      .map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.name}
                        </option>
                      ))}
                  </select>
                </Field>
                <Field label="Type" required>
                  <select value={draft.assetTypeId} onChange={(event) => set({ assetTypeId: event.target.value })}>
                    <option value="">Select a type</option>
                    {types.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Manufacturer">
                  <input value={draft.manufacturer} onChange={(event) => set({ manufacturer: event.target.value })} />
                </Field>
                <Field label="Model">
                  <input value={draft.model} onChange={(event) => set({ model: event.target.value })} />
                </Field>
                <Field label="Serial number / VIN">
                  <input value={draft.serialNumber} onChange={(event) => set({ serialNumber: event.target.value })} />
                </Field>
                <Field label="Year">
                  <input
                    value={draft.year}
                    maxLength={4}
                    inputMode="numeric"
                    onChange={(event) => set({ year: event.target.value.replace(/\D/g, '') })}
                  />
                </Field>
                <Field label="Condition">
                  <select value={draft.condition} onChange={(event) => set({ condition: event.target.value })}>
                    <option value="">Not specified</option>
                    <option value="new">New</option>
                    <option value="excellent">Excellent</option>
                    <option value="good">Good</option>
                    <option value="fair">Fair</option>
                    <option value="needs repair">Needs repair</option>
                  </select>
                </Field>
                <Field label="External URL">
                  <input value={draft.externalUrl} onChange={(event) => set({ externalUrl: event.target.value })} />
                </Field>
                <Field label="Country">
                  <input value={draft.country} onChange={(event) => set({ country: event.target.value })} />
                </Field>
                <Field label="City">
                  <input value={draft.city} onChange={(event) => set({ city: event.target.value })} />
                </Field>
                <Field label="Owner" className="span-2">
                  <input value={draft.owner} onChange={(event) => set({ owner: event.target.value.trim() })} />
                </Field>
                <Field label="Description" className="span-2" hint={`${draft.description.length}/4000`}>
                  <textarea rows={4} maxLength={4000} value={draft.description} onChange={(event) => set({ description: event.target.value })} />
                </Field>
              </div>
              <SpecsEditor specs={draft.specs} onChange={(specs) => set({ specs })} categoryKey={draft.categoryId} disabled={!!busy} />
              {problems.length ? (
                <Notice tone="warn">
                  <div className="stack-sm">
                    {problems.map((problem) => (
                      <span key={problem}>· {problem}</span>
                    ))}
                  </div>
                </Notice>
              ) : null}
            </div>
          )}
        </div>
      </div>
    </Modal>
  )
}
