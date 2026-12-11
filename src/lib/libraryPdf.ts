import type { LibraryAsset, LibraryDocumentRef } from './library'

const PAGE_WIDTH = 595.28
const PAGE_HEIGHT = 841.89
const MARGIN = 56
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2

const INK = [0.07, 0.13, 0.12] as const
const MUTED = [0.35, 0.42, 0.41] as const
const ACCENT = [0.18, 0.49, 0.43] as const
const RULE = [0.85, 0.89, 0.88] as const

const REPLACEMENTS: Record<string, string> = {
  '\u2013': '-',
  '\u2014': '-',
  '\u2018': "'",
  '\u2019': "'",
  '\u201c': '"',
  '\u201d': '"',
  '\u2026': '...',
  '\u00b7': '-',
  '\u00b0': ' deg',
  '\u00b1': '+/-',
  '\u2030': ' per mille',
  '\u00a0': ' ',
}

function plain(value: string): string {
  let out = ''
  for (const char of value) {
    const code = char.codePointAt(0) ?? 32
    if (code < 32) {
      out += ' '
    } else if (code < 127) {
      out += char
    } else if (REPLACEMENTS[char]) {
      out += REPLACEMENTS[char]
    } else if (code < 256) {
      out += char
    } else {
      out += ' '
    }
  }
  return out.replace(/\s+/g, ' ').trim()
}

function escapeText(value: string): string {
  return plain(value).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')
}

function widthFactor(bold: boolean): number {
  return bold ? 0.56 : 0.52
}

function measure(value: string, size: number, bold = false): number {
  return value.length * size * widthFactor(bold)
}

function wrap(value: string, size: number, maxWidth: number, bold = false): string[] {
  const words = plain(value).split(' ').filter(Boolean)
  const lines: string[] = []
  let line = ''
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word
    if (measure(candidate, size, bold) > maxWidth && line) {
      lines.push(line)
      line = word
    } else {
      line = candidate
    }
  }
  if (line) lines.push(line)
  return lines.length > 0 ? lines : ['']
}

class PdfCanvas {
  private ops: string[] = []

  color(rgb: readonly number[]) {
    this.ops.push(`${rgb.map((part) => part.toFixed(3)).join(' ')} rg`)
  }

  move(x: number, y: number) {
    this.ops.push(`1 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)} Tm`)
  }

  font(name: 'F1' | 'F2', size: number) {
    this.ops.push(`/${name} ${size.toFixed(2)} Tf`)
  }

  text(value: string, x: number, y: number, size: number, options?: { bold?: boolean; color?: readonly number[] }) {
    if (!plain(value)) return
    this.color(options?.color ?? INK)
    this.font(options?.bold ? 'F2' : 'F1', size)
    this.move(x, y)
    this.ops.push(`(${escapeText(value)}) Tj`)
  }

  rule(x: number, y: number, width: number) {
    this.color(RULE)
    this.ops.push(`${x.toFixed(2)} ${y.toFixed(2)} ${width.toFixed(2)} 0.72 re f`)
  }

  fill(x: number, y: number, width: number, height: number, rgb: readonly number[]) {
    this.color(rgb)
    this.ops.push(`${x.toFixed(2)} ${y.toFixed(2)} ${width.toFixed(2)} ${height.toFixed(2)} re f`)
  }

  stream(): string {
    return this.ops.join('\n')
  }
}

function buildPdf(content: string): Blob {
  const objects: string[] = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_WIDTH.toFixed(2)} ${PAGE_HEIGHT.toFixed(2)}] /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> /Contents 4 0 R >>`,
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
  ]

  let body = '%PDF-1.4\n'
  const offsets: number[] = []
  objects.forEach((object, index) => {
    offsets.push(body.length)
    body += `${index + 1} 0 obj\n${object}\nendobj\n`
  })
  const startxref = body.length
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  for (const offset of offsets) {
    body += `${String(offset).padStart(10, '0')} 00000 n \n`
  }
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${startxref}\n%%EOF\n`
  return new Blob([body], { type: 'application/pdf' })
}

export function buildLibraryDocumentPdf(asset: LibraryAsset, document: LibraryDocumentRef): Blob {
  const canvas = new PdfCanvas()
  let y = PAGE_HEIGHT - MARGIN

  canvas.fill(0, PAGE_HEIGHT - 10, PAGE_WIDTH, 10, ACCENT)
  canvas.text('ASSETPASS  ·  TESTING LIBRARY RECORD', MARGIN, y, 8, { color: MUTED })
  y -= 30

  for (const line of wrap(document.name, 21, CONTENT_WIDTH, true)) {
    canvas.text(line, MARGIN, y, 21, { bold: true })
    y -= 25
  }

  canvas.text(`${asset.name}  ·  ${asset.reference}`, MARGIN, y, 10.5, { color: MUTED })
  y -= 10
  canvas.rule(MARGIN, y, CONTENT_WIDTH)
  y -= 26

  const body = document.body || document.summary
  if (body) {
    for (const line of wrap(body, 10.5, CONTENT_WIDTH)) {
      canvas.text(line, MARGIN, y, 10.5, { color: INK })
      y -= 15
    }
    y -= 8
  }

  const meta: Array<[string, string]> = [
    ['Reference', asset.reference],
    ['Serial / identifier', asset.serialNumber],
    ['Inspection', `${asset.inspection.date} · ${asset.inspection.body}`],
    ['Kind', document.kind],
  ]
  canvas.text('Record', MARGIN, y, 11, { bold: true, color: ACCENT })
  y -= 18
  for (const [label, value] of meta) {
    canvas.text(label, MARGIN, y, 9.5, { color: MUTED })
    canvas.text(value, MARGIN + 150, y, 9.5)
    y -= 14
  }

  for (const [heading, rows] of document.sections ?? []) {
    y -= 16
    canvas.text(heading, MARGIN, y, 11, { bold: true, color: ACCENT })
    y -= 16
    for (const [label, value] of rows) {
      const values = wrap(value, 9.5, CONTENT_WIDTH - 160)
      canvas.text(label, MARGIN, y, 9.5, { color: MUTED })
      canvas.text(values[0], MARGIN + 160, y, 9.5)
      y -= 14
      for (const extra of values.slice(1)) {
        canvas.text(extra, MARGIN + 160, y, 9.5)
        y -= 14
      }
      if (y < MARGIN + 40) break
    }
    if (y < MARGIN + 40) break
  }

  canvas.rule(MARGIN, MARGIN - 14, CONTENT_WIDTH)
  canvas.text(`Issued ${asset.inspection.date}  ·  ${asset.reference}  ·  no personal data`, MARGIN, MARGIN - 28, 8, { color: MUTED })

  return buildPdf(canvas.stream())
}
