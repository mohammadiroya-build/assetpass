import HowItWorks from '../components/HowItWorks'
import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useWallet } from '../lib/wallet'
import { fetchAsset } from '../lib/api'
import { fetchMetadata, gatewayUrl, normalizeCid, mainImage } from '../lib/ipfs'
import { formatBytes, formatNumber } from '../lib/format'
import AssetImage from '../components/AssetImage'
import { EmptyState, Field, Loading, Notice } from '../components/ui'
import { IconExternal, IconSearch } from '../components/icons'

interface InspectResult {
  cid: string
  asset: { id: number; name: string; assetRef: string; owner: string } | null
  metadata: any
  size: number
  issues: string[]
}

function audit(metadata: any): string[] {
  const issues: string[] = []
  if (!metadata || typeof metadata !== 'object') return ['The document is not a JSON object']
  if (!metadata.name) issues.push('Missing name')
  if (!metadata.description) issues.push('Missing description')
  if (!metadata.image) issues.push('Missing primary image reference')
  if (!Array.isArray(metadata.attributes) || metadata.attributes.length === 0) issues.push('No attributes, so the passport has no traits')
  const specs = metadata?.properties?.technical_specs
  if (!Array.isArray(specs) || specs.length === 0) issues.push('No technical specifications recorded')
  const seen = new Set<string>()
  for (const attribute of metadata.attributes ?? []) {
    if (seen.has(attribute?.trait_type)) issues.push(`Duplicate trait: ${attribute?.trait_type}`)
    seen.add(attribute?.trait_type)
  }
  for (const entry of specs ?? []) {
    if (!entry?.label) issues.push('A technical specification has no label')
    if (!entry?.value) issues.push(`Specification "${entry?.label ?? 'unknown'}" has no value`)
  }
  return issues
}

export default function Inspect() {
  const { network } = useWallet()
  const [params, setParams] = useSearchParams()
  const [value, setValue] = useState(params.get('q') ?? '')
  const [result, setResult] = useState<InspectResult | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const lookup = async (query: string) => {
    const trimmed = query.trim()
    if (!trimmed) return
    setLoading(true)
    setError('')
    setResult(null)
    try {
      if (/^\d+$/.test(trimmed) && network) {
        const asset = await fetchAsset(network, Number(trimmed))
        if (!asset) throw new Error(`Asset #${trimmed} does not exist on this network`)
        const metadata = await fetchMetadata(asset.metadataCID)
        const json = JSON.stringify(metadata ?? {})
        setResult({
          cid: normalizeCid(asset.metadataCID),
          asset: { id: asset.id, name: asset.name, assetRef: asset.assetRef, owner: asset.owner },
          metadata,
          size: new TextEncoder().encode(json).length,
          issues: audit(metadata),
        })
      } else if (trimmed.startsWith('0x') && trimmed.length === 42 && network) {
        throw new Error('Search by asset ID or content identifier, not by account')
      } else {
        const cid = normalizeCid(trimmed)
        const response = await fetch(gatewayUrl(cid))
        if (!response.ok) throw new Error(`The gateway returned ${response.status} for this identifier`)
        const text = await response.text()
        let metadata: any = null
        try {
          metadata = JSON.parse(text)
        } catch {
          throw new Error('The document is not valid JSON')
        }
        setResult({ cid, asset: null, metadata, size: new TextEncoder().encode(text).length, issues: audit(metadata) })
      }
    } catch (issue: any) {
      setError(issue?.message ?? 'The document could not be resolved')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    const query = params.get('q')
    if (query && network && !result && !loading) void lookup(query)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [network])

  const pretty = useMemo(() => (result?.metadata ? JSON.stringify(result.metadata, null, 2) : ''), [result])
  const cover = result?.metadata ? mainImage(result.metadata) : null

  return (
    <div className="stack" style={{ gap: 18 }}>
      <section className="page-head">
        <div>
          <span className="eyebrow">Metadata inspector</span>
          <h1>Inspect a passport document</h1>
          <p>
            Resolve an asset ID or a content identifier and check the document against the passport schema: cover image,
            traits, technical specifications and document references
          </p>
        </div>
      </section>

      <HowItWorks
        items={[
          'Paste a metadata link or upload a JSON file',
          'See how the record resolves before you register',
          'Nothing is stored until you submit it',
        ]}
      />

      <form
        className="card flex wrap"
        style={{ gap: 12, alignItems: 'flex-end' }}
        onSubmit={(event) => {
          event.preventDefault()
          setParams(value.trim() ? { q: value.trim() } : {})
          void lookup(value)
        }}
      >
        <div style={{ flex: '1 1 320px' }}>
          <Field label="Asset ID or content identifier" hint="bafkrei…">
            <input value={value} onChange={(event) => setValue(event.target.value)} placeholder="1 or bafkreib…" className="mono" />
          </Field>
        </div>
        <button type="submit" className="btn btn-primary" disabled={loading || !value.trim()}>
          {loading ? <span className="spinner" /> : <IconSearch size={16} />} Resolve
        </button>
      </form>

      {error ? <div className="banner error">{error}</div> : null}
      {loading ? <Loading label="Resolving document" /> : null}

      {!loading && !result && !error ? (
        <EmptyState
          title="Nothing resolved yet"
          description="Enter an asset ID to read the document from chain, or paste a content identifier to read it straight from the gateway"
        />
      ) : null}

      {result ? (
        <div className="split">
          <div className="stack" style={{ gap: 16 }}>
            <div className="card stack" style={{ gap: 12 }}>
              <div className="flex between wrap">
                <h3 style={{ fontSize: 16 }}>{result.metadata?.name ?? 'Untitled document'}</h3>
                <span className="badge info">{result.metadata?.properties?.schema ?? result.metadata?.schema ?? 'unknown schema'}</span>
              </div>
              <div className="ref mono" style={{ wordBreak: 'break-all' }}>
                {result.cid}
              </div>
              <div className="grid-3">
                <div>
                  <div className="small faint">Size</div>
                  <div className="small strong">{formatBytes(result.size)}</div>
                </div>
                <div>
                  <div className="small faint">Traits</div>
                  <div className="small strong">{formatNumber(result.metadata?.attributes?.length ?? 0)}</div>
                </div>
                <div>
                  <div className="small faint">Specifications</div>
                  <div className="small strong">{formatNumber(result.metadata?.properties?.technical_specs?.length ?? 0)}</div>
                </div>
              </div>
              <div className="flex wrap" style={{ gap: 8 }}>
                <a className="btn btn-sm" href={gatewayUrl(result.cid)} target="_blank" rel="noreferrer">
                  <IconExternal size={14} /> Open raw document
                </a>
                {result.asset ? (
                  <Link className="btn btn-sm" to={`/assets/${result.asset.id}`}>
                    Open asset #{result.asset.id}
                  </Link>
                ) : null}
              </div>
            </div>

            {cover ? (
              <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
                <AssetImage cid={cover.cid} name={result.metadata?.name} />
              </div>
            ) : null}

            {result.issues.length > 0 ? (
              <Notice tone="warn">
                <strong>Schema audit</strong>
                <ul style={{ margin: '8px 0 0', paddingLeft: 18 }}>
                  {result.issues.map((issue) => (
                    <li key={issue} className="small">
                      {issue}
                    </li>
                  ))}
                </ul>
              </Notice>
            ) : (
              <Notice tone="ok">The document satisfies the passport schema requirements</Notice>
            )}
          </div>

          <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
            <div className="flex between" style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)' }}>
              <strong className="small">Raw JSON</strong>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => {
                  void navigator.clipboard?.writeText(pretty)
                }}
              >
                Copy
              </button>
            </div>
            <pre className="code-block" style={{ margin: 0, padding: 16, maxHeight: 620, overflow: 'auto' }}>
              {pretty}
            </pre>
          </div>
        </div>
      ) : null}
    </div>
  )
}
