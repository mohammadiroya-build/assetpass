import type { Signer } from 'ethers'
import { apiUrl } from './ipfs'
import type { DocumentEntry, ImageEntry, InspectionInput, SpecEntry } from './metadata'

export const REVIEW_NOTE = 'Every asset is checked by hand, so verification can take a few hours'

export interface Draft {
  reference: string
  name: string
  description: string
  externalUrl: string
  categoryId: string
  assetTypeId: string
  owner: string
  manufacturer: string
  model: string
  serialNumber: string
  year: string
  condition: string
  country: string
  city: string
  images: ImageEntry[]
  documents: DocumentEntry[]
  specs: SpecEntry[]
  inspection?: InspectionInput
}

export interface Submission {
  id: string
  created: number
  submitter: string
  owner: string
  reference: string
  name: string
  status: 'pending' | 'approved' | 'rejected'
  draft: Draft
  review?: {
    reviewer: string
    decision: 'approve' | 'reject'
    reason?: string
    txHash?: string
    assetId?: number
    at: number
  }
}

async function sha256Hex(text: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(await apiUrl(`/api/submissions${path}`), {
    ...init,
    headers: { 'content-type': 'application/json', accept: 'application/json' },
  })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(body?.error ?? `Request failed (${response.status})`)
  return body as T
}

export async function listSubmissions(status: 'pending' | 'approved' | 'rejected' | 'all', submitter?: string) {
  const query = new URLSearchParams({ status })
  if (submitter) query.set('submitter', submitter)
  const body = await call<{ submissions: Submission[] }>(`?${query}`)
  return body.submissions
}

export async function submitForReview(signer: Signer, draft: Draft) {
  const json = JSON.stringify(draft)
  const issued = new Date().toISOString()
  const message = `AssetPass submission\n\nReference: ${draft.reference.trim()}\nName: ${draft.name.trim()}\nDraft: ${await sha256Hex(json)}\nIssued: ${issued}`
  const signature = await signer.signMessage(message)
  const submitter = await signer.getAddress()
  const body = await call<{ submission: Submission }>('', { method: 'POST', body: JSON.stringify({ draft: json, issued, signature, submitter }) })
  return body.submission
}

export async function cancelSubmission(signer: Signer, id: string) {
  const issued = new Date().toISOString()
  const signature = await signer.signMessage(`AssetPass cancel\n\nSubmission: ${id}\nIssued: ${issued}`)
  const submitter = await signer.getAddress()
  return call<{ removed: string }>(`/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    body: JSON.stringify({ issued, signature, submitter }),
  })
}

export async function sendReview(signer: Signer, id: string, decision: 'approve' | 'reject', detail: string) {
  const issued = new Date().toISOString()
  const message = `AssetPass review\n\nSubmission: ${id}\nDecision: ${decision}\n${decision === 'approve' ? 'Transaction' : 'Reason'}: ${detail}\nIssued: ${issued}`
  const signature = await signer.signMessage(message)
  const reviewer = await signer.getAddress()
  const payload = { decision, issued, signature, reviewer, ...(decision === 'approve' ? { txHash: detail } : { reason: detail }) }
  const body = await call<{ submission: Submission }>(`/${encodeURIComponent(id)}/review`, { method: 'POST', body: JSON.stringify(payload) })
  return body.submission
}
