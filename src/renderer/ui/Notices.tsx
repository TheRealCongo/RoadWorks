import { X, Info, CheckCircle2, AlertTriangle, XCircle } from 'lucide-react'
import { useNotices } from '../store/notices'

const ICON = { info: Info, ok: CheckCircle2, warn: AlertTriangle, error: XCircle }

export function Notices(): JSX.Element {
  const notices = useNotices((s) => s.notices)
  const dismiss = useNotices((s) => s.dismiss)
  return (
    <div className="pb-notices" role="status" aria-live="polite">
      {notices.map((n) => {
        const I = ICON[n.kind]
        return (
          <div key={n.id} className={`pb-notice ${n.kind}`}>
            <I size={16} />
            <span>{n.text}</span>
            {n.action && (
              <button
                className="pb-btn small"
                onClick={() => {
                  n.action!.run()
                  dismiss(n.id)
                }}
              >
                {n.action.label}
              </button>
            )}
            <button className="pb-icon-btn" aria-label="Dismiss" onClick={() => dismiss(n.id)}>
              <X size={14} />
            </button>
          </div>
        )
      })}
    </div>
  )
}
