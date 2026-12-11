import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useWallet } from '../lib/wallet'
import { writeContracts } from '../lib/contracts'
import { buildMetadata, validateMetadataInput, type DocumentEntry, type SpecEntry } from '../lib/metadata'
import { uploadJson, uploadHealth, ipfsUri } from '../lib/ipfs'
import { uploadDocuments, uploadImages, type LocalDocument, type LocalImage } from '../lib/upload'
import { humanError } from '../lib/errors'
import { REVIEW_NOTE, submitForReview } from '../lib/review'
import { useToast } from '../lib/toast'
import type { AssetType, Category } from '../lib/api'
import type { LibraryPrefill } from '../lib/library'
import { newId } from '../lib/image'
import { Field, Modal, Notice } from './ui'
import ImageUploader from './ImageUploader'
import SpecsEditor from './SpecsEditor'
import DocumentUploader from './DocumentUploader'
import { IconCheck, IconFile, IconImage, IconSliders, IconUpload } from './icons'

type Step = 'identity' | 'media' | 'technical' | 'review'

const STEPS: Array<{ id: Step; label: string; icon: (props: { size?: number }) => JSX.Element }> = [
  { id: 'identity', label: 'Identity', icon: IconFile },
  { id: 'media', label: 'Media', icon: IconImage },
  { id: 'technical', label: 'Technical record', icon: IconSliders },
  { id: 'review', label: 'Review', icon: IconCheck },
]

export default function RegisterModal({
  open,
  onClose,
  onRegistered,
  onSubmitted,
  network,
  categories,
  assetTypes,
  taxonomyLoading = false,
  prefill = null,
}: {
  open: boolean
  onClose: () => void
  onRegistered: (assetId: number) => void
  onSubmitted?: () => void
  network: any
  categories: Category[]
  assetTypes: AssetType[]
  taxonomyLoading?: boolean
  prefill?: LibraryPrefill | null
}) {
  const { address, signer, networkReady, switchNetwork, roles } = useWallet()
  const direct = roles.admin || roles.verifier
  const notify = useToast()
  const [step, setStep] = useState<Step>('identity')
  const [name, setName] = useState('')
  const [reference, setReference] = useState('')
  const [description, setDescription] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const [assetTypeId, setAssetTypeId] = useState('')
  const [owner, setOwner] = useState('')
  const [manufacturer, setManufacturer] = useState('')
  const [model, setModel] = useState('')
  const [serialNumber, setSerialNumber] = useState('')
  const [year, setYear] = useState('')
  const [condition, setCondition] = useState('')
  const [country, setCountry] = useState('')
  const [city, setCity] = useState('')
  const [externalUrl, setExternalUrl] = useState('')
  const [inspectionDate, setInspectionDate] = useState('')
  const [inspectionBody, setInspectionBody] = useState('')
  const [inspectionResult, setInspectionResult] = useState('')
  const [inspectionNote, setInspectionNote] = useState('')
  const [images, setImages] = useState<LocalImage[]>([])
  const [documents, setDocuments] = useState<LocalDocument[]>([])
  const [specs, setSpecs] = useState<SpecEntry[]>([])
  const [submitting, setSubmitting] = useState(false)
  const [status, setStatus] = useState('')
  const [showJson, setShowJson] = useState(false)
  const [service, setService] = useState<{ ok: boolean; maxUploadBytes?: number } | null>(null)

  const activeCategories = categories.filter((category) => category.active)
  const typesForCategory = assetTypes.filter((type) => type.active && type.categoryId === categoryId)
  const category = activeCategories.find((item) => item.id === categoryId)
  const assetType = typesForCategory.find((item) => item.id === assetTypeId)

  useEffect(() => {
    if (!open) return
    uploadHealth().then(setService)
  }, [open])

  const matchKey = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, '')

  useEffect(() => {
    if (!open || !prefill) return
    const asset = prefill.asset
    setName(asset.name)
    setReference(asset.reference)
    setDescription(asset.description)
    setManufacturer(asset.manufacturer)
    setModel(asset.model)
    setSerialNumber(asset.serialNumber)
    setYear(asset.year)
    setCondition(asset.condition)
    setCountry(asset.location.country)
    setCity(asset.location.city)
    setExternalUrl('')
    setInspectionDate(asset.inspection?.date ?? '')
    setInspectionBody(asset.inspection?.body ?? '')
    {
      const raw = (asset.inspection?.result ?? '').toLowerCase()
      setInspectionResult(['pass', 'pass with remarks', 'conditional', 'fail'].includes(raw) ? raw : '')
    }
    setInspectionNote(asset.inspection?.note ?? '')
    setImages(prefill.images)
    setDocuments(prefill.documents)
    setSpecs(
      asset.specsDetail.map((spec) => ({
        id: newId('spec'),
        label: spec.label,
        value: spec.value,
        unit: spec.unit ?? '',
      })),
    )
    const wanted = matchKey(asset.category.key || asset.category.label)
    const matchCategory =
      activeCategories.find((item) => matchKey(item.id) === wanted) ??
      activeCategories.find((item) => matchKey(item.name) === wanted) ??
      activeCategories.find((item) => matchKey(item.name).includes(wanted) || wanted.includes(matchKey(item.name)))
    setCategoryId(matchCategory?.id ?? '')
    const wantedType = matchKey(asset.assetType.key || asset.assetType.label)
    const matchType = assetTypes.find(
      (item) => item.categoryId === matchCategory?.id && (matchKey(item.id) === wantedType || matchKey(item.name) === wantedType),
    )
    setAssetTypeId(matchType?.id ?? '')
    setStatus('')
    setStep('identity')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, prefill?.asset.slug, activeCategories.length])

  useEffect(() => {
    if (!open || prefill) return
    images.forEach((image) => {
      if (image.previewUrl.startsWith('blob:')) URL.revokeObjectURL(image.previewUrl)
    })
    setName('')
    setReference('')
    setDescription('')
    setCategoryId('')
    setAssetTypeId('')
    setOwner('')
    setManufacturer('')
    setModel('')
    setSerialNumber('')
    setYear('')
    setCondition('')
    setCountry('')
    setCity('')
    setExternalUrl('')
    setInspectionDate('')
    setInspectionBody('')
    setInspectionResult('')
    setInspectionNote('')
    setImages([])
    setDocuments([])
    setSpecs([])
    setStatus('')
    setStep('identity')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, prefill])

  useEffect(() => {
    if (categoryId && !typesForCategory.some((type) => type.id === assetTypeId)) {
      setAssetTypeId(typesForCategory[0]?.id ?? '')
    }
  }, [categoryId, assetTypeId, typesForCategory])

  const issues = validateMetadataInput({
    name,
    reference,
    description,
    categoryKey: categoryId,
    assetTypeKey: assetTypeId,
    images: images.length,
    specs,
    documents: documents.map((doc) => ({ id: doc.id, name: doc.name, cid: doc.cid ?? '', mime: doc.file.type, size: doc.size })),
  })

  const identityIssue = issues.filter((issue) => ['name', 'reference'].includes(issue.field))
  const taxonomyIssue = issues.filter((issue) => ['category', 'assetType'].includes(issue.field))
  const mediaIssue = issues.filter((issue) => issue.field === 'images')
  const technicalIssue = issues.filter((issue) => ['specs', 'description'].includes(issue.field))

  const preview = useMemo(
    () =>
      buildMetadata({
        name: name || 'Untitled asset',
        description,
        reference,
        externalUrl,
        category: { key: categoryId, label: category?.name ?? '' },
        assetType: { key: assetTypeId, label: assetType?.name ?? '' },
        images: images.map((image, index) => ({ cid: image.cid ?? `pending-${index + 1}`, role: image.role, order: index })),
        specs,
        documents: documents.map((doc) => ({ id: doc.id, name: doc.name, cid: doc.cid ?? 'pending', mime: doc.file.type, size: doc.size })),
        manufacturer,
        model,
        serialNumber,
        year,
        condition,
        location: { country, city },
        inspection: { date: inspectionDate, body: inspectionBody, result: inspectionResult, note: inspectionNote },
        network: network?.name,
        owner: owner || address || '',
      }),
    [name, description, reference, externalUrl, categoryId, assetTypeId, category, assetType, images, specs, documents, manufacturer, model, serialNumber, year, condition, country, city, inspectionDate, inspectionBody, inspectionResult, inspectionNote, network, owner, address],
  )

  const reset = () => {
    setStep('identity')
    setName('')
    setReference('')
    setDescription('')
    setCategoryId('')
    setAssetTypeId('')
    setOwner('')
    setManufacturer('')
    setModel('')
    setSerialNumber('')
    setYear('')
    setCondition('')
    setCountry('')
    setCity('')
    setExternalUrl('')
    setImages([])
    setDocuments([])
    setSpecs([])
    setStatus('')
    setShowJson(false)
  }

  const close = () => {
    if (submitting) return
    reset()
    onClose()
  }

  const submit = async () => {
    if (submitting) return
    if (issues.length > 0) {
      setStep(issues[0].field === 'images' ? 'media' : issues[0].field === 'specs' ? 'technical' : 'identity')
      notify({ title: 'Almost there', body: issues[0].message, tone: 'error' })
      return
    }
    if (!address || !signer) {
      notify({ title: 'Connect a wallet', body: 'Registrations are signed by the asset owner', tone: 'error' })
      return
    }
    if (!networkReady) {
      notify({ title: 'Wrong network', body: 'Switch the wallet to the registry network first', tone: 'error' })
      return
    }
    setSubmitting(true)
    try {
      setStatus('Uploading images')
      const imageEntries = await uploadImages(images, setImages, setStatus)
      setStatus('Uploading documents')
      const documentEntries: DocumentEntry[] = await uploadDocuments(documents, setDocuments, setStatus)

      if (!direct) {
        setStatus('Sign the submission in the wallet')
        await submitForReview(signer, {
          reference: reference.trim(),
          name: name.trim(),
          description: description.trim(),
          externalUrl: externalUrl.trim(),
          categoryId,
          assetTypeId,
          owner: owner.trim() || address,
          manufacturer: manufacturer.trim(),
          model: model.trim(),
          serialNumber: serialNumber.trim(),
          year,
          condition,
          country: country.trim(),
          city: city.trim(),
          images: imageEntries,
          documents: documentEntries,
          specs: specs.filter((spec) => spec.label.trim() && spec.value.trim()),
          inspection: {
            date: inspectionDate.trim(),
            body: inspectionBody.trim(),
            result: inspectionResult.trim(),
            note: inspectionNote.trim(),
          },
        })
        notify({ title: 'Sent for review', body: REVIEW_NOTE, tone: 'success' })
        reset()
        onClose()
        onSubmitted?.()
        return
      }

      setStatus('Publishing metadata')
      const metadata = buildMetadata({
        name,
        description,
        reference,
        externalUrl,
        category: { key: categoryId, label: category?.name ?? categoryId },
        assetType: { key: assetTypeId, label: assetType?.name ?? assetTypeId },
        images: imageEntries,
        specs,
        documents: documentEntries,
        manufacturer,
        model,
        serialNumber,
        year,
        condition,
        location: { country, city },
        inspection: { date: inspectionDate, body: inspectionBody, result: inspectionResult, note: inspectionNote },
        network: network?.name,
        owner: owner || address,
      })
      const record = await uploadJson(metadata, `${reference || 'asset'}.json`)

      setStatus('Confirm the transaction in the wallet')
      const contracts = writeContracts(network, signer)
      if (!contracts.registry) throw new Error('The registry contract is not configured for this network')
      const tx = await contracts.registry.registerAsset(reference.trim(), name.trim(), categoryId, assetTypeId, record.cid, owner || address)
      setStatus('Waiting for confirmation')
      const receipt = await tx.wait()
      const registered = receipt?.logs
        ?.map((log: any) => {
          try {
            return contracts.registry!.interface.parseLog({ topics: [...log.topics], data: log.data })
          } catch {
            return null
          }
        })
        .find((parsed: any) => parsed?.name === 'AssetRegistered')
      const newId = registered ? Number(registered.args.assetId) : 0
      notify({
        title: 'Passport issued',
        body: `Metadata ${ipfsUri(record.cid)} is anchored on chain`,
        tone: 'success',
      })
      reset()
      onClose()
      onRegistered(newId)
    } catch (error: any) {
      const raw = `${error?.revert?.name ?? ''} ${error?.shortMessage ?? ''} ${error?.info?.error?.data ?? ''} ${error?.data ?? ''}`
      if (/NotAuthorized/i.test(raw) || raw.includes('0xea8e4eb5')) {
        notify({
          title: 'Account not authorised',
          body: 'This registry only accepts registrations from accounts an administrator has authorised. Ask an administrator to grant your wallet access, or register from the operator wallet',
          tone: 'error',
        })
      } else if (/UnknownCategory/i.test(raw) || raw.includes('0xce4f2f1e')) {
        notify({ title: 'Unknown category', body: 'The selected category is not published on chain yet. Publish it from the admin console first', tone: 'error' })
      } else if (!direct) {
        notify({ title: 'Submission failed', body: humanError(error), tone: 'error' })
      } else {
        notify({ title: 'Registration failed', body: humanError(error), tone: 'error' })
      }
      setStatus('')
    } finally {
      setSubmitting(false)
    }
  }

  const costedSpecs = specs.filter((spec) => spec.label.trim() && spec.value.trim()).length

  const canNext =
    step === 'identity'
      ? identityIssue.length === 0
      : step === 'media'
        ? mediaIssue.length === 0
        : step === 'technical'
          ? technicalIssue.length === 0
          : true

  return (
    <Modal
      open={open}
      title="Register an asset"
      subtitle="Issue a passport with a pinned metadata record and a technical datasheet"
      onClose={close}
      width={780}
      footer={
        <>
          <div className="grow small muted" style={{ minWidth: 0 }}>
            {status ? (
              <span className="progress-note">
                <span className="spinner" /> {status}
              </span>
            ) : (
              `${images.length} ${images.length === 1 ? 'image' : 'images'} · ${costedSpecs} ${costedSpecs === 1 ? 'spec' : 'specs'} · ${documents.length} ${documents.length === 1 ? 'document' : 'documents'}`
            )}
          </div>
          {step !== 'identity' ? (
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => setStep(STEPS[Math.max(0, STEPS.findIndex((item) => item.id === step) - 1)].id)}
              disabled={submitting}
            >
              Back
            </button>
          ) : (
            <button type="button" className="btn btn-ghost" onClick={close} disabled={submitting}>
              Cancel
            </button>
          )}
          {step !== 'review' ? (
            <button
              type="button"
              className="btn btn-primary"
              disabled={submitting || !canNext}
              onClick={() => setStep(STEPS[Math.min(STEPS.length - 1, STEPS.findIndex((item) => item.id === step) + 1)].id)}
            >
              Continue
            </button>
          ) : (
            <button type="button" className="btn btn-primary" onClick={submit} disabled={submitting || issues.length > 0 || !address}>
              {submitting ? <span className="spinner" /> : <IconCheck size={15} />} {submitting ? 'Working' : direct ? 'Register asset' : 'Submit for review'}
            </button>
          )}
        </>
      }
    >
      <div className="stack" style={{ gap: 18 }}>
        <div className="tabs" role="tablist">
          {STEPS.map((item, index) => {
            const Icon = item.icon
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={step === item.id}
                onClick={() => !submitting && setStep(item.id)}
              >
                <Icon size={14} /> {index + 1}. {item.label}
              </button>
            )
          })}
        </div>

        {!direct ? <div className="review-note">{REVIEW_NOTE}</div> : null}

        {taxonomyLoading && activeCategories.length === 0 ? (
          <Notice>Loading the registry taxonomy…</Notice>
        ) : null}

        {!taxonomyLoading && activeCategories.length === 0 ? (
          <Notice tone="warn">
            The registry has no active category yet, so registration stays closed. A registry administrator has to publish a
            category and at least one asset type first:{' '}
            <Link className="link" to="/admin" onClick={close}>
              Open admin
            </Link>
          </Notice>
        ) : null}

        {!networkReady && address ? (
          <Notice tone="warn">
            The wallet is on the wrong network:{' '}
            <button type="button" className="link" style={{ background: 'none', border: 0, cursor: 'pointer', padding: 0 }} onClick={switchNetwork}>
              Switch network
            </button>
          </Notice>
        ) : null}

        {service && service.ok === false ? (
          <Notice tone="error">The pinning service is unreachable, so images and metadata cannot be stored right now. Try again shortly</Notice>
        ) : null}

        {step === 'review' && taxonomyIssue.length > 0 && activeCategories.length > 0 ? (
          <Notice tone="warn">{taxonomyIssue[0].message} Go back to the identity step to pick a published category and type</Notice>
        ) : null}

        {step === 'identity' ? (
          <div className="form-grid">
            <Field label="Asset reference" hint="Unique on this registry" required>
              <input value={reference} maxLength={64} onChange={(event) => setReference(event.target.value)} placeholder="REF-1001" />
            </Field>
            <Field label="Asset name" required>
              <input value={name} maxLength={120} onChange={(event) => setName(event.target.value)} placeholder="Marina Tower, Unit 12" />
            </Field>
            <Field label="Category" required>
              <select value={categoryId} onChange={(event) => setCategoryId(event.target.value)} disabled={activeCategories.length === 0}>
                <option value="">Select a category</option>
                {activeCategories.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Asset type" required hint={categoryId ? undefined : 'Pick a category first'}>
              <select value={assetTypeId} onChange={(event) => setAssetTypeId(event.target.value)} disabled={!categoryId || typesForCategory.length === 0}>
                <option value="">{typesForCategory.length === 0 ? 'No type for this category' : 'Select a type'}</option>
                {typesForCategory.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Owner" hint="Defaults to the connected wallet" className="span-2">
              <input value={owner} onChange={(event) => setOwner(event.target.value)} placeholder={address ?? '0x...'} />
            </Field>
            <Field label="Description" className="span-2" hint={`${description.length}/4000`}>
              <textarea
                rows={4}
                value={description}
                maxLength={4000}
                onChange={(event) => setDescription(event.target.value)}
                placeholder="What the asset is, where it sits and what makes the record verifiable"
              />
            </Field>
          </div>
        ) : null}

        {step === 'media' ? (
          <div className="stack">
            <ImageUploader images={images} onChange={setImages} disabled={submitting} />
            <div className="divider" />
            <DocumentUploader documents={documents} onChange={setDocuments} disabled={submitting} />
          </div>
        ) : null}

        {step === 'technical' ? (
          <div className="stack">
            <div className="form-grid">
              <Field label="Manufacturer">
                <input value={manufacturer} onChange={(event) => setManufacturer(event.target.value)} placeholder="Volvo" />
              </Field>
              <Field label="Model">
                <input value={model} onChange={(event) => setModel(event.target.value)} placeholder="FH16" />
              </Field>
              <Field label="Serial number / VIN">
                <input value={serialNumber} onChange={(event) => setSerialNumber(event.target.value)} placeholder="YV2R0A0C..." />
              </Field>
              <Field label="Year">
                <input value={year} maxLength={4} inputMode="numeric" onChange={(event) => setYear(event.target.value.replace(/\D/g, ''))} placeholder="2021" />
              </Field>
              <Field label="Condition">
                <select value={condition} onChange={(event) => setCondition(event.target.value)}>
                  <option value="">Not specified</option>
                  <option value="new">New</option>
                  <option value="excellent">Excellent</option>
                  <option value="good">Good</option>
                  <option value="fair">Fair</option>
                  <option value="needs repair">Needs repair</option>
                </select>
              </Field>
              <Field label="External URL" hint="Optional product or listing page">
                <input value={externalUrl} onChange={(event) => setExternalUrl(event.target.value)} placeholder="https://" />
              </Field>
              <Field label="Country">
                <input value={country} onChange={(event) => setCountry(event.target.value)} placeholder="Netherlands" />
              </Field>
              <Field label="City">
                <input value={city} onChange={(event) => setCity(event.target.value)} placeholder="Rotterdam" />
              </Field>
            </div>
            <div className="divider" />
            <div className="stack">
              <div className="panel-title">
                <h2 style={{ fontSize: 14 }}>Inspection record</h2>
                <span className="hint">Who checked the asset, when, and what the outcome was</span>
              </div>
              <div className="form-grid">
                <Field label="Inspection date">
                  <input type="date" value={inspectionDate} onChange={(event) => setInspectionDate(event.target.value)} />
                </Field>
                <Field label="Inspection body" hint="Inspector, lab or surveyor">
                  <input value={inspectionBody} maxLength={120} onChange={(event) => setInspectionBody(event.target.value)} placeholder="SGS, Bureau Veritas" />
                </Field>
                <Field label="Result">
                  <select value={inspectionResult} onChange={(event) => setInspectionResult(event.target.value)}>
                    <option value="">Not specified</option>
                    <option value="pass">Pass</option>
                    <option value="pass with remarks">Pass with remarks</option>
                    <option value="conditional">Conditional</option>
                    <option value="fail">Fail</option>
                  </select>
                </Field>
                <Field label="Inspection note" hint="Optional summary of the findings">
                  <input value={inspectionNote} maxLength={240} onChange={(event) => setInspectionNote(event.target.value)} placeholder="Assay confirms 999.9 fineness" />
                </Field>
              </div>
            </div>
            <div className="divider" />
            <div>
              <div className="panel-title">
                <h2 style={{ fontSize: 14 }}>Technical specifications</h2>
                <span className="hint">Stored as traits and as a structured technical record</span>
              </div>
              <SpecsEditor specs={specs} onChange={setSpecs} categoryKey={categoryId} disabled={submitting} />
            </div>
          </div>
        ) : null}

        {step === 'review' ? (
          <div className="stack">
            {issues.length > 0 ? (
              <Notice tone="warn">
                <div className="stack-sm">
                  {issues
                    .filter((issue) => activeCategories.length > 0 || !['category', 'assetType'].includes(issue.field))
                    .map((issue) => (
                      <span key={issue.field + issue.message}>· {issue.message}</span>
                    ))}
                </div>
              </Notice>
            ) : (
              <Notice tone="ok">
                {direct
                  ? 'The record is complete. Registering anchors the metadata CID on chain and mints the passport'
                  : 'The record is complete. A verifier will look it over and issue the passport once it checks out'}
              </Notice>
            )}
            <div className="grid-2">
              <div className="card" style={{ background: 'var(--surface)' }}>
                <div className="panel-title">
                  <h2 style={{ fontSize: 14 }}>Passport summary</h2>
                </div>
                <dl className="kv">
                  <dt>Name</dt>
                  <dd>{name || 'Not set'}</dd>
                  <dt>Reference</dt>
                  <dd className="mono">{reference || 'Not set'}</dd>
                  <dt>Category</dt>
                  <dd>{category?.name ?? 'Not set'}</dd>
                  <dt>Type</dt>
                  <dd>{assetType?.name ?? 'Not set'}</dd>
                  <dt>Owner</dt>
                  <dd className="mono" style={{ overflowWrap: 'anywhere' }}>
                    {owner || address || 'Not set'}
                  </dd>
                  <dt>Images</dt>
                  <dd>{images.length}</dd>
                  <dt>Specs</dt>
                  <dd>{specs.filter((spec) => spec.label && spec.value).length}</dd>
                  <dt>Documents</dt>
                  <dd>{documents.length}</dd>
                </dl>
              </div>
              <div className="card" style={{ background: 'var(--surface)' }}>
                <div className="panel-title">
                  <h2 style={{ fontSize: 14 }}>Technical record</h2>
                </div>
                <div className="spec-list">
                  {[
                    ['Manufacturer', manufacturer],
                    ['Model', model],
                    ['Serial', serialNumber],
                    ['Year', year],
                    ['Condition', condition],
                    ['Location', [city, country].filter(Boolean).join(', ')],
                  ]
                    .filter(([, value]) => value)
                    .map(([label, value]) => (
                      <div key={label as string} className="spec-item">
                        <span className="k">{label}</span>
                        <span className="v">{value}</span>
                      </div>
                    ))}
                  {specs
                    .filter((spec) => spec.label && spec.value)
                    .map((spec) => (
                      <div key={spec.id} className="spec-item">
                        <span className="k">{spec.label}</span>
                        <span className="v">
                          {spec.value}
                          {spec.unit ? ` ${spec.unit}` : ''}
                        </span>
                      </div>
                    ))}
                  {specs.filter((spec) => spec.label && spec.value).length === 0 && !manufacturer ? (
                    <p className="small muted">No technical fields filled in. You can still register and update the record later</p>
                  ) : null}
                </div>
              </div>
            </div>
            <div>
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setShowJson((value) => !value)}>
                {showJson ? 'Hide' : 'Preview'} metadata JSON
              </button>
              {showJson ? <pre className="code-block" style={{ marginTop: 10 }}>{JSON.stringify(preview, null, 2)}</pre> : null}
            </div>
          </div>
        ) : null}

        <div className="notice small">
          <span className="flex" style={{ gap: 8 }}>
            <IconUpload size={14} /> Files are pinned to content addresses; the CID of the metadata record is written to the
            registry, so anyone can re-derive and verify the record
          </span>
        </div>
      </div>
    </Modal>
  )
}
