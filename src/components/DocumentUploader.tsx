import { useRef, useState } from 'react'
import { newId } from '../lib/image'
import type { LocalDocument } from '../lib/upload'
import { formatBytes } from '../lib/format'
import { IconFile, IconTrash, IconUpload } from './icons'

const MAX_DOC_BYTES = 12 * 1024 * 1024
const MAX_DOCS = 6

export default function DocumentUploader({
  documents,
  onChange,
  disabled,
}: {
  documents: LocalDocument[]
  onChange: (documents: LocalDocument[]) => void
  disabled?: boolean
}) {
  const input = useRef<HTMLInputElement>(null)
  const [errors, setErrors] = useState<string[]>([])

  const add = (files: FileList | null) => {
    if (!files) return
    const issues: string[] = []
    const next = [...documents]
    for (const file of Array.from(files)) {
      if (next.length >= MAX_DOCS) {
        issues.push(`${file.name}: the limit is ${MAX_DOCS} documents per asset`)
        continue
      }
      if (file.size === 0) {
        issues.push(`${file.name}: the file is empty`)
        continue
      }
      if (file.size > MAX_DOC_BYTES) {
        issues.push(`${file.name}: the file is larger than ${MAX_DOC_BYTES / 1024 / 1024} MB`)
        continue
      }
      next.push({
        id: newId('doc'),
        name: file.name,
        size: file.size,
        file,
        status: 'ready',
        progress: 0,
      })
    }
    setErrors(issues)
    onChange(next)
  }

  return (
    <div className="stack">
      <div className="dropzone">
        <div className="flex between wrap" style={{ gap: 10 }}>
          <div>
            <strong>Supporting documents</strong>
            <p className="small muted" style={{ marginTop: 4 }}>
              Invoices, certificates, inspection reports or manuals. PDF, DOCX, XLSX, CSV or images up to 12 MB, {MAX_DOCS} files max
            </p>
          </div>
          <button type="button" className="btn btn-sm" onClick={() => input.current?.click()} disabled={disabled || documents.length >= MAX_DOCS}>
            <IconUpload size={14} /> Add documents
          </button>
        </div>
        <input
          ref={input}
          type="file"
          multiple
          hidden
          accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,image/*,application/pdf"
          onChange={(event) => {
            add(event.target.files)
            event.target.value = ''
          }}
        />
      </div>

      {errors.length > 0 ? (
        <div className="notice error">
          {errors.map((error) => (
            <div key={error}>{error}</div>
          ))}
        </div>
      ) : null}

      {documents.length > 0 ? (
        <div className="rows card flush">
          {documents.map((document) => (
            <div key={document.id} className="row">
              <div className="flex" style={{ minWidth: 0, gap: 10 }}>
                <IconFile size={16} />
                <div style={{ minWidth: 0 }}>
                  <div className="small" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {document.name}
                  </div>
                  <div className="small faint">
                    {formatBytes(document.size)}
                    {document.status === 'uploaded' ? ' · pinned' : document.status === 'uploading' ? ` · ${document.progress}%` : ''}
                    {document.status === 'error' ? ` · ${document.error}` : ''}
                  </div>
                </div>
              </div>
              <button
                type="button"
                className="copy-btn"
                onClick={() => onChange(documents.filter((item) => item.id !== document.id))}
                aria-label="Remove document"
                disabled={disabled}
              >
                <IconTrash size={13} />
              </button>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  )
}
