import {
  libraryReferences,
  loadLibraryAsset,
  saveLibraryRecord,
  type LibraryAsset,
  type LibraryDocumentRef,
} from './library'

function randomInt(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min
}

function randomDigits(length: number): string {
  let out = ''
  for (let index = 0; index < length; index += 1) out += String(randomInt(0, 9))
  return out
}

function randomToken(length = 4): string {
  return Math.random().toString(36).slice(2, 2 + length)
}

function freshReference(reference: string, taken: Set<string>): string {
  const match = /^(.*?)(\d{3,5})$/.exec(reference)
  if (!match) return reference
  const prefix = match[1]
  const digits = match[2]
  const firstSignificant = Math.max(0, digits.search(/[1-9]/))
  for (let attempt = 0; attempt < 40; attempt += 1) {
    let next = ''
    for (let index = 0; index < digits.length; index += 1) {
      if (index < firstSignificant) next += '0'
      else if (index === firstSignificant) next += String(randomInt(1, 9))
      else next += String(randomInt(0, 9))
    }
    const candidate = `${prefix}${next}`
    if (candidate !== reference && !taken.has(candidate)) return candidate
  }
  return reference
}

function serialSuffix(serial: string): string {
  return /(\d+)$/.exec(serial)?.[1] ?? ''
}

function freshSerial(serial: string): string {
  const digits = serialSuffix(serial)
  if (digits.length < 4) return serial ? `${serial}-${randomDigits(4)}` : randomDigits(4)
  const zeros = /^0*/.exec(digits)?.[0].length ?? 0
  let next = digits.slice(0, zeros)
  for (let index = zeros; index < digits.length; index += 1) {
    next += String(index === zeros ? randomInt(1, 9) : randomInt(0, 9))
  }
  if (next === digits) next = `${next.slice(0, -1)}${(Number(next.slice(-1)) + 1) % 10}`
  return `${serial.slice(0, serial.length - digits.length)}${next}`
}

const DAY_MS = 86_400_000

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const MONTH_PATTERN = /\b(?:(\d{1,2}) )?(January|February|March|April|May|June|July|August|September|October|November|December) (20\d{2})\b/g

function isoDay(date: Date): string {
  return date.toISOString().slice(0, 10)
}

/** Moves recent dates by the same number of days so the record stays in order. */
function shiftDates(value: string, days: number, today: string): string {
  const shiftedIso = value.replace(/\b(20\d{2})-(\d{2})(?:-(\d{2}))?\b/g, (whole, year, month, day) => {
    const start = `${year}-${month}-${day ?? '01'}`
    if (Number(year) < 2026 || start > today) return whole
    const date = new Date(`${start}T00:00:00Z`)
    if (Number.isNaN(date.getTime())) return whole
    const shifted = isoDay(new Date(date.getTime() + days * DAY_MS))
    return day ? shifted : shifted.slice(0, 7)
  })
  return shiftedIso.replace(MONTH_PATTERN, (whole, day, month, year) => {
    const monthIndex = MONTHS.indexOf(month)
    const start = new Date(Date.UTC(Number(year), monthIndex, day ? Number(day) : 1))
    if (Number(year) < 2026 || isoDay(start) > today) return whole
    const shifted = new Date(start.getTime() + days * DAY_MS)
    const label = `${MONTHS[shifted.getUTCMonth()]} ${shifted.getUTCFullYear()}`
    return day ? `${shifted.getUTCDate()} ${label}` : label
  })
}

interface RefreshKeys {
  reference: string
  nextReference: string
  serial: string
  nextSerial: string
  suffix: string
  nextSuffix: string
  days: number
  today: string
}

function refreshText(value: string, keys: RefreshKeys): string {
  let next = value
  if (keys.reference && next.includes(keys.reference)) next = next.split(keys.reference).join(keys.nextReference)
  if (keys.serial && next.includes(keys.serial)) next = next.split(keys.serial).join(keys.nextSerial)
  if (
    keys.suffix &&
    keys.nextSuffix &&
    keys.suffix !== keys.nextSuffix &&
    /^[A-Z0-9]+(?:-[A-Z0-9]+)*$/.test(next) &&
    next.endsWith(`-${keys.suffix}`)
  ) {
    next = `${next.slice(0, next.length - keys.suffix.length)}${keys.nextSuffix}`
  }
  return shiftDates(next, keys.days, keys.today)
}

function refreshDocument(document: LibraryDocumentRef, keys: RefreshKeys): LibraryDocumentRef {
  const sections = document.sections
    ? (document.sections.map(([heading, rows]) => [
        refreshText(heading, keys),
        rows.map(([label, value]) => [refreshText(label, keys), refreshText(value, keys)]),
      ]) as Array<[string, Array<[string, string]>]>)
    : undefined
  return {
    ...document,
    summary: refreshText(document.summary, keys),
    body: document.body ? refreshText(document.body, keys) : document.body,
    sections,
  }
}

/**
 * Rebuilds a sample record with a new reference, serial number, inspection date and matching
 * paperwork, then keeps it as the record the library serves for that slot. The source record is
 * passed in already, so nothing has to be fetched before the new record exists.
 */
export function rebuildLibraryRecordFrom(base: LibraryAsset, slot?: string): LibraryAsset {
  const today = isoDay(new Date())
  const taken = new Set(libraryReferences())
  taken.add(base.reference)

  const reference = freshReference(base.reference, taken)
  const serial = freshSerial(base.serialNumber)
  const suffix = serialSuffix(base.serialNumber)
  const nextSuffix = serialSuffix(serial)
  const keys: RefreshKeys = {
    reference: base.reference,
    nextReference: reference,
    serial: base.serialNumber,
    nextSerial: serial,
    suffix,
    nextSuffix,
    days: -randomInt(5, 28),
    today,
  }

  const photos = base.images
  const source = base.source ?? base.slug
  const record: LibraryAsset = {
    ...base,
    slug: `${source}-${randomToken()}`,
    source,
    slot: slot ?? base.slot ?? source,
    generated: true,
    reference,
    serialNumber: serial,
    tagline: refreshText(base.tagline, keys),
    description: refreshText(base.description, keys),
    highlights: base.highlights.map((item) => refreshText(item, keys)),
    images: photos.map((image) => ({
      ...image,
      caption: image.caption ? refreshText(image.caption, keys) : image.caption,
    })),
    cover: `${source}/${photos[0]?.file ?? ''}`,
    specsDetail: base.specsDetail.map((spec) => ({ ...spec, value: refreshText(spec.value, keys) })),
    inspection: {
      ...base.inspection,
      date: shiftDates(base.inspection.date, keys.days, today),
      note: refreshText(base.inspection.note, keys),
    },
    documents: base.documents.map((document) => refreshDocument(document, keys)),
    publishedAt: today,
  }
  record.photoCount = record.images.length
  record.documentCount = record.documents.length
  record.specCount = record.specsDetail.length

  saveLibraryRecord(record)
  return record
}
