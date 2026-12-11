import { useEffect, useRef, useState } from 'react'

const CX = 260
const CY = 196

const NODES = [
  { label: 'Gold', group: 'Precious Metals', icon: 'M4 16.5 7.2 9h9.6l3.2 7.5Z M8.5 12.5h7' },
  { label: 'Residential', group: 'Real Estate', icon: 'M6 20V6.5h8V20 M14 10.5h4V20 M4 20h16 M9 9.5h2 M9 13h2 M9 16.5h2' },
  { label: 'Bonds', group: 'Financial Instruments', icon: 'M4 19.5h16 M7 16.5v-4 M12 16.5V7.5 M17 16.5v-7' },
  { label: 'Farmland', group: 'Agriculture', icon: 'M5 19c0-8 6-13 14-13 0 8-5 13-13 13Z M5 19l7.5-7.5' },
  { label: 'Robotics', group: 'Industrial', icon: 'M12 3.5v3 M12 17.5v3 M3.5 12h3 M17.5 12h3 M6 6l2.1 2.1 M15.9 15.9 18 18 M6 18l2.1-2.1 M15.9 8.1 18 6 M12 8.5a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7Z' },
  { label: 'Solar array', group: 'Energy', icon: 'M13 3 6 13.5h5L10 21l8-10.5h-5Z' },
  { label: 'Passenger fleet', group: 'Vehicles', icon: 'M4 15.5 6 10h12l2 5.5V18H4Z M7.5 18v1.5 M16.5 18v1.5 M7 14.5h1.5 M15.5 14.5H17' },
  { label: 'Ordinals', group: 'Litecoin Native', icon: 'M10 5v13h7 M7 13.5l7-3' },
]

const CYCLE = 16

function nodePosition(index: number) {
  const angle = (index / NODES.length) * Math.PI * 2 - Math.PI / 2
  return { x: CX + Math.cos(angle) * 205, y: CY + Math.sin(angle) * 142 }
}

export default function HeroScene() {
  const svgRef = useRef<SVGSVGElement>(null)
  const [still, setStill] = useState(false)

  useEffect(() => {
    const media = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    const sync = () => setStill(!!media?.matches)
    sync()
    media?.addEventListener?.('change', sync)
    return () => media?.removeEventListener?.('change', sync)
  }, [])

  useEffect(() => {
    const svg = svgRef.current
    if (!svg || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting && !still) svg.unpauseAnimations?.()
      else svg.pauseAnimations?.()
    })
    observer.observe(svg)
    return () => observer.disconnect()
  }, [still])

  return (
    <div className={`hero-scene${still ? ' is-still' : ''}`} aria-hidden="true">
      <svg ref={svgRef} viewBox="0 0 520 430" preserveAspectRatio="xMidYMid meet">
        <defs>
          <radialGradient id="hs-glow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="rgb(var(--accent-rgb))" stopOpacity="0.28" />
            <stop offset="60%" stopColor="rgb(var(--accent-rgb))" stopOpacity="0.05" />
            <stop offset="100%" stopColor="rgb(var(--accent-rgb))" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="hs-card" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="rgb(var(--accent-rgb))" stopOpacity="0.2" />
            <stop offset="100%" stopColor="rgb(var(--accent-strong-rgb))" stopOpacity="0.04" />
          </linearGradient>
          <linearGradient id="hs-sheen" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#fff" stopOpacity="0" />
            <stop offset="50%" stopColor="#fff" stopOpacity="0.16" />
            <stop offset="100%" stopColor="#fff" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="hs-scan" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="rgb(var(--accent-rgb))" stopOpacity="0" />
            <stop offset="100%" stopColor="rgb(var(--accent-rgb))" stopOpacity="0.35" />
          </linearGradient>
          <clipPath id="hs-card-clip">
            <rect x={CX - 100} y={CY - 66} width="200" height="132" rx="16" />
          </clipPath>
          <radialGradient id="hs-fade" cx="50%" cy="45%" r="55%">
            <stop offset="55%" stopColor="#fff" stopOpacity="1" />
            <stop offset="100%" stopColor="#fff" stopOpacity="0" />
          </radialGradient>
          <mask id="hs-grid-mask">
            <rect x="0" y="0" width="520" height="370" fill="url(#hs-fade)" />
          </mask>
          <linearGradient id="hs-edge" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#fff" stopOpacity="0" />
            <stop offset="10%" stopColor="#fff" stopOpacity="1" />
            <stop offset="90%" stopColor="#fff" stopOpacity="1" />
            <stop offset="100%" stopColor="#fff" stopOpacity="0" />
          </linearGradient>
          <mask id="hs-ledger-mask">
            <rect x="0" y="0" width="480" height="40" fill="url(#hs-edge)" />
          </mask>
          <clipPath id="hs-orbit-clip">
            <ellipse cx={CX} cy={CY} rx="205" ry="142" />
          </clipPath>
          <filter id="hs-blur" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="3" />
          </filter>
        </defs>

        <circle cx={CX} cy={CY} r="190" fill="url(#hs-glow)" />

        <g className="hs-grid" mask="url(#hs-grid-mask)">
          {Array.from({ length: 9 }).map((_, i) => (
            <line key={`v${i}`} x1={20 + i * 60} y1="20" x2={20 + i * 60} y2="350" />
          ))}
          {Array.from({ length: 6 }).map((_, i) => (
            <line key={`h${i}`} x1="20" y1={20 + i * 66} x2="500" y2={20 + i * 66} />
          ))}
        </g>

        <ellipse className="hs-orbit" cx={CX} cy={CY} rx="205" ry="142" />
        <ellipse className="hs-orbit hs-orbit-inner" cx={CX} cy={CY} rx="150" ry="104" />

        <g clipPath="url(#hs-orbit-clip)">
          <g className="hs-radar" style={{ transformOrigin: `${CX}px ${CY}px` }}>
            <path d={`M${CX} ${CY} L${CX + 260} ${CY} L${CX + 250} ${CY - 70} Z`} fill="url(#hs-scan)" />
          </g>
        </g>

        {NODES.map((node, index) => {
          const { x, y } = nodePosition(index)
          const cx = (x + CX) / 2 + (y - CY) * 0.18
          const cy = (y + CY) / 2 - (x - CX) * 0.18
          const path = `M${x} ${y} Q${cx} ${cy} ${CX} ${CY}`
          const begin = `${(index * CYCLE) / NODES.length}s`
          return (
            <g key={node.label}>
              <path className="hs-link" d={path} />
              {!still ? (
                <>
                  <circle r="3.4" className="hs-packet" opacity="0">
                    <animateMotion dur={`${CYCLE}s`} begin={begin} repeatCount="indefinite" path={path} keyPoints="0;1;1" keyTimes="0;0.11;1" calcMode="spline" keySplines="0.45 0 0.2 1;0 0 1 1" />
                    <animate attributeName="opacity" dur={`${CYCLE}s`} begin={begin} repeatCount="indefinite" values="0;1;1;0;0" keyTimes="0;0.01;0.1;0.115;1" />
                  </circle>
                  <circle r="1.8" className="hs-packet hs-packet-soft" opacity="0">
                    <animateMotion dur="5s" begin={`${index * 0.6}s`} repeatCount="indefinite" path={path} />
                    <animate attributeName="opacity" dur="5s" begin={`${index * 0.6}s`} repeatCount="indefinite" values="0;0.7;0.7;0" keyTimes="0;0.15;0.8;1" />
                  </circle>
                </>
              ) : null}
            </g>
          )
        })}

        {NODES.map((node, index) => {
          const { x, y } = nodePosition(index)
          return (
            <g
              key={`n-${node.label}`}
              className="hs-node"
              style={{ animationDelay: `${(index * CYCLE) / NODES.length}s`, transformOrigin: `${x}px ${y}px` }}
            >
              <circle className="hs-node-halo" cx={x} cy={y} r="27" />
              <circle className="hs-node-disc" cx={x} cy={y} r="21" />
              <g transform={`translate(${x - 12} ${y - 12})`}>
                <path className="hs-node-icon" d={node.icon} />
              </g>
            </g>
          )
        })}

        <g className="hs-card">
          <rect x={CX - 100} y={CY - 66} width="200" height="132" rx="16" className="hs-card-shadow" filter="url(#hs-blur)" />
          <rect x={CX - 100} y={CY - 66} width="200" height="132" rx="16" className="hs-card-body" />
          <rect x={CX - 100} y={CY - 66} width="200" height="132" rx="16" fill="url(#hs-card)" />
          <g clipPath="url(#hs-card-clip)">
            <rect className="hs-sheen" x={CX - 220} y={CY - 70} width="90" height="140" fill="url(#hs-sheen)" transform="skewX(-18)" />
          </g>
          <rect x={CX - 100} y={CY - 66} width="200" height="132" rx="16" className="hs-card-border" />

          <text x={CX - 84} y={CY - 42} className="hs-eyebrow">ASSET PASSPORT</text>
          <text x={CX + 84} y={CY - 42} className="hs-eyebrow" textAnchor="end">ERC-721</text>

          <rect x={CX - 84} y={CY - 30} width="26" height="20" rx="4" className="hs-chip" />
          <path d={`M${CX - 84} ${CY - 20} h26 M${CX - 71} ${CY - 30} v20`} className="hs-chip-line" />

          <g className="hs-labels">
            {NODES.map((node, index) => (
              <g key={`t-${node.label}`} className="hs-label" style={{ animationDelay: `${(index * CYCLE) / NODES.length}s` }}>
                <text x={CX - 50} y={CY - 22} className="hs-title">{node.label}</text>
                <text x={CX - 50} y={CY - 10} className="hs-sub">{node.group}</text>
              </g>
            ))}
          </g>

          <line x1={CX - 84} y1={CY + 4} x2={CX + 84} y2={CY + 4} className="hs-rule" />
          <text x={CX - 84} y={CY + 22} className="hs-key">CID</text>
          <text x={CX - 46} y={CY + 22} className="hs-mono">bafkrei…7ozy</text>
          <text x={CX - 84} y={CY + 38} className="hs-key">CHAIN</text>
          <text x={CX - 46} y={CY + 38} className="hs-mono">LitVM · 4441</text>

          <rect x={CX - 84} y={CY + 47} width="168" height="4" rx="2" className="hs-track" />
          <rect x={CX - 84} y={CY + 47} width="168" height="4" rx="2" className="hs-progress" />

          <g className="hs-seal" style={{ transformOrigin: `${CX + 66}px ${CY + 26}px` }}>
            <circle cx={CX + 66} cy={CY + 26} r="15" className="hs-seal-ring" />
            <path d={`M${CX + 59} ${CY + 26} l5 5 l9 -10`} className="hs-seal-check" />
          </g>
        </g>

        <g className="hs-ledger-wrap">
          <rect x="20" y="372" width="480" height="40" rx="10" className="hs-ledger-bg" />
          <svg x="20" y="372" width="480" height="40" viewBox="0 0 480 40">
            <g mask="url(#hs-ledger-mask)">
            <g className="hs-ledger">
              {Array.from({ length: 10 }).map((_, i) => (
                <g key={`b${i}`} transform={`translate(${10 + i * 66} 8)`}>
                  <rect width="56" height="24" rx="6" className="hs-block" />
                  <text x="28" y="16" textAnchor="middle" className="hs-block-text">
                    #{(79808725 + i * 3).toString().slice(-5)}
                  </text>
                  {i < 9 ? <line x1="56" y1="12" x2="66" y2="12" className="hs-block-link" /> : null}
                </g>
              ))}
            </g>
            </g>
          </svg>
        </g>
      </svg>
    </div>
  )
}
