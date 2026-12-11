import { Interface, getAddress, isAddress, verifyMessage } from 'ethers'

export interface ReviewEnv {
  ASSETS: { fetch: (request: Request) => Promise<Response> }
  STORE: { idFromName: (name: string) => unknown; get: (id: unknown) => { fetch: (request: Request) => Promise<Response> } }
}

export interface Submission {
  id: string
  created: number
  submitter: string
  owner: string
  reference: string
  name: string
  status: 'pending' | 'approved' | 'rejected'
  draft: Record<string, unknown>
  review?: {
    reviewer: string
    decision: 'approve' | 'reject'
    reason?: string
    txHash?: string
    assetId?: number
    at: number
  }
}

const MAX_DRAFT = 64 * 1024
const MAX_PENDING_PER_WALLET = 25
const SIGNATURE_WINDOW = 15 * 60 * 1000
const ADMIN_ROLE = '0x' + '00'.repeat(32)

const registryAbi = new Interface([
  'function isVerifier(address) view returns (bool)',
  'function hasRole(bytes32, address) view returns (bool)',
  'function ownerOfAsset(uint256) view returns (address)',
  'function isVerified(uint256) view returns (bool)',
  'function assetStatus(uint256) view returns (uint8)',
  'event AssetRegistered(uint256 indexed assetId, string assetRef, address indexed owner, address indexed verifier, string categoryId, string assetTypeId, string metadataCID, uint64 timestamp)',
])

export function submissionMessage(reference: string, name: string, digest: string, issued: string) {
  return `AssetPass submission\n\nReference: ${reference}\nName: ${name}\nDraft: ${digest}\nIssued: ${issued}`
}

export function reviewMessage(id: string, decision: string, detail: string, issued: string) {
  return `AssetPass review\n\nSubmission: ${id}\nDecision: ${decision}\n${decision === 'approve' ? 'Transaction' : 'Reason'}: ${detail}\nIssued: ${issued}`
}

export interface InsuranceRequest {
  id: string
  created: number
  requester: string
  assetId: number
  coverage: string
  premium: string
  durationDays: number
  details: string
  status: 'pending' | 'approved' | 'rejected'
  review?: {
    reviewer: string
    decision: 'approve' | 'reject'
    note?: string
    at: number
  }
}

export function insuranceRequestMessage(assetId: number, coverage: string, premium: string, durationDays: number, detailsDigest: string, issued: string) {
  return `AssetPass insurance request\n\nAsset: ${assetId}\nCoverage: ${coverage}\nPremium: ${premium}\nDays: ${durationDays}\nDetails: ${detailsDigest}\nIssued: ${issued}`
}

export function insuranceReviewMessage(id: string, decision: string, note: string, issued: string) {
  return `AssetPass insurance review\n\nRequest: ${id}\nDecision: ${decision}\nNote: ${note}\nIssued: ${issued}`
}

export async function sha256Hex(text: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

export function freshIssued(issued: string) {
  const at = Date.parse(issued)
  return Number.isFinite(at) && Math.abs(Date.now() - at) < SIGNATURE_WINDOW
}

function recover(message: string, signature: string): string | null {
  try {
    return getAddress(verifyMessage(message, signature))
  } catch {
    return null
  }
}

export interface Chain {
  rpcUrl: string
  registry: string
}

let chainCache: { value: Chain; at: number } | null = null

export async function chain(env: ReviewEnv, origin: string): Promise<Chain> {
  if (chainCache && Date.now() - chainCache.at < 5 * 60 * 1000) return chainCache.value
  const response = await env.ASSETS.fetch(new Request(new URL('/deployment.json', origin).toString()))
  const config: any = await response.json()
  const network = config.networks.find((item: any) => item.isDefault) ?? config.networks[0]
  const value = { rpcUrl: network.rpcUrl, registry: getAddress(network.contracts.AssetRegistry.address) }
  chainCache = { value, at: Date.now() }
  return value
}

async function rpc(url: string, method: string, params: unknown[]) {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  })
  const body: any = await response.json()
  if (body.error) throw new Error(body.error.message ?? 'RPC error')
  return body.result
}

export async function canAdmin(net: Chain, account: string) {
  const data = registryAbi.encodeFunctionData('hasRole', [ADMIN_ROLE, account])
  const result = await rpc(net.rpcUrl, 'eth_call', [{ to: net.registry, data }, 'latest'])
  return BigInt(result || '0x0') !== 0n
}

export async function canReview(net: Chain, account: string) {
  const call = async (data: string) => {
    const result = await rpc(net.rpcUrl, 'eth_call', [{ to: net.registry, data }, 'latest'])
    return BigInt(result || '0x0') !== 0n
  }
  const [verifier, admin] = await Promise.all([
    call(registryAbi.encodeFunctionData('isVerifier', [account])),
    call(registryAbi.encodeFunctionData('hasRole', [ADMIN_ROLE, account])),
  ])
  return verifier || admin
}

function store(env: ReviewEnv) {
  return env.STORE.get(env.STORE.idFromName('assetpass-blobs'))
}

async function storeCall(env: ReviewEnv, path: string, body?: unknown) {
  const response = await store(env).fetch(
    new Request(`https://store.internal${path}`, body === undefined ? undefined : { method: 'POST', body: JSON.stringify(body) }),
  )
  return response.json() as Promise<any>
}

function text(value: unknown, max: number) {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

type Reply = (body: unknown, status?: number) => Response

export function cancelMessage(id: string, issued: string) {
  return `AssetPass cancel\n\nSubmission: ${id}\nIssued: ${issued}`
}

export async function handleSubmissions(request: Request, env: ReviewEnv, reply: Reply, limited: (key: string) => boolean): Promise<Response> {
  const url = new URL(request.url)
  const parts = url.pathname.split('/').filter(Boolean)
  const ip =
    request.headers.get('cf-connecting-ip')?.trim() ||
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    ''

  if (parts.length === 2 && request.method === 'GET') {
    const status = url.searchParams.get('status') ?? 'pending'
    const submitter = url.searchParams.get('submitter') ?? ''
    if (submitter && !isAddress(submitter)) return reply({ error: 'Invalid wallet address.' }, 400)
    const list = await storeCall(env, `/sub/list?status=${encodeURIComponent(status)}&submitter=${submitter ? getAddress(submitter) : ''}`)
    return reply({ submissions: list })
  }

  if (parts.length === 3 && request.method === 'GET') {
    const item = await storeCall(env, `/sub/get?id=${encodeURIComponent(parts[2])}`)
    return item ? reply({ submission: item }) : reply({ error: 'Submission not found.' }, 404)
  }

  if (request.method === 'DELETE' && parts.length === 3) {
    const body: any = await request.json().catch(() => ({}))
    const at = text(body.issued, 40)
    if (!freshIssued(at)) return reply({ error: 'The signature has expired. Sign again.' }, 400)
    const current: Submission | null = await storeCall(env, `/sub/get?id=${encodeURIComponent(parts[2])}`)
    if (!current) return reply({ error: 'Submission not found.' }, 404)
    const declared = isAddress(body.submitter) ? getAddress(body.submitter) : ''
    const signer = recover(cancelMessage(parts[2], at), text(body.signature, 200))
    if (!signer || signer !== declared) return reply({ error: 'The wallet signature does not match.' }, 401)
    if (getAddress(current.submitter) !== declared) return reply({ error: 'Only the wallet that sent this submission can remove it.' }, 403)
    const result = await storeCall(env, '/sub/delete', { id: parts[2], submitter: declared })
    if (result.error) return reply({ error: result.error }, 409)
    return reply({ removed: parts[2] })
  }

  if (request.method !== 'POST') return reply({ error: 'Method not allowed.' }, 405)
  if (ip && limited(`sub:${ip}`)) return reply({ error: 'Too many requests. Try again in a few minutes.' }, 429)

  const raw = await request.text()
  if (raw.length > MAX_DRAFT + 4096) return reply({ error: 'The submission is too large.' }, 413)
  let body: any
  try {
    body = JSON.parse(raw)
  } catch {
    return reply({ error: 'Expected a JSON body.' }, 400)
  }
  const issued = text(body.issued, 40)
  if (!freshIssued(issued)) return reply({ error: 'The signature has expired. Sign again.' }, 400)

  if (parts.length === 2) {
    const draftJson = typeof body.draft === 'string' ? body.draft : ''
    if (!draftJson || draftJson.length > MAX_DRAFT) return reply({ error: 'The asset details are missing or too large.' }, 400)
    let draft: any
    try {
      draft = JSON.parse(draftJson)
    } catch {
      return reply({ error: 'The asset details are not valid JSON.' }, 400)
    }
    const reference = text(draft.reference, 64)
    const name = text(draft.name, 120)
    if (!reference || !name) return reply({ error: 'Reference and name are required.' }, 400)
    if (!text(draft.categoryId, 64) || !text(draft.assetTypeId, 64)) return reply({ error: 'Pick a category and a type.' }, 400)
    if (!Array.isArray(draft.images) || draft.images.length === 0) return reply({ error: 'Add at least one photo.' }, 400)

    const digest = await sha256Hex(draftJson)
    const declared = isAddress(body.submitter) ? getAddress(body.submitter) : ''
    const submitter = recover(submissionMessage(reference, name, digest, issued), text(body.signature, 200))
    if (!submitter || submitter !== declared) return reply({ error: 'The wallet signature does not match the submission.' }, 401)
    const owner = isAddress(draft.owner) ? getAddress(draft.owner) : submitter

    const result = await storeCall(env, '/sub/create', {
      id: crypto.randomUUID(),
      created: Date.now(),
      submitter,
      owner,
      reference,
      name,
      status: 'pending',
      draft: { ...draft, owner },
      maxPending: MAX_PENDING_PER_WALLET,
    })
    if (result.error) return reply({ error: result.error }, 409)
    return reply({ submission: result }, 201)
  }

  if (parts.length === 4 && parts[3] === 'review') {
    const id = parts[2]
    const current: Submission | null = await storeCall(env, `/sub/get?id=${encodeURIComponent(id)}`)
    if (!current) return reply({ error: 'Submission not found.' }, 404)
    if (current.status !== 'pending') return reply({ error: 'This submission has already been reviewed.' }, 409)

    const decision = body.decision === 'approve' ? 'approve' : body.decision === 'reject' ? 'reject' : ''
    if (!decision) return reply({ error: 'Unknown decision.' }, 400)
    const detail = decision === 'approve' ? text(body.txHash, 80) : text(body.reason, 500)
    if (!detail) return reply({ error: decision === 'approve' ? 'The transaction hash is missing.' : 'Write a short reason for the owner.' }, 400)

    const declaredReviewer = isAddress(body.reviewer) ? getAddress(body.reviewer) : ''
    const reviewer = recover(reviewMessage(id, decision, detail, issued), text(body.signature, 200))
    if (!reviewer || reviewer !== declaredReviewer) return reply({ error: 'The reviewer signature is not valid.' }, 401)

    let net: Chain
    try {
      net = await chain(env, url.origin)
      if (!(await canReview(net, reviewer))) return reply({ error: 'Only verifiers and administrators can review submissions.' }, 403)
    } catch {
      return reply({ error: 'The registry could not be reached. Try again shortly.' }, 503)
    }

    if (getAddress(current.submitter) === reviewer) {
      return reply({ error: 'An address cannot review the submission it sent. Ask another verifier.' }, 403)
    }

    const review: Submission['review'] = { reviewer, decision, at: Date.now() }
    if (decision === 'reject') {
      review.reason = detail
    } else {
      let receipt: any
      try {
        receipt = await rpc(net.rpcUrl, 'eth_getTransactionReceipt', [detail])
      } catch {
        return reply({ error: 'The registry could not be reached. Try again shortly.' }, 503)
      }
      if (!receipt || receipt.status !== '0x1') return reply({ error: 'The registration transaction was not found or failed.' }, 400)
      if (getAddress(receipt.from) !== reviewer) return reply({ error: 'The transaction was sent from a different account.' }, 400)
      const event = (receipt.logs ?? [])
        .filter((log: any) => getAddress(log.address) === net.registry)
        .map((log: any) => {
          try {
            return registryAbi.parseLog(log)
          } catch {
            return null
          }
        })
        .find((parsed: any) => parsed?.name === 'AssetRegistered')
      if (!event) return reply({ error: 'The transaction did not register an asset.' }, 400)
      const registeredRef = text(event.args?.assetRef ?? event.args?.[1], 64)
      const registeredOwner = isAddress(event.args?.owner ?? event.args?.[2]) ? getAddress(event.args?.owner ?? event.args?.[2]) : ''
      if (registeredRef && registeredRef !== current.reference) {
        return reply({ error: 'That transaction registered a different reference than this submission.' }, 400)
      }
      if (registeredOwner && current.owner && registeredOwner !== getAddress(current.owner)) {
        return reply({ error: 'That transaction registered the asset to a different owner.' }, 400)
      }
      review.txHash = detail
      review.assetId = Number(event.args.assetId)
    }

    const updated = await storeCall(env, '/sub/review', { id, status: decision === 'approve' ? 'approved' : 'rejected', review })
    if (updated.error) return reply({ error: updated.error }, 409)
    return reply({ submission: updated })
  }

  return reply({ error: 'Unknown endpoint.' }, 404)
}

export function submissionTable(sql: any) {
  sql.exec(
    'CREATE TABLE IF NOT EXISTS submissions (id TEXT PRIMARY KEY, created INTEGER NOT NULL, submitter TEXT NOT NULL, reference TEXT NOT NULL, status TEXT NOT NULL, body TEXT NOT NULL)',
  )
  sql.exec('CREATE INDEX IF NOT EXISTS submissions_status ON submissions (status, created)')
}

export function submissionStore(sql: any, url: URL, payload: any) {
  const read = (row: any): Submission => JSON.parse(row.body)
  if (url.pathname === '/sub/list') {
    const status = url.searchParams.get('status') ?? 'pending'
    const submitter = url.searchParams.get('submitter') ?? ''
    const rows = [...sql.exec('SELECT body FROM submissions ORDER BY created DESC LIMIT 500')].map(read)
    return rows.filter((item) => (status === 'all' || item.status === status) && (!submitter || item.submitter === submitter || item.owner === submitter))
  }
  if (url.pathname === '/sub/get') {
    const row = [...sql.exec('SELECT body FROM submissions WHERE id = ? LIMIT 1', url.searchParams.get('id') ?? '')][0]
    return row ? read(row) : null
  }
  if (url.pathname === '/sub/create') {
    const { maxPending, ...item } = payload as Submission & { maxPending: number }
    const clash = [...sql.exec("SELECT id FROM submissions WHERE status = 'pending' AND lower(reference) = lower(?) LIMIT 1", item.reference)][0]
    if (clash) return { error: 'This reference is already waiting for review.' }
    const pending = [...sql.exec("SELECT COUNT(*) AS n FROM submissions WHERE status = 'pending' AND submitter = ?", item.submitter)][0] as any
    if (Number(pending?.n ?? 0) >= maxPending) return { error: 'This wallet already has many assets waiting for review.' }
    sql.exec(
      'INSERT INTO submissions (id, created, submitter, reference, status, body) VALUES (?, ?, ?, ?, ?, ?)',
      item.id,
      item.created,
      item.submitter,
      item.reference,
      item.status,
      JSON.stringify(item),
    )
    return item
  }
  if (url.pathname === '/sub/delete') {
    const row = [...sql.exec('SELECT body FROM submissions WHERE id = ? LIMIT 1', payload.id)][0]
    if (!row) return { error: 'Submission not found.' }
    const item = read(row)
    if (item.submitter !== payload.submitter) return { error: 'Only the wallet that sent this submission can remove it.' }
    if (item.status !== 'pending') return { error: 'This submission has already been reviewed.' }
    sql.exec('DELETE FROM submissions WHERE id = ?', item.id)
    return { ok: true, id: item.id }
  }
  if (url.pathname === '/sub/review') {
    const row = [...sql.exec('SELECT body FROM submissions WHERE id = ? LIMIT 1', payload.id)][0]
    if (!row) return { error: 'Submission not found.' }
    const item = read(row)
    if (item.status !== 'pending') return { error: 'This submission has already been reviewed.' }
    const next: Submission = { ...item, status: payload.status, review: payload.review }
    sql.exec('UPDATE submissions SET status = ?, body = ? WHERE id = ?', next.status, JSON.stringify(next), next.id)
    return next
  }
  return { error: 'Unknown store route.' }
}

export function insuranceTable(sql: any) {
  sql.exec(
    'CREATE TABLE IF NOT EXISTS insurance_requests (id TEXT PRIMARY KEY, created INTEGER NOT NULL, requester TEXT NOT NULL, asset INTEGER NOT NULL, status TEXT NOT NULL, body TEXT NOT NULL)',
  )
  sql.exec('CREATE INDEX IF NOT EXISTS insurance_requests_status ON insurance_requests (status, created)')
  sql.exec('CREATE INDEX IF NOT EXISTS insurance_requests_asset ON insurance_requests (asset, status)')
}

export function insuranceStore(sql: any, url: URL, payload: any) {
  const read = (row: any): InsuranceRequest => JSON.parse(row.body)
  if (url.pathname === '/ins/list') {
    const status = url.searchParams.get('status') ?? 'pending'
    const requester = url.searchParams.get('requester') ?? ''
    const rows = [...sql.exec('SELECT body FROM insurance_requests ORDER BY created DESC LIMIT 500')].map(read)
    return rows.filter((item) => (status === 'all' || item.status === status) && (!requester || item.requester === requester))
  }
  if (url.pathname === '/ins/get') {
    const row = [...sql.exec('SELECT body FROM insurance_requests WHERE id = ? LIMIT 1', url.searchParams.get('id') ?? '')][0]
    return row ? read(row) : null
  }
  if (url.pathname === '/ins/create') {
    const item = payload as InsuranceRequest & { maxPending: number }
    const clash = [...sql.exec("SELECT id FROM insurance_requests WHERE status = 'pending' AND asset = ? LIMIT 1", item.assetId)][0]
    if (clash) return { error: 'This asset already has a cover request waiting for review.' }
    const pending = [...sql.exec("SELECT COUNT(*) AS n FROM insurance_requests WHERE status = 'pending' AND requester = ?", item.requester)][0] as any
    if (Number(pending?.n ?? 0) >= item.maxPending) return { error: 'This wallet already has many requests waiting for review.' }
    sql.exec(
      'INSERT INTO insurance_requests (id, created, requester, asset, status, body) VALUES (?, ?, ?, ?, ?, ?)',
      item.id,
      item.created,
      item.requester,
      item.assetId,
      item.status,
      JSON.stringify(item),
    )
    return item
  }
  if (url.pathname === '/ins/review') {
    const id = String(payload?.id ?? '')
    const row = [...sql.exec('SELECT body FROM insurance_requests WHERE id = ? LIMIT 1', id)][0]
    if (!row) return { error: 'Request not found.' }
    const current = read(row)
    if (current.status !== 'pending') return { error: 'This request has already been reviewed.' }
    const next: InsuranceRequest = {
      ...current,
      status: payload.status === 'approved' ? 'approved' : 'rejected',
      review: payload.review,
    }
    sql.exec('UPDATE insurance_requests SET status = ?, body = ? WHERE id = ?', next.status, JSON.stringify(next), id)
    return next
  }
  return { error: 'Unknown insurance request action.' }
}

async function assetFacts(net: Chain, assetId: number) {
  const read = async (fn: string, args: unknown[]) => {
    const data = registryAbi.encodeFunctionData(fn, args)
    const result = await rpc(net.rpcUrl, 'eth_call', [{ to: net.registry, data }, 'latest'])
    return registryAbi.decodeFunctionResult(fn, String(result))
  }
  const [owner, verified, status] = await Promise.all([
    read('ownerOfAsset', [assetId]),
    read('isVerified', [assetId]),
    read('assetStatus', [assetId]),
  ])
  return { owner: getAddress(String(owner[0])), verified: Boolean(verified[0]), status: Number(status[0]) }
}

export async function handleInsuranceRequests(request: Request, env: ReviewEnv, reply: Reply, limited: (key: string) => boolean): Promise<Response> {
  const url = new URL(request.url)
  const parts = url.pathname.split('/').filter(Boolean)
  const ip =
    request.headers.get('cf-connecting-ip')?.trim() ||
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    ''

  if (parts.length === 2 && request.method === 'GET') {
    const status = url.searchParams.get('status') ?? 'pending'
    const requester = url.searchParams.get('requester') ?? ''
    if (requester && !isAddress(requester)) return reply({ error: 'Invalid wallet address.' }, 400)
    const list = await storeCall(env, `/ins/list?status=${encodeURIComponent(status)}&requester=${requester ? getAddress(requester) : ''}`)
    return reply({ requests: list })
  }

  if (parts.length === 3 && request.method === 'GET') {
    const item = await storeCall(env, `/ins/get?id=${encodeURIComponent(parts[2])}`)
    return item ? reply({ request: item }) : reply({ error: 'Request not found.' }, 404)
  }

  if (request.method !== 'POST') return reply({ error: 'Method not allowed.' }, 405)
  if (ip && limited(`ins:${ip}`)) return reply({ error: 'Too many requests. Try again in a few minutes.' }, 429)

  const raw = await request.text()
  if (raw.length > 16 * 1024) return reply({ error: 'The request is too large.' }, 413)
  let body: any
  try {
    body = JSON.parse(raw)
  } catch {
    return reply({ error: 'Expected a JSON body.' }, 400)
  }
  const issued = text(body.issued, 40)
  if (!freshIssued(issued)) return reply({ error: 'The signature has expired. Sign again.' }, 400)

  if (parts.length === 2) {
    const assetId = Number(body.assetId)
    const coverage = text(body.coverage, 78)
    const premium = text(body.premium, 78)
    const durationDays = Number(body.durationDays)
    const details = text(body.details, 500)
    if (!Number.isInteger(assetId) || assetId <= 0) return reply({ error: 'Pick a registered asset.' }, 400)
    if (!/^\d+$/.test(coverage) || BigInt(coverage) <= 0n) return reply({ error: 'Coverage must be a positive amount.' }, 400)
    if (!/^\d+$/.test(premium) || BigInt(premium) <= 0n) return reply({ error: 'Premium must be a positive amount.' }, 400)
    if (!Number.isInteger(durationDays) || durationDays <= 0 || durationDays > 3650) return reply({ error: 'Term must be between 1 and 3650 days.' }, 400)

    const digest = await sha256Hex(details)
    const declared = isAddress(body.requester) ? getAddress(body.requester) : ''
    const requester = recover(insuranceRequestMessage(assetId, coverage, premium, durationDays, digest, issued), text(body.signature, 200))
    if (!requester || requester !== declared) return reply({ error: 'The wallet signature does not match the request.' }, 401)

    let net: Chain
    let facts: Awaited<ReturnType<typeof assetFacts>>
    try {
      net = await chain(env, url.origin)
      facts = await assetFacts(net, assetId)
    } catch {
      return reply({ error: 'The registry could not be reached. Try again shortly.' }, 503)
    }
    if (facts.owner !== requester) return reply({ error: 'Only the wallet that owns this asset can request cover.' }, 403)
    if (!facts.verified || facts.status !== 1) return reply({ error: 'This asset is not verified and active.' }, 400)

    const result = await storeCall(env, '/ins/create', {
      id: crypto.randomUUID(),
      created: Date.now(),
      requester,
      assetId,
      coverage,
      premium,
      durationDays,
      details,
      status: 'pending',
      maxPending: 10,
    })
    if (result.error) return reply({ error: result.error }, 409)
    return reply({ request: result }, 201)
  }

  if (parts.length === 4 && parts[3] === 'review') {
    const id = parts[2]
    const current: InsuranceRequest | null = await storeCall(env, `/ins/get?id=${encodeURIComponent(id)}`)
    if (!current) return reply({ error: 'Request not found.' }, 404)
    if (current.status !== 'pending') return reply({ error: 'This request has already been reviewed.' }, 409)

    const decision = body.decision === 'approve' ? 'approve' : body.decision === 'reject' ? 'reject' : ''
    if (!decision) return reply({ error: 'Unknown decision.' }, 400)
    const note = text(body.note, 500)
    if (decision === 'reject' && !note) return reply({ error: 'Write a short reason for the owner.' }, 400)

    const declaredReviewer = isAddress(body.reviewer) ? getAddress(body.reviewer) : ''
    const reviewer = recover(insuranceReviewMessage(id, decision, note, issued), text(body.signature, 200))
    if (!reviewer || reviewer !== declaredReviewer) return reply({ error: 'The reviewer signature is not valid.' }, 401)
    if (getAddress(current.requester) === reviewer) return reply({ error: 'An address cannot review the request it sent.' }, 403)

    let net: Chain
    try {
      net = await chain(env, url.origin)
      if (!(await canReview(net, reviewer))) return reply({ error: 'Only verifiers and administrators can review cover requests.' }, 403)
    } catch {
      return reply({ error: 'The registry could not be reached. Try again shortly.' }, 503)
    }

    const review: InsuranceRequest['review'] = { reviewer, decision, at: Date.now() }
    if (note) review.note = note
    const updated = await storeCall(env, '/ins/review', { id, status: decision === 'approve' ? 'approved' : 'rejected', review })
    if (updated.error) return reply({ error: updated.error }, 409)
    return reply({ request: updated })
  }

  return reply({ error: 'Unknown endpoint.' }, 404)
}
