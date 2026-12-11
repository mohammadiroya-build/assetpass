import { getAddress, isAddress, verifyMessage } from 'ethers'
import { cidFromDigest, hex, isCid, sha256 } from './cid'
import { canAdmin, chain, freshIssued, handleInsuranceRequests, handleSubmissions, insuranceStore, insuranceTable, sha256Hex, submissionStore, submissionTable } from './review'

export interface Env {
  ASSETS: { fetch: (request: Request) => Promise<Response> }
  STORE: { idFromName: (name: string) => unknown; get: (id: unknown) => { fetch: (request: Request) => Promise<Response> } }
  MAX_UPLOAD_BYTES?: string
  ALLOWED_ORIGINS?: string
  RATE_LIMIT_UPLOADS?: string
  RATE_LIMIT_SUBMISSIONS?: string
}

const DEFAULT_MAX = 12 * 1024 * 1024
const MIME: Record<string, string[]> = {
  image: ['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'image/gif', 'image/svg+xml'],
  document: [
    'application/pdf',
    'application/json',
    'text/plain',
    'text/csv',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'image/jpeg',
    'image/png',
    'image/webp',
  ],
  metadata: ['application/json', 'text/plain', 'application/octet-stream'],
}

function json(body: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...extra,
    },
  })
}

function allowedOrigins(env: Env): string[] {
  return (env.ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)
}

function corsHeaders(request: Request, env: Env): Record<string, string> {
  const origin = request.headers.get('origin')
  const allowed = allowedOrigins(env)
  if (!origin) return {}
  if (allowed.length === 0 || allowed.includes('*') || allowed.includes(origin)) {
    return {
      'access-control-allow-origin': allowed.length === 0 || allowed.includes('*') ? '*' : origin,
      'access-control-allow-methods': 'GET, POST, OPTIONS',
      'access-control-allow-headers': 'content-type, accept',
      'access-control-max-age': '86400',
      vary: 'origin',
    }
  }
  return { vary: 'origin' }
}

interface Bucket {
  count: number
  reset: number
}
const buckets = new Map<string, Bucket>()

function clientKey(request: Request): string {
  const direct = request.headers.get('cf-connecting-ip')?.trim()
  if (direct) return direct
  const forwarded = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
  return forwarded ?? ''
}

function rateLimited(key: string, limit = 600, windowMs = 10 * 60 * 1000): boolean {
  const now = Date.now()
  if (buckets.size > 5000) {
    for (const [entry, value] of buckets) if (value.reset < now) buckets.delete(entry)
  }
  const bucket = buckets.get(key)
  if (!bucket || bucket.reset < now) {
    buckets.set(key, { count: 1, reset: now + windowMs })
    return false
  }
  bucket.count += 1
  return bucket.count > limit
}

function store(env: Env) {
  return env.STORE.get(env.STORE.idFromName('assetpass-blobs'))
}

async function readStats(env: Env) {
  try {
    const response = await store(env).fetch(new Request('https://store.internal/stats'))
    if (!response.ok) return { objects: 0, bytes: 0 }
    return (await response.json()) as { objects: number; bytes: number }
  } catch {
    return { objects: 0, bytes: 0 }
  }
}

function looksLikeImage(bytes: Uint8Array): boolean {
  if (bytes.length < 12) return false
  const first = bytes[0]
  if (first === 0x89 || first === 0x47 || first === 0x52 || first === 0x3c || first === 0x42 || first === 0xff || first === 0xef) return true
  const ascii = String.fromCharCode(...bytes.subarray(0, 64)).trimStart()
  if (ascii.startsWith('<')) return true
  return String.fromCharCode(...bytes.subarray(4, 8)) === 'ftyp'
}

async function handleUpload(request: Request, env: Env): Promise<Response> {
  const cors = corsHeaders(request, env)
  const fail = (error: string, status: number, detail?: string) => json(detail ? { error, detail } : { error }, status, cors)
  const max = Number(env.MAX_UPLOAD_BYTES ?? DEFAULT_MAX) || DEFAULT_MAX
  const limit = Number(env.RATE_LIMIT_UPLOADS ?? 0) || 600
  const key = clientKey(request)
  if (key && rateLimited(`up:${key}`, limit)) {
    return json(
      { error: 'Too many uploads from this address. Try again in a few minutes.' },
      429,
      { ...cors, 'retry-after': '300' },
    )
  }

  const declared = Number(request.headers.get('content-length') ?? 0)
  if (declared && declared > max * 1.05 + 4096) return fail(`Payload exceeds the ${Math.round(max / 1048576)} MB limit.`, 413)

  let form: FormData
  try {
    form = await request.formData()
  } catch {
    return fail('Expected a multipart form upload.', 400)
  }

  const file = form.get('file')
  if (!file || typeof file === 'string') return fail('No file was included in the request.', 400)

  const kindRaw = String(form.get('kind') ?? 'document').toLowerCase()
  const kind = kindRaw === 'image' || kindRaw === 'metadata' ? kindRaw : 'document'
  const type = (file as File).type || (kind === 'metadata' ? 'application/json' : 'application/octet-stream')
  const size = (file as File).size
  if (size === 0) return fail('The file is empty.', 400)
  if (size > max) return fail(`The file exceeds the ${Math.round(max / 1048576)} MB limit.`, 413)
  if (!MIME[kind].includes(type)) return fail(`Unsupported content type ${type} for ${kind} uploads.`, 415)

  const bytes = new Uint8Array(await (file as File).arrayBuffer())
  if (kind === 'image' && !looksLikeImage(bytes)) {
    return fail('The image data does not look like a supported image format.', 415)
  }
  if (kind === 'metadata' || type === 'application/json') {
    try {
      const parsed = JSON.parse(new TextDecoder().decode(bytes))
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return fail('Metadata must be a JSON object.', 422)
    } catch {
      return fail('Metadata is not valid JSON.', 422)
    }
  }

  const digest = await sha256(bytes)
  const cid = cidFromDigest(digest)

  let put: Response
  try {
    const existing = await store(env).fetch(
      new Request(`https://store.internal/object?cid=${cid}`, { method: 'HEAD' }),
    )
    if (existing.ok) {
      return json({ cid, uri: `ipfs://${cid}`, size, sha256: hex(digest), type, kind, deduplicated: true }, 200, cors)
    }
    put = await store(env).fetch(
      new Request(`https://store.internal/object?cid=${cid}`, {
        method: 'POST',
        headers: { 'content-type': type, 'x-kind': kind },
        body: bytes,
      }),
    )
  } catch (error: any) {
    return fail('Storage is temporarily unavailable. Try again in a moment.', 503, String(error?.message ?? error))
  }
  if (!put.ok) return fail('Storage rejected the upload.', 502, await put.text())

  return json({ cid, uri: `ipfs://${cid}`, size, sha256: hex(digest), type, kind }, 201, cors)
}

async function handleGateway(request: Request, cid: string, env: Env): Promise<Response> {
  const plain = { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'access-control-allow-origin': '*' }
  if (!isCid(cid)) return new Response('Invalid content identifier', { status: 400, headers: plain })
  const method = request.method === 'HEAD' ? 'HEAD' : 'GET'
  const cache = caches.default
  const cacheKey = new Request(new URL(`/ipfs/${cid}`, request.url).toString(), { method: 'GET' })
  const cached = await cache.match(cacheKey)
  if (cached) {
    return new Response(method === 'HEAD' ? null : cached.body, { status: 200, headers: cached.headers })
  }
  let response: Response
  try {
    response = await store(env).fetch(new Request(`https://store.internal/object?cid=${cid}`, { method }))
  } catch {
    return new Response('Storage is temporarily unavailable', { status: 503, headers: plain })
  }
  if (!response.ok) {
    return new Response('Content not found on this gateway', { status: response.status === 404 ? 404 : 502, headers: plain })
  }
  const headers = new Headers(response.headers)
  headers.set('cache-control', 'public, max-age=31536000, immutable')
  headers.set('etag', `"${cid}"`)
  headers.set('x-content-cid', cid)
  headers.set('access-control-allow-origin', '*')
  headers.set('access-control-expose-headers', 'etag, x-content-cid')
  headers.set('x-content-type-options', 'nosniff')
  if (headers.get('content-type')?.startsWith('image/svg')) headers.set('content-security-policy', "default-src 'none'; style-src 'unsafe-inline'")
  const body = method === 'HEAD' ? null : response.body
  const outgoing = new Response(body, { status: 200, headers })
  if (method === 'GET') {
    const forCache = new Response(outgoing.clone().body, { status: 200, headers })
    try {
      await cache.put(cacheKey, forCache)
    } catch {
      // Cache writes are best effort; the response is still served.
    }
  }
  return outgoing
}


async function handlePurge(request: Request, env: Env): Promise<Response> {
  const cors = corsHeaders(request, env)
  const fail = (error: string, status: number) => json({ error }, status, cors)
  if (request.method !== 'POST') return fail('Use POST to purge assets.', 405)
  let body: any
  try {
    body = await request.json()
  } catch {
    return fail('Expected a JSON body.', 400)
  }
  const issued = typeof body?.issued === 'string' ? body.issued : ''
  if (!freshIssued(issued)) return fail('The signature has expired. Sign again.', 400)
  const declared = isAddress(body?.account) ? getAddress(body.account) : ''
  if (!declared) return fail('A wallet address is required.', 400)
  const raw = Array.isArray(body?.cids) ? body.cids : []
  const cids = [...new Set(raw.filter((cid: unknown): cid is string => typeof cid === 'string' && isCid(cid)))]
  if (cids.length === 0) return fail('No valid content identifiers were sent.', 400)
  if (cids.length > 200) return fail('Purge at most 200 files at a time.', 413)

  const digest = await sha256Hex([...cids].sort().join('\n'))
  const message = `AssetPass purge\n\nCIDs: ${digest}\nCount: ${cids.length}\nIssued: ${issued}`
  let signer = ''
  try {
    signer = getAddress(verifyMessage(message, String(body?.signature ?? '')))
  } catch {
    return fail('The wallet signature does not match.', 401)
  }
  if (signer !== declared) return fail('The wallet signature does not match.', 401)

  let net
  try {
    net = await chain(env, new URL(request.url).origin)
  } catch {
    return fail('The registry configuration could not be read.', 503)
  }
  try {
    if (!(await canAdmin(net, declared))) return fail('Only a registry administrator can remove stored files.', 403)
  } catch {
    return fail('The registry could not confirm the administrator role.', 503)
  }

  let purged = 0
  const failed: string[] = []
  for (const cid of cids) {
    try {
      const removed = await store(env).fetch(
        new Request(`https://store.internal/object?cid=${encodeURIComponent(cid)}`, { method: 'DELETE' }),
      )
      if (!removed.ok) {
        failed.push(cid)
        continue
      }
      purged += 1
    } catch {
      failed.push(cid)
      continue
    }
    try {
      await caches.default.delete(new Request(new URL(`/ipfs/${cid}`, request.url).toString(), { method: 'GET' }))
    } catch {
      // Edge cache entries expire on their own, so a failed delete is not fatal.
    }
  }

  return json({ purged, failed, requested: cids.length }, 200, cors)
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)

    if (request.method === 'OPTIONS' && (url.pathname.startsWith('/api/') || url.pathname.startsWith('/ipfs/'))) {
      return new Response(null, { status: 204, headers: corsHeaders(request, env) })
    }

    if (url.pathname === '/api/health') {
      const stats = await readStats(env)
      return json(
        {
          ok: true,
          service: 'assetpass-storage',
          storage: 'durable-object-sqlite',
          pinning: 'replicated-durable-object',
          maxUploadBytes: Number(env.MAX_UPLOAD_BYTES ?? DEFAULT_MAX) || DEFAULT_MAX,
          objects: stats.objects,
          bytes: stats.bytes,
        },
        200,
        corsHeaders(request, env),
      )
    }

    if (url.pathname === '/api/admin/purge') {
      try {
        return await handlePurge(request, env)
      } catch (error: any) {
        return json({ error: 'The purge could not be completed.', detail: String(error?.message ?? error) }, 500, corsHeaders(request, env))
      }
    }

    if (url.pathname === '/api/upload') {
      if (request.method !== 'POST') return json({ error: 'Use POST to upload.' }, 405, corsHeaders(request, env))
      try {
        return await handleUpload(request, env)
      } catch (error: any) {
        return json({ error: 'The upload could not be processed.', detail: String(error?.message ?? error) }, 500, corsHeaders(request, env))
      }
    }

    if (url.pathname.startsWith('/ipfs/')) {
      const cid = url.pathname.slice('/ipfs/'.length).split('/')[0]
      return handleGateway(request, cid, env)
    }

    if (url.pathname === '/api/insurance-requests' || url.pathname.startsWith('/api/insurance-requests/')) {
      const cors = corsHeaders(request, env)
      try {
        return await handleInsuranceRequests(request, env, (body, status = 200) => json(body, status, cors), (key) => rateLimited(key, Number(env.RATE_LIMIT_SUBMISSIONS ?? 0) || 180))
      } catch (error: any) {
        return json({ error: 'The request could not be processed.', detail: String(error?.message ?? error) }, 500, cors)
      }
    }

    if (url.pathname === '/api/submissions' || url.pathname.startsWith('/api/submissions/')) {
      const cors = corsHeaders(request, env)
      try {
        return await handleSubmissions(request, env, (body, status = 200) => json(body, status, cors), (key) => rateLimited(key, Number(env.RATE_LIMIT_SUBMISSIONS ?? 0) || 180))
      } catch (error: any) {
        return json({ error: 'The request could not be processed.', detail: String(error?.message ?? error) }, 500, cors)
      }
    }

    if (url.pathname.startsWith('/api/')) return json({ error: 'Unknown endpoint.' }, 404, corsHeaders(request, env))

    const response = await env.ASSETS.fetch(request)
    const isDocument = !/\.[a-z0-9]+$/i.test(url.pathname)
    if ((response.status === 404 || response.status === 307) && request.method === 'GET' && isDocument) {
      const index = await env.ASSETS.fetch(new Request(new URL('/', url), { headers: { accept: 'text/html' } }))
      if (index.ok) {
        const headers = new Headers(index.headers)
        headers.set('content-type', 'text/html; charset=utf-8')
        headers.set('cache-control', 'no-cache')
        return new Response(index.body, { status: 200, headers })
      }
    }
    const headers = new Headers(response.headers)
    headers.set('x-content-type-options', 'nosniff')
    headers.set('referrer-policy', 'strict-origin-when-cross-origin')
    headers.set('x-frame-options', 'SAMEORIGIN')
    headers.set('permissions-policy', 'camera=(self), microphone=(), geolocation=()')
    headers.set(
      'content-security-policy',
      "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self'; connect-src 'self' https: wss://*.walletconnect.com wss://*.walletconnect.org; frame-ancestors 'self'; base-uri 'self'; form-action 'self'",
    )
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
  },
}

interface ObjectRow {
  type: string
  size: number
  kind: string
  created: number
  parts: number
}

const PART_BYTES = 1024 * 1024

export class BlobStore {
  ctx: any
  sql: any

  constructor(ctx: any) {
    this.ctx = ctx
    this.sql = ctx.storage.sql
    this.sql.exec(
      'CREATE TABLE IF NOT EXISTS blobs (cid TEXT PRIMARY KEY, body BLOB NOT NULL, type TEXT NOT NULL, size INTEGER NOT NULL, kind TEXT NOT NULL, created INTEGER NOT NULL)',
    )
    this.sql.exec(
      'CREATE TABLE IF NOT EXISTS objects (cid TEXT PRIMARY KEY, type TEXT NOT NULL, size INTEGER NOT NULL, kind TEXT NOT NULL, created INTEGER NOT NULL, parts INTEGER NOT NULL)',
    )
    this.sql.exec('CREATE TABLE IF NOT EXISTS parts (cid TEXT NOT NULL, idx INTEGER NOT NULL, body BLOB NOT NULL, PRIMARY KEY (cid, idx))')
    submissionTable(this.sql)
    insuranceTable(this.sql)
  }

  private find(cid: string): ObjectRow | null {
    const current = [...this.sql.exec('SELECT type, size, kind, created, parts FROM objects WHERE cid = ? LIMIT 1', cid)][0] as ObjectRow | undefined
    if (current) return current
    const legacy = [...this.sql.exec('SELECT type, size, kind, created FROM blobs WHERE cid = ? LIMIT 1', cid)][0] as ObjectRow | undefined
    return legacy ? { ...legacy, parts: 0 } : null
  }

  private body(cid: string, row: ObjectRow): Uint8Array {
    if (row.parts === 0) {
      const legacy = [...this.sql.exec('SELECT body FROM blobs WHERE cid = ? LIMIT 1', cid)][0] as { body: ArrayBuffer }
      return new Uint8Array(legacy.body)
    }
    const out = new Uint8Array(row.size)
    let offset = 0
    for (const part of this.sql.exec('SELECT body FROM parts WHERE cid = ? ORDER BY idx', cid) as Iterable<{ body: ArrayBuffer }>) {
      const chunk = new Uint8Array(part.body)
      out.set(chunk, offset)
      offset += chunk.byteLength
    }
    return out
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url)
    if (url.pathname === '/stats') {
      const a = [...this.sql.exec('SELECT COUNT(*) AS objects, COALESCE(SUM(size), 0) AS bytes FROM objects')][0] as any
      const b = [...this.sql.exec('SELECT COUNT(*) AS objects, COALESCE(SUM(size), 0) AS bytes FROM blobs WHERE cid NOT IN (SELECT cid FROM objects)')][0] as any
      return json({ objects: Number(a?.objects ?? 0) + Number(b?.objects ?? 0), bytes: Number(a?.bytes ?? 0) + Number(b?.bytes ?? 0) })
    }
    if (url.pathname.startsWith('/sub/')) {
      const payload = request.method === 'POST' ? await request.json() : null
      return json(submissionStore(this.sql, url, payload))
    }
    if (url.pathname.startsWith('/ins/')) {
      const payload = request.method === 'POST' ? await request.json() : null
      return json(insuranceStore(this.sql, url, payload))
    }
    if (url.pathname !== '/object') return new Response('not found', { status: 404 })
    const cid = url.searchParams.get('cid') ?? ''
    if (!cid) return new Response('missing cid', { status: 400 })

    if (request.method === 'DELETE') {
      this.ctx.storage.transactionSync(() => {
        this.sql.exec('DELETE FROM parts WHERE cid = ?', cid)
        this.sql.exec('DELETE FROM objects WHERE cid = ?', cid)
        this.sql.exec('DELETE FROM blobs WHERE cid = ?', cid)
      })
      return json({ deleted: cid })
    }

    if (request.method === 'POST') {
      const body = new Uint8Array(await request.arrayBuffer())
      if (body.byteLength > 32 * 1024 * 1024) return new Response('too large', { status: 413 })
      if (this.find(cid)) return new Response('stored', { status: 201 })
      const parts = Math.max(1, Math.ceil(body.byteLength / PART_BYTES))
      const type = request.headers.get('content-type') ?? 'application/octet-stream'
      const kind = request.headers.get('x-kind') ?? 'document'
      this.ctx.storage.transactionSync(() => {
        this.sql.exec('DELETE FROM parts WHERE cid = ?', cid)
        for (let idx = 0; idx < parts; idx++) {
          this.sql.exec('INSERT INTO parts (cid, idx, body) VALUES (?, ?, ?)', cid, idx, body.slice(idx * PART_BYTES, (idx + 1) * PART_BYTES).buffer)
        }
        this.sql.exec(
          'INSERT OR REPLACE INTO objects (cid, type, size, kind, created, parts) VALUES (?, ?, ?, ?, ?, ?)',
          cid,
          type,
          body.byteLength,
          kind,
          Date.now(),
          parts,
        )
      })
      return new Response('stored', { status: 201 })
    }

    const row = this.find(cid)
    if (!row) return new Response('not found', { status: 404 })
    const headers = {
      'content-type': row.type,
      'content-length': String(row.size),
      'x-kind': row.kind,
      'x-created': String(row.created),
    }
    if (request.method === 'HEAD') return new Response(null, { status: 200, headers })
    return new Response(this.body(cid, row), { status: 200, headers })
  }
}
