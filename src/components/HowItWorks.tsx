interface HowItWorksProps {
  items: string[]
  title?: string
}

export default function HowItWorks({ items, title = 'How it works' }: HowItWorksProps) {
  return (
    <details className="how-it-works">
      <summary>{title}</summary>
      <ul>
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </details>
  )
}
