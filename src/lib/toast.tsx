import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react'

type Tone = 'success' | 'error' | 'info'

interface ToastItem {
  id: number
  title: string
  body?: string
  tone: Tone
}

interface ToastApi {
  push: (toast: { title: string; body?: string; tone?: Tone }) => void
}

const ToastContext = createContext<ToastApi | null>(null)

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([])
  const nextId = useRef(1)

  const push = useCallback((toast: { title: string; body?: string; tone?: Tone }) => {
    const id = nextId.current++
    setItems((current) => [...current.slice(-3), { id, tone: toast.tone ?? 'info', title: toast.title, body: toast.body }])
    const ttl = toast.tone === 'error' ? 9000 : 5500
    setTimeout(() => setItems((current) => current.filter((item) => item.id !== id)), ttl)
  }, [])

  const api = useMemo<ToastApi>(() => ({ push }), [push])

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {items.map((item) => (
          <div key={item.id} className={`toast ${item.tone}`}>
            <span className={`dot ${item.tone === 'error' ? 'warn' : ''}`} aria-hidden="true" />
            <div style={{ minWidth: 0 }}>
              <div className="t-title">{item.title}</div>
              {item.body ? <div className="t-body">{item.body}</div> : null}
            </div>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  )
}

export function useToast() {
  const ctx = useContext(ToastContext)
  if (!ctx) throw new Error('useToast must be used inside ToastProvider')
  return ctx.push
}
