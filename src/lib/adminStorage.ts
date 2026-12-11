import type { Signer } from 'ethers'
import { apiUrl, normalizeCid } from './ipfs'

async function sha256Hex(text: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

export function cleanCids(values: Array<string | null | undefined>): string[] {
  const seen = new Set<string>()
  for (const value of values) {
    const cid = normalizeCid(value)
    if (!cid || cid.length < 10 || !/^[a-zA-Z0-9]+$/.test(cid)) continue
    seen.add(cid)
  }
  return [...seen]
}

export async function purgeStoredFiles(signer: Signer, values: Array<string | null | undefined>) {
  const cids = cleanCids(values)
  if (cids.length === 0) return { purged: 0, failed: [] as string[], requested: 0 }
  const issued = new Date().toISOString()
  const digest = await sha256Hex([...cids].sort().join('\n'))
  const message = `AssetPass purge\n\nCIDs: ${digest}\nCount: ${cids.length}\nIssued: ${issued}`
  const signature = await signer.signMessage(message)
  const account = await signer.getAddress()
  const response = await fetch(await apiUrl('/api/admin/purge'), {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ cids, issued, signature, account }),
  })
  const body: any = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(body?.error ?? `Storage cleanup failed (${response.status})`)
  return body as { purged: number; failed: string[]; requested: number }
}
