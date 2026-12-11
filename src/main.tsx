import React from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import ErrorBoundary from './components/ErrorBoundary'
import { ToastProvider } from './lib/toast'
import { ensureStorage } from './lib/ipfs'
import './index.css'

async function boot() {
  // Resolve the storage host once, before the first render, so every gateway URL
  // and upload points at a reachable endpoint.
  await Promise.race([ensureStorage(), new Promise((resolve) => setTimeout(resolve, 2500))]).catch(() => undefined)
  createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <BrowserRouter>
        <ToastProvider>
          <ErrorBoundary>
            <App />
          </ErrorBoundary>
        </ToastProvider>
      </BrowserRouter>
    </React.StrictMode>,
  )
}

void boot()
