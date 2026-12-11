import { newId } from './image'
import { buildLibraryDocumentPdf } from './libraryPdf'
import { addImageFiles, type LocalDocument, type LocalImage } from './upload'

export interface LibraryCategory {
  key: string
  label: string
}

export interface LibraryImageRef {
  file: string
  role: 'main' | 'gallery'
  caption?: string
}

export interface LibraryDocumentRef {
  file: string
  name: string
  kind: string
  summary: string
  body?: string
  sections?: Array<[string, Array<[string, string]>]>
}

export interface LibrarySpec {
  label: string
  value: string
  unit?: string
}

export interface LibraryIndexEntry {
  slug: string
  source?: string
  slot?: string
  reference: string
  name: string
  tagline: string
  category: LibraryCategory
  assetType: LibraryCategory
  location: { country: string; city: string }
  condition: string
  manufacturer: string
  cover: string
  photoCount: number
  documentCount: number
  specCount: number
}

export interface LibraryAsset extends LibraryIndexEntry {
  tagline: string
  description: string
  model: string
  serialNumber: string
  year: string
  highlights: string[]
  images: LibraryImageRef[]
  documents: LibraryDocumentRef[]
  specsDetail: LibrarySpec[]
  inspection: { date: string; body: string; result: string; note: string }
  publishedAt: string
  generated?: boolean
}

interface RawAsset {
  slug: string
  hidden?: boolean
  reference: string
  name: string
  tagline: string
  category: LibraryCategory
  assetType: LibraryCategory
  description: string
  manufacturer: string
  model: string
  serialNumber: string
  year: string
  condition: string
  location: { country: string; city: string }
  specs: LibrarySpec[]
  inspection: LibraryAsset['inspection']
  highlights: string[]
  images: LibraryImageRef[]
  documents: LibraryDocumentRef[]
  publishedAt: string
}

const LIBRARY_ROOT = `${import.meta.env.BASE_URL}testing-library/`

export function libraryAssetUrl(slug: string, file: string): string {
  return `${LIBRARY_ROOT}${slug}/${file}`
}

export function libraryCover(cover: string): string {
  return `${LIBRARY_ROOT}${cover}`
}

export function libraryPath(slug: string, file: string): string {
  return `testing-library/${slug}/${file}`
}

let indexCache: LibraryIndexEntry[] | null = null

const RECORDS_KEY = 'assetpass.library.records'
const KEEP_RECORDS = 80

interface LibraryRecordStore {
  active: Record<string, string>
  records: Record<string, LibraryAsset>
}

let recordStore: LibraryRecordStore | null = null

function readRecordStore(): LibraryRecordStore {
  try {
    const raw = localStorage.getItem(RECORDS_KEY)
    const parsed = raw ? JSON.parse(raw) : null
    const active = parsed?.active
    const records = parsed?.records
    return {
      active: active && typeof active === 'object' ? active : {},
      records: records && typeof records === 'object' ? records : {},
    }
  } catch {
    return { active: {}, records: {} }
  }
}

function libraryRecords(): LibraryRecordStore {
  if (!recordStore) recordStore = readRecordStore()
  return recordStore
}

function writeRecordStore(store: LibraryRecordStore) {
  const active = new Set(Object.values(store.active))
  const slugs = Object.keys(store.records)
  for (const slug of slugs) {
    if (Object.keys(store.records).length <= KEEP_RECORDS) break
    if (!active.has(slug)) delete store.records[slug]
  }
  try {
    localStorage.setItem(RECORDS_KEY, JSON.stringify(store))
  } catch {
    // A blocked quota only costs the refresh after a reload, never this session.
  }
}

export function libraryIndexEntry(asset: LibraryAsset): LibraryIndexEntry {
  return {
    slug: asset.slug,
    source: asset.source ?? asset.slug,
    slot: asset.slot ?? asset.source ?? asset.slug,
    reference: asset.reference,
    name: asset.name,
    tagline: asset.tagline,
    category: asset.category,
    assetType: asset.assetType,
    location: asset.location,
    condition: asset.condition,
    manufacturer: asset.manufacturer,
    cover: asset.cover,
    photoCount: asset.images.length,
    documentCount: asset.documents.length,
    specCount: asset.specsDetail.length,
  }
}

/** Keeps a rebuilt record so the index and the wizard can read it back later. */
export function saveLibraryRecord(asset: LibraryAsset) {
  const slot = asset.slot ?? asset.source ?? asset.slug
  const store = libraryRecords()
  store.active[slot] = asset.slug
  store.records[asset.slug] = asset
  indexCache = null
  writeRecordStore(store)
}

export function libraryReferences(): string[] {
  return Object.values(libraryRecords().records).map((asset) => asset.reference)
}

let rawIndex: any[] | null = null

async function readIndexAssets(options?: { refresh?: boolean }): Promise<any[]> {
  if (rawIndex && !options?.refresh) return rawIndex
  const suffix = options?.refresh ? `?v=${Date.now()}` : ''
  const response = await fetch(`${LIBRARY_ROOT}index.json${suffix}`, { cache: options?.refresh ? 'no-store' : 'no-cache' })
  if (!response.ok) throw new Error('The testing library could not be loaded')
  const json = await response.json()
  rawIndex = Array.isArray(json?.assets) ? json.assets : []
  return rawIndex
}

/** Reads a slot from the manifest, preferring the record rebuilt into it. */
function readSlot(entry: any): LibraryIndexEntry {
  const base = entry.slug as string
  const store = libraryRecords()
  const active = store.active[base]
  const record = active ? store.records[active] : undefined
  if (record) return libraryIndexEntry(record)
  return {
    slug: base,
    source: base,
    slot: base,
    reference: entry.reference,
    name: entry.name,
    tagline: entry.tagline,
    category: entry.category,
    assetType: entry.assetType,
    location: entry.location,
    condition: entry.condition,
    manufacturer: entry.manufacturer,
    cover: entry.cover,
    photoCount: entry.photos ?? 0,
    documentCount: entry.documents ?? 0,
    specCount: entry.specs ?? 0,
  }
}

export async function loadLibraryIndex(options?: { refresh?: boolean }): Promise<LibraryIndexEntry[]> {
  if (indexCache && !options?.refresh) return indexCache
  const assets = await readIndexAssets(options)
  indexCache = assets.filter((entry: any) => !entry.hidden).map(readSlot) as LibraryIndexEntry[]
  return indexCache
}

/**
 * Every sample the library can draw on, including the records kept out of the deck so a used slot
 * can be replaced by a different kind of asset instead of the same one again.
 */
let poolCache: LibraryIndexEntry[] | null = null

export async function loadLibraryPool(options?: { refresh?: boolean }): Promise<LibraryIndexEntry[]> {
  if (poolCache && !options?.refresh) return poolCache
  const suffix = options?.refresh ? `?v=${Date.now()}` : ''
  const response = await fetch(`${LIBRARY_ROOT}pool.json${suffix}`, { cache: options?.refresh ? 'no-store' : 'no-cache' })
  if (!response.ok) return loadLibraryIndex(options)
  const json = await response.json()
  const assets = Array.isArray(json?.assets) ? json.assets : []
  poolCache = assets.map((entry: any) => ({
    slug: entry.slug,
    source: entry.slug,
    slot: entry.slug,
    reference: entry.reference,
    name: entry.name,
    tagline: entry.tagline,
    category: entry.category,
    assetType: entry.assetType,
    location: entry.location,
    condition: entry.condition,
    manufacturer: entry.manufacturer,
    cover: entry.cover,
    photoCount: entry.photos ?? 0,
    documentCount: entry.documents ?? 0,
    specCount: entry.specs ?? 0,
  })) as LibraryIndexEntry[]
  return poolCache
}

const assetCache = new Map<string, LibraryAsset>()

export async function loadLibraryAsset(slug: string, options?: { refresh?: boolean }): Promise<LibraryAsset> {
  const rebuilt = libraryRecords().records[slug]
  if (rebuilt) return rebuilt
  const cached = assetCache.get(slug)
  if (cached && !options?.refresh) return cached
  const suffix = options?.refresh ? `?v=${Date.now()}` : ''
  const response = await fetch(`${LIBRARY_ROOT}${slug}/asset.json${suffix}`, { cache: options?.refresh ? 'no-store' : 'no-cache' })
  if (!response.ok) throw new Error('This sample record is not available')
  const raw = (await response.json()) as RawAsset
  const asset: LibraryAsset = {
    slug: raw.slug,
    source: raw.slug,
    reference: raw.reference,
    name: raw.name,
    tagline: raw.tagline,
    category: raw.category,
    assetType: raw.assetType,
    location: raw.location,
    condition: raw.condition,
    manufacturer: raw.manufacturer,
    cover: `${raw.slug}/${raw.images[0]?.file ?? ''}`,
    photoCount: raw.images.length,
    documentCount: raw.documents.length,
    specCount: raw.specs.length,
    description: raw.description,
    model: raw.model,
    serialNumber: raw.serialNumber,
    year: raw.year,
    highlights: raw.highlights ?? [],
    images: raw.images ?? [],
    documents: raw.documents ?? [],
    specsDetail: raw.specs ?? [],
    inspection: raw.inspection,
    publishedAt: raw.publishedAt,
  }
  assetCache.set(slug, asset)
  return asset
}

export function resetLibraryCache() {
  indexCache = null
  rawIndex = null
  poolCache = null
  assetCache.clear()
}

async function fetchFile(relative: string, name: string, type: string): Promise<File> {
  const response = await fetch(`${LIBRARY_ROOT}${relative}`, { cache: 'force-cache' })
  if (!response.ok) throw new Error(`${name} could not be read from the library`)
  const blob = await response.blob()
  return new File([blob], name, { type: blob.type || type })
}

const documentUrls = new Map<string, string>()

/** Points the PDF link at the rebuilt document, or at the file shipped with the sample. */
export function libraryDocumentUrl(asset: LibraryAsset, document: LibraryDocumentRef): string {
  if (!asset.generated) return libraryAssetUrl(asset.source ?? asset.slug, document.file)
  const key = `${asset.slug}/${document.file}`
  const existing = documentUrls.get(key)
  if (existing) return existing
  const url = URL.createObjectURL(buildLibraryDocumentPdf(asset, document))
  documentUrls.set(key, url)
  return url
}

export interface LibraryPrefill {
  asset: LibraryAsset
  images: LocalImage[]
  documents: LocalDocument[]
}

/** Reads a library record into the draft shapes the registration form already uses. */
export async function buildLibraryPrefill(asset: LibraryAsset): Promise<LibraryPrefill> {
  const source = asset.source ?? asset.slug
  const photos: File[] = []
  for (const image of asset.images) {
    photos.push(await fetchFile(`${source}/${image.file}`, image.file, 'image/jpeg'))
  }
  const prepared = await addImageFiles([], photos)
  const images: LocalImage[] = prepared.next.map((item, index) => ({
    ...item,
    role: asset.images[index]?.role === 'gallery' ? 'gallery' : 'main',
  }))

  const documents: LocalDocument[] = []
  for (const document of asset.documents) {
    const file = asset.generated
      ? new File([buildLibraryDocumentPdf(asset, document)], document.file, { type: 'application/pdf' })
      : await fetchFile(`${source}/${document.file}`, document.file, 'application/pdf')
    documents.push({
      id: newId('doc'),
      name: `${document.name}.pdf`,
      size: file.size,
      file,
      status: 'ready',
      progress: 0,
    })
  }
  return { asset, images, documents }
}
