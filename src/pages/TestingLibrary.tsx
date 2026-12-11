import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  loadLibraryAsset,
  loadLibraryIndex,
  libraryAssetUrl,
  libraryCover,
  libraryDocumentUrl,
  libraryIndexEntry,
  loadLibraryPool,
  resetLibraryCache,
  type LibraryAsset,
  type LibraryIndexEntry,
} from '../lib/library'
import { rebuildLibraryRecordFrom } from '../lib/libraryRefresh'
import { useWallet } from '../lib/wallet'
import { fetchAssets } from '../lib/api'
import type { NetworkConfig } from '../lib/deployment'
import HowItWorks from '../components/HowItWorks'
import { EmptyState, Loading, Notice } from '../components/ui'
import { IconArrowRight, IconCheck, IconExternal, IconFile, IconImage, IconRefresh } from '../components/icons'

function shuffle<T>(items: T[]): T[] {
  const list = [...items]
  for (let index = list.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(Math.random() * (index + 1))
    const value = list[index]
    list[index] = list[swap]
    list[swap] = value
  }
  return list
}

/**
 * Chooses a different sample for each slot, preferring a different category and asset type so a
 * refreshed slot never shows the same kind of asset again. Every slot gets its own sample and a
 * sample already on the deck is only reused when the pool has nothing else left.
 */
async function pickReplacements(
  entries: LibraryIndexEntry[],
  pool: LibraryIndexEntry[],
  assigned: LibraryIndexEntry[],
): Promise<Map<string, LibraryAsset>> {
  const taken = new Set(assigned.map((entry) => entry.source ?? entry.slug))
  const free = shuffle(pool.filter((entry) => !taken.has(entry.source ?? entry.slug)))
  const spare = shuffle(pool)
  const used = new Set<string>()
  const result = new Map<string, LibraryAsset>()
  for (const entry of entries) {
    const available = (list: LibraryIndexEntry[]) => list.filter((item) => !used.has(item.source ?? item.slug))
    const pick =
      available(free).find((item) => item.category.key !== entry.category.key && item.assetType.key !== entry.assetType.key) ??
      available(free).find((item) => item.assetType.key !== entry.assetType.key) ??
      available(free)[0] ??
      available(spare).find((item) => item.assetType.key !== entry.assetType.key) ??
      available(spare)[0]
    if (!pick) continue
    const source = pick.source ?? pick.slug
    used.add(source)
    try {
      result.set(entry.slot ?? entry.slug, await loadLibraryAsset(source))
    } catch {
      // The slot keeps its current record when the chosen sample cannot be read.
    }
  }
  return result
}

function pickRandom(entries: LibraryIndexEntry[], exclude?: string): string {
  const pool = entries.filter((entry) => entry.slug !== exclude)
  const list = pool.length > 0 ? pool : entries
  return list[Math.floor(Math.random() * list.length)]?.slug ?? ''
}

async function readRegisteredRefs(network: NetworkConfig): Promise<string[]> {
  const refs: string[] = []
  for (let offset = 0; offset < 1000; offset += 200) {
    const page = await fetchAssets(network, offset, 200)
    refs.push(...page.map((row) => row.assetRef).filter(Boolean))
    if (page.length < 200) break
  }
  return [...new Set(refs)]
}

const USED_KEY = 'assetpass.library.used'

function readUsed(): string[] {
  try {
    const raw = localStorage.getItem(USED_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed.filter((item) => typeof item === 'string') : []
  } catch {
    return []
  }
}

function saveUsed(slugs: string[]) {
  try {
    localStorage.setItem(USED_KEY, JSON.stringify(slugs))
  } catch {
    // A blocked storage quota should not stop the registration flow.
  }
}

const QUEUE_KEY = 'assetpass.library.queue'

function readQueue(): string[] {
  try {
    const raw = localStorage.getItem(QUEUE_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed.filter((item) => typeof item === 'string') : []
  } catch {
    return []
  }
}

function saveQueue(sources: string[]) {
  try {
    localStorage.setItem(QUEUE_KEY, JSON.stringify(sources))
  } catch {
    // A blocked storage quota should not stop the queue from advancing in memory.
  }
}

/** Spreads the samples across categories so neighbouring picks never look alike. */
function queueOrder(pool: LibraryIndexEntry[]): string[] {
  const groups = new Map<string, string[]>()
  for (const entry of pool) {
    const key = entry.category.key
    const list = groups.get(key) ?? []
    list.push(entry.source ?? entry.slug)
    groups.set(key, list)
  }
  const lanes = [...groups.values()]
  const order: string[] = []
  let moved = true
  while (moved) {
    moved = false
    for (const lane of lanes) {
      const next = lane.shift()
      if (next) {
        order.push(next)
        moved = true
      }
    }
  }
  return order
}

/**
 * The queue holds every sample that is not on the deck. A used sample goes to the back, so the
 * same file cannot come round again until the whole pool has been shown.
 */
async function loadQueue(pool: LibraryIndexEntry[], displayed: LibraryIndexEntry[]): Promise<string[]> {
  const known = new Set(pool.map((entry) => entry.source ?? entry.slug))
  const held = new Set(displayed.map((entry) => entry.source ?? entry.slug))
  const kept = readQueue().filter((source) => known.has(source) && !held.has(source))
  const seen = new Set(kept)
  const rest = queueOrder(
    pool.filter((entry) => {
      const source = entry.source ?? entry.slug
      return !held.has(source) && !seen.has(source)
    }),
  )
  const queue = [...kept, ...rest]
  saveQueue(queue)
  return queue
}

/**
 * A record that was used before its slot learned to renew itself is still marked as used and has
 * no replacement. Rebuilds every such record so the deck stays complete and nothing old is offered.
 */
async function renewUsedRecords(entries: LibraryIndexEntry[]): Promise<{ entries: LibraryIndexEntry[]; used: string[] }> {
  const used = readUsed()
  if (used.length === 0) return { entries, used }
  const seen = new Set(used)
  const remaining = new Set(used)
  const stale = entries.filter((entry) => seen.has(entry.slug) || seen.has(entry.source ?? entry.slug))
  if (stale.length === 0) return { entries, used }
  let pool: LibraryIndexEntry[] = []
  try {
    pool = await loadLibraryPool()
  } catch {
    return { entries, used }
  }
  const chosen = await pickReplacements(stale, pool, entries)
  const bySlot = new Map<string, LibraryIndexEntry>()
  for (const entry of stale) {
    const base = chosen.get(entry.slot ?? entry.slug)
    if (!base) continue
    try {
      bySlot.set(entry.slot ?? entry.slug, libraryIndexEntry(rebuildLibraryRecordFrom(base, entry.slot ?? entry.slug)))
      remaining.delete(entry.slug)
      remaining.delete(entry.source ?? entry.slug)
    } catch {
      // The slot keeps its current record when it cannot be rebuilt.
    }
  }
  return {
    entries: entries.map((entry) => bySlot.get(entry.slot ?? entry.slug) ?? entry),
    used: [...remaining],
  }
}

export default function TestingLibrary() {
  const navigate = useNavigate()
  const { network } = useWallet()
  const [params, setParams] = useSearchParams()
  const [index, setIndex] = useState<LibraryIndexEntry[]>([])
  const [asset, setAsset] = useState<LibraryAsset | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [detailLoading, setDetailLoading] = useState(false)
  const [error, setError] = useState('')
  const [photo, setPhoto] = useState(0)
  const [used, setUsed] = useState<string[]>(readUsed)
  const [registeredRefs, setRegisteredRefs] = useState<string[]>([])
  const [registryState, setRegistryState] = useState<'loading' | 'ready' | 'error'>('ready')

  const slug = params.get('asset') ?? ''
  const usedSlugs = useMemo(() => new Set(used), [used])
  const registered = useMemo(() => new Set(registeredRefs), [registeredRefs])
  const available = useMemo(
    () => index.filter((entry) => !usedSlugs.has(entry.slug) && !registered.has(entry.reference)),
    [index, usedSlugs, registered],
  )

  useEffect(() => {
    let alive = true
    loadLibraryIndex()
      .then(async (entries) => {
        const renewed = await renewUsedRecords(entries)
        if (!alive) return
        setIndex(renewed.entries)
        if (renewed.used.length !== readUsed().length) {
          saveUsed(renewed.used)
          setUsed(renewed.used)
        }
      })
      .catch((issue) => alive && setError(issue?.message ?? 'The testing library could not be loaded'))
      .finally(() => alive && setLoading(false))
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!network) return
    let alive = true
    // The duplicate check runs quietly in the background; the records never wait for the node.
    readRegisteredRefs(network)
      .then((refs) => {
        if (!alive) return
        setRegisteredRefs(refs)
        setRegistryState('ready')
      })
      .catch(() => {
        if (!alive) return
        // An unreachable node must never hide the library; the records stay usable and the
        // duplicate check simply has nothing to compare against until the next visit.
        setRegisteredRefs([])
        setRegistryState('ready')
      })
    return () => {
      alive = false
    }
  }, [network])

  useEffect(() => {
    if (registryState !== 'ready' || index.length === 0) return
    const current = params.get('asset') ?? ''
    if (current && available.some((entry) => entry.slug === current)) return
    if (available.length === 0) {
      if (current) {
        const next = new URLSearchParams(params)
        next.delete('asset')
        setParams(next, { replace: true })
      }
      setAsset(null)
      return
    }
    setAsset(null)
    const next = new URLSearchParams(params)
    next.set('asset', pickRandom(available))
    setParams(next, { replace: true })
  }, [available, index.length, params, registryState, setParams])

  useEffect(() => {
    if (!slug || registryState !== 'ready') return
    let alive = true
    setDetailLoading(true)
    setPhoto(0)
    loadLibraryAsset(slug)
      .then((next) => alive && setAsset(next))
      .catch((issue) => alive && setError(issue?.message ?? 'This sample record could not be loaded'))
      .finally(() => alive && setDetailLoading(false))
    return () => {
      alive = false
    }
  }, [registryState, slug])

  const select = (next: string) => {
    if (used.includes(next)) return
    const query = new URLSearchParams(params)
    query.set('asset', next)
    setParams(query, { replace: true })
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const refreshRandom = () => {
    const next = pickRandom(available, slug)
    if (next) select(next)
  }

  const refreshAll = async () => {
    if (refreshing) return
    setRefreshing(true)
    setError('')
    try {
      const current = await loadLibraryIndex()
      resetLibraryCache()
      // Every slot is rebuilt from a different sample, so the whole deck becomes new assets with
      // new references, photographs and paperwork. Everything stays local once the manifests are
      // read, and the registry check runs afterwards so it can never block the refresh.
      const pool = await loadLibraryPool()
      // The deck takes the next samples in queue order and sends the outgoing ones to the back,
      // so every refresh shows files that have not been on screen yet.
      const queue = await loadQueue(pool, current)
      const picks = queue.slice(0, current.length)
      const rest = queue.slice(current.length)
      for (const entry of current) rest.push(entry.source ?? entry.slug)
      saveQueue(rest)
      const bySource = new Map(pool.map((entry) => [entry.source ?? entry.slug, entry]))
      const chosen = new Map<string, LibraryAsset>()
      const missing: LibraryIndexEntry[] = []
      for (let position = 0; position < current.length; position += 1) {
        const base = bySource.get(picks[position])
        const slot = current[position].slot ?? current[position].slug
        if (!base) {
          missing.push(current[position])
          continue
        }
        try {
          chosen.set(slot, await loadLibraryAsset(base.source ?? base.slug))
        } catch {
          missing.push(current[position])
        }
      }
      if (missing.length > 0) {
        const extra = await pickReplacements(missing, pool, current)
        for (const [slot, base] of extra) chosen.set(slot, base)
      }
      setIndex(
        current.map((entry) => {
          const base = chosen.get(entry.slot ?? entry.slug)
          if (!base) return entry
          try {
            return libraryIndexEntry(rebuildLibraryRecordFrom(base, entry.slot ?? entry.slug))
          } catch {
            return entry
          }
        }),
      )
      setUsed([])
      saveUsed([])
      setRegistryState('ready')
      if (network) {
        readRegisteredRefs(network)
          .then((refs) => setRegisteredRefs(refs))
          .catch(() => {
            // The rebuilt records stay usable when the registry cannot be reached.
          })
      }
    } catch (issue: any) {
      setError(issue?.message ?? 'The testing library could not be refreshed')
    } finally {
      setRefreshing(false)
    }
  }

  const useAsset = async (target: LibraryAsset) => {
    if (used.includes(target.slug)) return
    const next = [...used, target.slug]
    setUsed(next)
    saveUsed(next)
    const slot = target.slot ?? target.source ?? target.slug
    // The used record leaves the deck and a different sample takes its slot at once, before the
    // wizard opens, so the same asset is never offered twice.
    try {
      const entry = index.find((item) => (item.slot ?? item.slug) === slot) ?? {
        ...libraryIndexEntry(target),
        slot,
      }
      const pool = await loadLibraryPool()
      // The used file drops to the back of the queue and the slot takes the sample waiting at
      // the front, so nothing already seen is offered again.
      const queue = await loadQueue(pool, index)
      const nextSource = queue[0]
      let base: LibraryAsset | undefined
      if (nextSource) {
        const rest = queue.slice(1)
        rest.push(entry.source ?? target.source ?? slot)
        saveQueue(rest)
        try {
          base = await loadLibraryAsset(nextSource)
        } catch {
          base = undefined
        }
      }
      if (!base) {
        const chosen = await pickReplacements([entry], pool, index)
        base = chosen.get(slot)
      }
      if (base) {
        const fresh = rebuildLibraryRecordFrom(base, slot)
        setIndex((entries) => entries.map((item) => ((item.slot ?? item.slug) === slot ? libraryIndexEntry(fresh) : item)))
      }
    } catch {
      // The slot keeps its current record when it cannot be rebuilt.
    }
    navigate(`/assets?register=1&library=${encodeURIComponent(target.slug)}`)
  }

  const activePhoto = useMemo(() => {
    if (!asset || asset.images.length === 0) return null
    return asset.images[Math.min(photo, asset.images.length - 1)]
  }, [asset, photo])

  return (
    <div className="page testing-library-page">
      <div className="page-head">
        <div>
          <div className="eyebrow">Testing Library</div>
          <h1>Complete records, ready to register</h1>
          <p className="lede">
            Six assets with photographs, paperwork, specifications and inspection results. Nothing here belongs to a
            person, and nothing has to be downloaded: open a record and send it straight into the registration form
          </p>
        </div>
        <div className="flex wrap" style={{ gap: 8 }}>
          <button type="button" className="btn" onClick={refreshAll} disabled={loading || refreshing}>
            <IconRefresh size={15} /> Refresh all assets
          </button>
          <button type="button" className="btn btn-primary" onClick={() => asset && void useAsset(asset)} disabled={!asset}>
            Use this asset <IconArrowRight size={15} />
          </button>
        </div>
      </div>

      <HowItWorks
        title="How to use the library"
        items={[
          'Pick a card to open its photos, documents and specifications',
          'Use this asset sends that record straight into the registration form',
          'Refresh all assets pulls the next set from the queue',
          'A used file moves to the back, so it returns only after the others',
          'Every card arrives with a new type, new photos and new paperwork',
          'Nothing needs downloading, the records open straight from the library',
          'A record already on the registry stays out of the deck',
        ]}
      />

      {error ? <Notice tone="error">{error}</Notice> : null}

      {loading ? (
        <Loading label="Loading sample records" />
      ) : index.length === 0 ? (
        <EmptyState title="The library is empty" description="Add a folder under public/testing-library to publish a sample record" />
      ) : registryState === 'loading' ? (
        <Loading label="Checking registered assets" />
      ) : registryState === 'error' ? (
        <EmptyState title="The registry check did not finish" description="Refresh the library to try again" />
      ) : (
        <>
          <div className="library-status">
            <span className="small faint">
              {available.length} of {index.length} assets available
            </span>
          </div>

          {available.length === 0 ? (
            <EmptyState title="Every asset has been used" description="Refresh reloads the records, and used assets stay out of the list" />
          ) : null}

          <div className="library-grid">
            {available.map((entry) => (
              <button
                key={entry.slug}
                type="button"
                className={`asset-card library-card${entry.slug === slug ? ' active' : ''}`}
                onClick={() => select(entry.slug)}
                aria-pressed={entry.slug === slug}
              >
                <div className="thumb">
                  <img src={libraryCover(entry.cover)} alt={entry.name} loading="lazy" />
                  <span className="library-card-badge">{entry.category.label}</span>
                </div>
                <div className="body">
                  <h3 title={entry.name}>{entry.name}</h3>
                  <div className="ref mono">{entry.reference}</div>
                  <div className="meta">
                    <span className="small faint">{entry.location.city}, {entry.location.country}</span>
                    <span className="small faint">
                      {entry.photoCount} photos · {entry.documentCount} documents
                    </span>
                  </div>
                </div>
              </button>
            ))}
          </div>

          {detailLoading && !asset ? <Loading label="Opening record" /> : null}

          {asset ? (
            <section className="card library-detail" aria-live="polite">
              <div className="library-detail-head">
                <div>
                  <div className="flex wrap" style={{ gap: 8, marginBottom: 8 }}>
                    <span className="badge ok">
                      <IconCheck size={12} /> {asset.inspection.result}
                    </span>
                    <span className="badge neutral">{asset.category.label}</span>
                    <span className="badge neutral">{asset.assetType.label}</span>
                    <span className="badge info">{asset.reference}</span>
                  </div>
                  <h2>{asset.name}</h2>
                  <p className="muted" style={{ marginTop: 6 }}>{asset.tagline}</p>
                </div>
                <div className="flex" style={{ gap: 8 }}>
                  <button type="button" className="btn btn-ghost" onClick={refreshRandom} disabled={available.length === 0}>
                    <IconRefresh size={15} /> Another one
                  </button>
                  <button type="button" className="btn btn-primary" onClick={() => void useAsset(asset)}>
                    <IconArrowRight size={15} /> Use this asset
                  </button>
                </div>
              </div>

              <div className="library-body">
                <div className="library-media">
                  <div className="library-frame">
                    {activePhoto ? (
                      <img src={libraryAssetUrl(asset.source ?? asset.slug, activePhoto.file)} alt={activePhoto.caption ?? asset.name} />
                    ) : null}
                  </div>
                  {asset.images.length > 1 ? (
                    <div className="gallery-strip">
                      {asset.images.map((image, i) => (
                        <button
                          key={image.file}
                          type="button"
                          onClick={() => setPhoto(i)}
                          className={i === photo ? 'active' : ''}
                          aria-label={`Photo ${i + 1}`}
                        >
                          <img src={libraryAssetUrl(asset.source ?? asset.slug, image.file)} alt="" />
                        </button>
                      ))}
                    </div>
                  ) : null}
                  <p className="small faint">{activePhoto?.caption}</p>

                  <div className="library-section">
                    <div className="panel-title">
                      <h3>Inspection</h3>
                      <span className="hint">{asset.inspection.date}</span>
                    </div>
                    <dl className="kv">
                      <dt>Body</dt>
                      <dd>{asset.inspection.body}</dd>
                      <dt>Result</dt>
                      <dd>{asset.inspection.result}</dd>
                      <dt>Note</dt>
                      <dd>{asset.inspection.note}</dd>
                    </dl>
                  </div>
                </div>

                <div className="library-info">
                  <p>{asset.description}</p>

                  <div className="library-highlights">
                    {asset.highlights.map((item) => (
                      <span key={item} className="chip">
                        <IconCheck size={12} /> {item}
                      </span>
                    ))}
                  </div>

                  <div className="library-section">
                    <div className="panel-title">
                      <h3>Identity</h3>
                      <span className="hint">No personal data</span>
                    </div>
                    <dl className="kv">
                      <dt>Reference</dt>
                      <dd className="mono">{asset.reference}</dd>
                      <dt>Manufacturer</dt>
                      <dd>{asset.manufacturer || 'Not applicable'}</dd>
                      <dt>Model</dt>
                      <dd>{asset.model || 'Not applicable'}</dd>
                      <dt>Serial / identifier</dt>
                      <dd className="mono">{asset.serialNumber}</dd>
                      <dt>Year</dt>
                      <dd>{asset.year}</dd>
                      <dt>Condition</dt>
                      <dd style={{ textTransform: 'capitalize' }}>{asset.condition}</dd>
                      <dt>Location</dt>
                      <dd>
                        {asset.location.city}, {asset.location.country}
                      </dd>
                    </dl>
                  </div>
                </div>
              </div>

              <div className="library-lower">
                <div className="library-section">
                  <div className="panel-title">
                    <h3>Technical record</h3>
                    <span className="hint">{asset.specCount} specifications</span>
                  </div>
                  <div className="spec-list">
                    {asset.specsDetail.map((spec) => (
                      <div key={spec.label} className="spec-item">
                        <span className="k">{spec.label}</span>
                        <span className="v">
                          {spec.value}
                          {spec.unit ? ` ${spec.unit}` : ''}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="library-section">
                  <div className="panel-title">
                    <h3>Documents</h3>
                    <span className="hint">{asset.documentCount} files</span>
                  </div>
                  <div className="docs-list">
                    {asset.documents.map((document) => (
                      <div key={document.file} className="doc-row">
                        <span className="doc-icon">
                          <IconFile size={16} />
                        </span>
                        <div className="grow" style={{ minWidth: 0 }}>
                          <div className="strong small">{document.name}</div>
                          <div className="small faint">{document.summary}</div>
                        </div>
                        <span className="badge neutral">{document.kind}</span>
                        <a
                          className="btn btn-sm btn-ghost"
                          href={libraryDocumentUrl(asset, document)}
                          target="_blank"
                          rel="noreferrer"
                        >
                          <IconExternal size={13} /> PDF
                        </a>
                      </div>
                    ))}
                  </div>
                  <p className="small faint" style={{ marginTop: 10 }}>
                    <IconImage size={12} /> The record ships with {asset.photoCount} photographs and {asset.documentCount}{' '}
                    documents; every file is attached automatically when you press Use this asset
                  </p>
                </div>
              </div>
            </section>
          ) : null}
        </>
      )}
    </div>
  )
}
