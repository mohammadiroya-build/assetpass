import { Link } from 'react-router-dom'
import { IconArrowRight } from '../components/icons'

export default function NotFound() {
  return (
    <div className="not-found">
      <span className="eyebrow">404</span>
      <h1>This page is not in the registry</h1>
      <p className="muted">
        The address you followed does not match any route. Start from the registry or open a passport by its asset ID
      </p>
      <div className="flex wrap" style={{ gap: 10, justifyContent: 'center' }}>
        <Link className="btn btn-primary" to="/">
          Dashboard
        </Link>
        <Link className="btn" to="/assets">
          Asset registry <IconArrowRight size={16} />
        </Link>
      </div>
    </div>
  )
}
