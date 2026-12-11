import { useEffect, useState } from 'react'
import { fetchMetadata, gatewayUrl, mainImage } from '../lib/ipfs'

// Cover image comes from the metadata CID, initials while it loads.
export default function AssetImage({
  cid,
  name,
  className,
  rounded = false,
}: {
  cid?: string | null
  name: string
  className?: string
  rounded?: boolean
}) {
  const [src, setSrc] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let alive = true
    setSrc(null)
    setFailed(false)
    if (!cid) return
    fetchMetadata(cid).then((metadata) => {
      if (!alive) return
      const image = mainImage(metadata)
      if (image?.cid) setSrc(gatewayUrl(image.cid))
    })
    return () => {
      alive = false
    }
  }, [cid])

  if (!src || failed) {
    return (
      <div className={`asset-image-fallback ${className ?? ''}`} role="img" aria-label={name}>
        <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
          <rect x="3" y="4" width="18" height="16" rx="2.5" />
          <circle cx="8.5" cy="9.5" r="1.6" />
          <path d="M21 16l-5.5-5.5L7 19" />
        </svg>
        <span>{name.slice(0, 2).toUpperCase() || 'AP'}</span>
      </div>
    )
  }

  return (
    <img
      src={src}
      alt={name}
      loading="lazy"
      className={className}
      style={rounded ? { borderRadius: '50%' } : undefined}
      onError={() => setFailed(true)}
    />
  )
}
