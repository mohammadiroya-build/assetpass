export default function BrandMark({ size = 38 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id="ap-brand-surface" x1="7" y1="3" x2="42" y2="46" gradientUnits="userSpaceOnUse">
          <stop style={{ stopColor: 'var(--logo-start, #37e6c0)' }} />
          <stop offset="1" style={{ stopColor: 'var(--logo-end, #0b6b61)' }} />
        </linearGradient>
      </defs>
      <rect width="48" height="48" rx="13" fill="url(#ap-brand-surface)" />
      <path
        d="M0 24C0 12 12 0 24 0h9c-8 4-13 11-16 20-2 7-6 13-13 16-2-3-4-7-4-12Z"
        fill="#d9fff6"
        opacity=".1"
      />
      <g transform="translate(8.1 8.9) scale(.56)" fill="#f4fffc">
        <path d="M12.8471 35.1047V8.88962C12.8471 7.70799 11.4237 7.11043 10.5802 7.93798L0.399504 17.9266C0.14397 18.1773 0 18.5203 0 18.8783V47.4064C0 48.1427 0.596893 48.7396 1.33319 48.7396H29.2815C29.624 48.7396 29.9533 48.6078 30.2013 48.3715L40.3113 38.7362C41.1823 37.906 40.5947 36.4379 39.3915 36.4379H14.1803C13.444 36.4379 12.8471 35.841 12.8471 35.1047Z" />
        <path d="M23.6716 0.355228L14.7144 9.4617C14.5156 9.66374 14.6588 10.0053 14.9422 10.0053H26.8009C26.9774 10.0053 27.1205 10.1483 27.1205 10.3248V22.4668C27.1205 22.6433 27.2635 22.7863 27.44 22.7863H39.4222C39.5987 22.7863 39.7417 22.9294 39.7417 23.1058V34.3166C39.7417 34.6013 40.0859 34.7439 40.2872 34.5426L49.2339 25.5959C49.2938 25.5359 49.3275 25.4547 49.3275 25.3699V12.881C49.3275 12.7046 49.1844 12.5615 49.008 12.5615H37.0258C36.8493 12.5615 36.7062 12.4184 36.7062 12.242V0.579291C36.7062 0.402822 36.5632 0.259766 36.3867 0.259766H23.8994C23.8137 0.259766 23.7316 0.294159 23.6716 0.355228Z" />
      </g>
      <circle cx="36" cy="35.2" r="6.7" style={{ fill: 'var(--logo-badge, #0a554d)' }} stroke="#f4fffc" strokeWidth="1.15" />
      <path
        d="m33 35.2 2 2.15 4-4.45"
        stroke="#fff"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}
