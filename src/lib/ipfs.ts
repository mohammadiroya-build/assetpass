const DEFAULT_UPLOAD_BASE = 'https://assetpass.zenith-daily-runner.workers.dev'
const STORAGE_PREFERENCE_KEY = 'assetpass.storage.endpoint'

interface StorageConfig {
  uploadBase?: string
  gatewayBase?: string
  fallbackUploadBases?: string[]
  proxyTemplate?: string
}

export class UploadError extends Error {
  status: number
  constructor(message: string, status = 0) {
    super(message)
    this.name = 'UploadError'
    this.status = status
  }
}

export type UploadKind = 'image' | 'document' | 'metadata'

export interface UploadResult {
  cid: string
  uri: string
  size: number
  sha256?: string
}

export interface StorageStatus {
  ok: boolean
  endpoint?: string
  storage?: string
  maxUploadBytes?: number
  pinning?: string
  objects?: number
  bytes?: number
  error?: string
}

let storageConfig: StorageConfig = {}
let resolvedBases: string[] | null = null
let activeBase = ''
let resolving: Promise<string[]> | null = null

function trimBase(value: string): string {
  return value.trim().replace(/\/+$/, '')
}

/**
 * A proxy template is optional and only needed where the Cloudflare hostname is
 * filtered by the local network. `{url}` is replaced with the encoded target.
 */
function throughProxy(base: string, template: string): string {
  if (!template || !base) return base
  const encoded = encodeURIComponent(base)
  return template.includes('{url}') ? template.replace('{url}', encoded) : `${template}${encoded}`
}

async function readConfig(): Promise<StorageConfig> {
  try {
    const response = await fetch(`${import.meta.env.BASE_URL}deployment.json`, { cache: 'no-store' })
    if (!response.ok) return {}
    const json: any = await response.json()
    const storage = json?.storage
    return storage && typeof storage === 'object' ? (storage as StorageConfig) : {}
  } catch {
    return {}
  }
}

function baseList(): string[] {
  const envBase = trimBase(String(import.meta.env.VITE_UPLOAD_BASE_URL ?? ''))
  const configured = [storageConfig.uploadBase ?? '', ...(storageConfig.fallbackUploadBases ?? [])]
    .map((entry) => trimBase(entry))
    .filter(Boolean)
  const own = [envBase, ...configured, DEFAULT_UPLOAD_BASE].filter(Boolean)
  const list: string[] = []
  for (const base of own) {
    const proxied = throughProxy(base, trimBase(storageConfig.proxyTemplate ?? ''))
    if (!list.includes(proxied)) list.push(proxied)
  }
  // The same origin works when the worker serves the bundle; it is the last resort.
  if (typeof window !== 'undefined' && !list.includes('')) list.push('')
  return list
}

export async function ensureStorage(): Promise<void> {
  if (resolvedBases) return
  if (!resolving) {
    resolving = (async () => {
      storageConfig = await readConfig()
      resolvedBases = baseList()
      let preferred = ''
      try {
        preferred = localStorage.getItem(STORAGE_PREFERENCE_KEY) ?? ''
      } catch {
        preferred = ''
      }
      activeBase = preferred && resolvedBases.includes(preferred) ? preferred : resolvedBases[0] ?? ''
      return resolvedBases
    })()
  }
  await resolving
}

function bases(): string[] {
  return resolvedBases ?? [DEFAULT_UPLOAD_BASE, '']
}

export function currentUploadBase(): string {
  return activeBase
}

function gatewayBase(): string {
  const configured = trimBase(storageConfig.gatewayBase ?? '')
  if (configured) return `${configured}/`
  return `${activeBase || DEFAULT_UPLOAD_BASE}/ipfs/`
}

export function normalizeCid(value?: string | null): string {
  if (!value) return ''
  const trimmed = value.trim()
  if (!trimmed) return ''
  return trimmed
    .replace(/^ipfs:\/\/(ipfs\/)?/i, '')
    .replace(/^\/?ipfs\//i, '')
    .replace(/^\/+/, '')
}

export function gatewayUrl(value?: string | null): string {
  if (!value) return ''
  const trimmed = value.trim()
  if (!trimmed) return ''
  if (/^https?:\/\//i.test(trimmed)) return trimmed
  if (trimmed.startsWith('data:')) return trimmed
  return `${gatewayBase()}${normalizeCid(trimmed)}`
}

export function ipfsUri(cid: string): string {
  return `ipfs://${normalizeCid(cid)}`
}

function endpointFor(base: string, path: string): string {
  return `${base}${path}`
}

function uploadWithProgress(
  url: string,
  body: FormData,
  onProgress?: (p: { loaded: number; total: number; percent: number }) => void,
  timeoutMs = 90_000,
): Promise<UploadResult> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', url)
    xhr.responseType = 'json'
    xhr.timeout = timeoutMs
    xhr.upload.onprogress = (event) => {
      if (!onProgress || !event.lengthComputable) return
      onProgress({
        loaded: event.loaded,
        total: event.total,
        percent: Math.min(100, Math.round((event.loaded / event.total) * 100)),
      })
    }
    xhr.onload = () => {
      const payload = (xhr.response ?? {}) as any
      if (xhr.status >= 200 && xhr.status < 300 && payload?.cid) {
        resolve({
          cid: payload.cid,
          uri: payload.uri ?? ipfsUri(payload.cid),
          size: payload.size ?? 0,
          sha256: payload.sha256,
        })
        return
      }
      const message =
        typeof payload?.error === 'string' ? payload.error : `Upload failed (${xhr.status || 'no response'})`
      reject(new UploadError(message, xhr.status))
    }
    xhr.onerror = () => reject(new UploadError('Network error while uploading', 0))
    xhr.ontimeout = () => reject(new UploadError('The upload timed out', 0))
    xhr.send(body)
  })
}

function isRetryable(error: unknown): boolean {
  if (!(error instanceof UploadError)) return false
  if (error.status === 0) return true
  if (error.status === 404 || error.status === 405 || error.status === 429) return true
  return error.status >= 500
}

export async function uploadFile(
  file: Blob,
  name: string,
  kind: UploadKind,
  onProgress?: (p: { percent: number }) => void,
): Promise<UploadResult> {
  await ensureStorage()
  const form = new FormData()
  form.append('file', file, name)
  form.append('kind', kind)

  let lastError: unknown = null
  for (const base of bases()) {
    try {
      const result = await uploadWithProgress(endpointFor(base, '/api/upload'), form, onProgress)
      if (base !== activeBase) {
        activeBase = base
        try {
          localStorage.setItem(STORAGE_PREFERENCE_KEY, base)
        } catch {
          /* preference is best effort */
        }
      }
      return result
    } catch (error) {
      lastError = error
      if (!isRetryable(error)) throw error
    }
  }
  throw lastError instanceof Error ? lastError : new UploadError('The storage service could not be reached')
}

export function uploadJson(value: unknown, name = 'metadata.json') {
  const blob = new Blob([JSON.stringify(value)], { type: 'application/json' })
  return uploadFile(blob, name, 'metadata')
}

export async function uploadHealth(): Promise<StorageStatus> {
  await ensureStorage()
  let lastError = ''
  for (const base of bases()) {
    try {
      const response = await fetch(endpointFor(base, '/api/health'), { headers: { accept: 'application/json' } })
      const type = response.headers.get('content-type') ?? ''
      if (!response.ok || !type.includes('application/json')) {
        lastError = `HTTP ${response.status}`
        continue
      }
      const json: any = await response.json()
      if (!json?.ok) {
        lastError = 'Service reported a problem'
        continue
      }
      return {
        ok: true,
        endpoint: base || 'same origin',
        storage: json.storage,
        maxUploadBytes: json.maxUploadBytes,
        pinning: json.pinning,
        objects: json.objects,
        bytes: json.bytes,
      }
    } catch (error: any) {
      lastError = error?.message ?? 'Network error'
    }
  }
  return { ok: false, endpoint: activeBase || 'same origin', error: lastError }
}

export async function apiUrl(path: string): Promise<string> {
  await ensureStorage()
  return endpointFor(activeBase, path)
}

const metadataCache = new Map<string, any>()
const inflight = new Map<string, Promise<any>>()

export async function fetchMetadata(cid?: string | null): Promise<any | null> {
  const key = normalizeCid(cid)
  if (!key) return null
  if (metadataCache.has(key)) return metadataCache.get(key)
  if (inflight.has(key)) return inflight.get(key)
  const task = (async () => {
    try {
      const res = await fetch(gatewayUrl(key), { headers: { accept: 'application/json' } })
      if (!res.ok) throw new Error(`Gateway responded ${res.status}`)
      const json = await res.json()
      const safe = {
        schema: typeof json.schema === 'string' ? json.schema : 'assetpass/asset@2',
        name: typeof json.name === 'string' ? json.name : '',
        description: typeof json.description === 'string' ? json.description : '',
        reference: typeof json.reference === 'string' ? json.reference : '',
        external_url: typeof json.external_url === 'string' ? json.external_url : '',
        image: typeof json.image === 'string' ? json.image : '',
        category: json.category ?? null,
        assetType: json.assetType ?? json.asset_type ?? null,
        images: Array.isArray(json.images)
          ? json.images
              .filter((item: any) => item && typeof item.cid === 'string')
              .map((item: any, index: number) => ({
                cid: item.cid as string,
                role: item.role === 'main' ? 'main' : 'gallery',
                order: Number.isFinite(item.order) ? Number(item.order) : index,
                caption: typeof item.caption === 'string' ? item.caption : '',
              }))
          : [],
        attributes: Array.isArray(json.attributes)
          ? json.attributes
              .filter((item: any) => item && typeof item.trait_type === 'string')
              .map((item: any) => ({
                trait_type: String(item.trait_type),
                value: typeof item.value === 'number' ? item.value : String(item.value ?? ''),
                display_type: item.display_type,
              }))
          : [],
        properties: json.properties && typeof json.properties === 'object' ? json.properties : {},
        documents: Array.isArray(json.documents)
          ? json.documents.filter((item: any) => item && typeof item.cid === 'string')
          : [],
        createdAt: typeof json.createdAt === 'string' ? json.createdAt : '',
        network: typeof json.network === 'string' ? json.network : '',
        raw: json,
      }
      metadataCache.set(key, safe)
      return safe
    } catch {
      metadataCache.set(key, null)
      return null
    } finally {
      inflight.delete(key)
    }
  })()
  inflight.set(key, task)
  return task
}

export function mainImage(metadata: any): { cid: string; caption?: string } | null {
  if (!metadata) return null
  const images = Array.isArray(metadata.images) ? [...metadata.images] : []
  if (images.length) {
    images.sort((a: any, b: any) => a.order - b.order)
    return images.find((item: any) => item.role === 'main') ?? images[0]
  }
  if (metadata.image) return { cid: normalizeCid(metadata.image) }
  return null
}

export function galleryImages(metadata: any): Array<{ cid: string; role: string; order: number; caption?: string }> {
  if (!metadata) return []
  const images = Array.isArray(metadata.images) ? [...metadata.images] : []
  if (images.length === 0 && metadata.image) {
    return [{ cid: normalizeCid(metadata.image), role: 'main', order: 0 }]
  }
  return images.sort((a: any, b: any) => a.order - b.order)
}

export function invalidateMetadata(cid: string) {
  metadataCache.delete(normalizeCid(cid))
}
