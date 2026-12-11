const ALPHABET = 'abcdefghijklmnopqrstuvwxyz234567'

export function base32(bytes: Uint8Array): string {
  let output = ''
  let buffer = 0
  let bits = 0
  for (const byte of bytes) {
    buffer = (buffer << 8) | byte
    bits += 8
    while (bits >= 5) {
      output += ALPHABET[(buffer >>> (bits - 5)) & 31]
      bits -= 5
    }
  }
  if (bits > 0) output += ALPHABET[(buffer << (5 - bits)) & 31]
  return output
}

export async function sha256(bytes: ArrayBuffer | Uint8Array): Promise<Uint8Array> {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  const digest = await crypto.subtle.digest('SHA-256', data)
  return new Uint8Array(digest)
}

// CIDv1, raw codec, sha2-256.
export function cidFromDigest(digest: Uint8Array): string {
  const prefixed = new Uint8Array(4 + digest.length)
  prefixed[0] = 0x01
  prefixed[1] = 0x55
  prefixed[2] = 0x12
  prefixed[3] = 0x20
  prefixed.set(digest, 4)
  return `b${base32(prefixed)}`
}

export function isCid(value: string): boolean {
  return /^b[a-z2-7]{20,120}$/.test(value)
}

export function hex(bytes: Uint8Array): string {
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}
