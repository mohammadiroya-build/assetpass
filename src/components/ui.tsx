import { useEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { IconCheck, IconClose, IconCopy } from './icons'

export function Field({
  label,
  hint,
  error,
  required,
  children,
  className,
}: {
  label: string
  hint?: string
  error?: string
  required?: boolean
  children: ReactNode
  className?: string
}) {
  return (
    <div className={`field ${className ?? ''}`}>
      <label>
        <span>
          {label}
          {required ? <span style={{ color: 'var(--accent)' }}> *</span> : null}
        </span>
        {hint ? <span className="hint">{hint}</span> : null}
      </label>
      {children}
      {error ? <span className="hint" style={{ color: 'var(--danger)' }}>{error}</span> : null}
    </div>
  )
}

export function Modal({
  open,
  title,
  subtitle,
  onClose,
  children,
  footer,
  width = 720,
}: {
  open: boolean
  title: string
  subtitle?: string
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
  width?: number
}) {
  useEffect(() => {
    if (!open) return
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = previous
      window.removeEventListener('keydown', onKey)
    }
  }, [open, onClose])

  if (!open) return null
  return createPortal(
    <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className="modal" style={{ width: `min(100%, ${width}px)` }} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <div className="grow">
            <h2>{title}</h2>
            {subtitle ? <p>{subtitle}</p> : null}
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <IconClose size={16} />
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer ? <div className="modal-foot">{footer}</div> : null}
      </div>
    </div>,
    document.body,
  )
}

// Matches AssetRegistry.AssetStatus: 0 None, 1 Active, 2 Locked, 3 Revoked, 4 Archived.
export const ASSET_STATUS = ['None', 'Active', 'Locked', 'Revoked', 'Archived'] as const

export function StatusBadge({ status, verified }: { status: number; verified?: boolean }) {
  const label = ASSET_STATUS[status] ?? `Status ${status}`
  const tone = status === 1 ? 'ok' : status === 2 ? 'warn' : status === 3 ? 'bad' : 'neutral'
  return (
    <span className="flex wrap" style={{ gap: 6 }}>
      <span className={`badge ${tone}`}>{label}</span>
      {verified ? <span className="badge info">Verified</span> : null}
    </span>
  )
}

export function Pagination({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (page: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize))
  if (total <= pageSize) return null
  return (
    <div className="flex between" style={{ marginTop: 16, gap: 12 }}>
      <span className="small faint">
        Page {page + 1} of {pages}
      </span>
      <div className="flex" style={{ gap: 8 }}>
        <button type="button" className="btn btn-sm" onClick={() => onPage(page - 1)} disabled={page <= 0}>
          Previous
        </button>
        <button type="button" className="btn btn-sm" onClick={() => onPage(page + 1)} disabled={page + 1 >= pages}>
          Next
        </button>
      </div>
    </div>
  )
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: Array<{ id: T; label: string; count?: number }>; value: T; onChange: (value: T) => void }) {
  return (
    <div className="tabs" role="tablist">
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          aria-selected={value === tab.id}
          onClick={() => onChange(tab.id)}
        >
          {tab.label}
          {typeof tab.count === 'number' ? <span className="faint">{tab.count}</span> : null}
        </button>
      ))}
    </div>
  )
}

export function CopyValue({ value, display, mono = true, truncate = true }: { value: string; display?: string; mono?: boolean; truncate?: boolean }) {
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      setTimeout(() => setCopied(false), 1600)
    } catch {
      setCopied(false)
    }
  }
  return (
    <span className="copy-row">
      <span className={`val ${mono ? 'mono' : ''}`} style={{ minWidth: 0, ...(truncate ? {} : { whiteSpace: 'normal', overflowWrap: 'anywhere' }) }}>
        {display ?? value}
      </span>
      <button type="button" className="copy-btn" onClick={copy} aria-label="Copy to clipboard" title="Copy">
        {copied ? <IconCheck size={13} /> : <IconCopy size={13} />}
      </button>
    </span>
  )
}

export function EmptyState({ title, description, action }: { title: string; description?: string; action?: ReactNode }) {
  return (
    <div className="empty">
      <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden="true">
        <rect x="3" y="5" width="18" height="14" rx="2.5" />
        <path d="M3 10h18" />
      </svg>
      <h3>{title}</h3>
      {description ? <p className="small" style={{ maxWidth: '46ch' }}>{description}</p> : null}
      {action}
    </div>
  )
}

export function Notice({ tone = 'neutral', children }: { tone?: 'neutral' | 'ok' | 'warn' | 'error'; children: ReactNode }) {
  return <div className={`notice ${tone === 'neutral' ? '' : tone}`}>{children}</div>
}

export function Loading({ label = 'Loading' }: { label?: string }) {
  return (
    <div className="flex" style={{ padding: 24, color: 'var(--muted)', gap: 10 }}>
      <span className="spinner" /> {label}
    </div>
  )
}
