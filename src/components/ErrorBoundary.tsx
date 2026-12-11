import { Component, type ErrorInfo, type ReactNode } from 'react'

interface State {
  error: Error | null
}

export default class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    if (import.meta.env.DEV) console.error('Unhandled render error', error, info.componentStack)
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="page" style={{ maxWidth: 640 }}>
        <div className="card empty-detail">
          <div className="eyebrow">Unexpected error</div>
          <h1 style={{ fontSize: 26, marginTop: 8 }}>This screen could not be rendered</h1>
          <p className="small faint">
            The rest of the application is unaffected. Reload the page, or return to the dashboard and try again
          </p>
          <div className="flex wrap" style={{ gap: 10, marginTop: 16 }}>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => window.location.reload()}>
              Reload
            </button>
            <a className="btn btn-sm" href="/">
              Back to dashboard
            </a>
          </div>
        </div>
      </div>
    )
  }
}
