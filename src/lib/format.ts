export function shortAddress(address?: string | null, size = 4): string {
  if (!address) return ''
  return `${address.slice(0, 2 + size)}...${address.slice(-size)}`
}

export function formatDate(value?: number | bigint | string | null): string {
  if (value === null || value === undefined || value === '') return '-'
  const ms = typeof value === 'string' ? Date.parse(value) : Number(value) * (Number(value) > 1e12 ? 1 : 1000)
  if (!Number.isFinite(ms) || ms <= 0) return '-'
  return new Date(ms).toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function fromNow(value?: number | bigint | string | null): string {
  if (value === null || value === undefined || value === '') return ''
  const ms = typeof value === 'string' ? Date.parse(value) : Number(value) * 1000
  if (!Number.isFinite(ms) || ms <= 0) return ''
  const diff = Date.now() - ms
  const abs = Math.abs(diff)
  const units: Array<[number, string]> = [
    [31_536_000_000, 'year'],
    [2_592_000_000, 'month'],
    [604_800_000, 'week'],
    [86_400_000, 'day'],
    [3_600_000, 'hour'],
    [60_000, 'minute'],
  ]
  for (const [span, label] of units) {
    if (abs >= span) {
      const count = Math.round(abs / span)
      return `${count} ${label}${count > 1 ? 's' : ''} ${diff > 0 ? 'ago' : 'from now'}`
    }
  }
  return 'just now'
}

export function formatNumber(value: number | string, maximumFractionDigits = 2): string {
  const numeric = typeof value === 'string' ? Number(value) : value
  if (!Number.isFinite(numeric)) return '-'
  return numeric.toLocaleString(undefined, { maximumFractionDigits })
}

export function formatAmount(value: number | string, maximumFractionDigits = 6): string {
  const numeric = typeof value === 'string' ? Number(value) : value
  if (!Number.isFinite(numeric)) return '-'
  if (numeric === 0) return '0'
  const digits = Math.abs(numeric) < 10 ** -maximumFractionDigits ? 18 : maximumFractionDigits
  return numeric.toLocaleString(undefined, { maximumFractionDigits: digits })
}

export function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '-'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

export function parseEtherInput(value: string): boolean {
  const trimmed = value.trim()
  return /^\d+(\.\d{1,18})?$/.test(trimmed) && Number(trimmed) > 0
}

export function titleCase(value: string): string {
  return value
    .replace(/[_-]+/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/\b\w/g, (character) => character.toUpperCase())
}
