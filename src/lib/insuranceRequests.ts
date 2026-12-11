import type { Signer } from 'ethers'
import { apiUrl } from './ipfs'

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

async function sha256Hex(text: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(await apiUrl(`/api/insurance-requests${path}`), {
    ...init,
    headers: { 'content-type': 'application/json', accept: 'application/json' },
  })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(body?.error ?? `Request failed (${response.status})`)
  return body as T
}

export async function listInsuranceRequests(status: 'pending' | 'approved' | 'rejected' | 'all', requester?: string) {
  const query = new URLSearchParams({ status })
  if (requester) query.set('requester', requester)
  const body = await call<{ requests: InsuranceRequest[] }>(`?${query}`)
  return body.requests
}

export interface InsuranceRequestInput {
  assetId: number
  coverage: string
  premium: string
  durationDays: number
  details: string
}

export async function submitInsuranceRequest(signer: Signer, input: InsuranceRequestInput) {
  const issued = new Date().toISOString()
  const digest = await sha256Hex(input.details.trim())
  const message = `AssetPass insurance request\n\nAsset: ${input.assetId}\nCoverage: ${input.coverage}\nPremium: ${input.premium}\nDays: ${input.durationDays}\nDetails: ${digest}\nIssued: ${issued}`
  const signature = await signer.signMessage(message)
  const requester = await signer.getAddress()
  const body = await call<{ request: InsuranceRequest }>('', {
    method: 'POST',
    body: JSON.stringify({
      assetId: input.assetId,
      coverage: input.coverage,
      premium: input.premium,
      durationDays: input.durationDays,
      details: input.details.trim(),
      issued,
      signature,
      requester,
    }),
  })
  return body.request
}

export async function reviewInsuranceRequest(signer: Signer, id: string, decision: 'approve' | 'reject', note: string) {
  const issued = new Date().toISOString()
  const message = `AssetPass insurance review\n\nRequest: ${id}\nDecision: ${decision}\nNote: ${note.trim()}\nIssued: ${issued}`
  const signature = await signer.signMessage(message)
  const reviewer = await signer.getAddress()
  const body = await call<{ request: InsuranceRequest }>(`/${encodeURIComponent(id)}/review`, {
    method: 'POST',
    body: JSON.stringify({ decision, note: note.trim(), issued, signature, reviewer }),
  })
  return body.request
}

