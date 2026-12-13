import type { ReactNode } from 'react'
import { IconRefresh } from './Icons'

export function Empty({
  icon,
  title,
  desc,
  action,
}: {
  icon?: ReactNode
  title: string
  desc?: string
  action?: ReactNode
}) {
  return (
    <div className="empty">
      {icon ? <div className="empty__icon">{icon}</div> : null}
      <div className="empty__title">{title}</div>
      {desc ? <div className="empty__desc">{desc}</div> : null}
      {action}
    </div>
  )
}

export function ErrorState({ msg, onRetry }: { msg: string; onRetry?: () => void }) {
  return (
    <div className="empty">
      <div className="empty__title">出了点问题</div>
      <div className="empty__desc">{msg}</div>
      {onRetry ? (
        <button className="btn btn--ghost btn--sm" onClick={onRetry}>
          <IconRefresh size={14} /> 重试
        </button>
      ) : null}
    </div>
  )
}

export function RowSkeletons({ n = 6 }: { n?: number }) {
  return (
    <div className="rows">
      {Array.from({ length: n }).map((_, i) => (
        <div key={i} style={{ display: 'flex', gap: 12, alignItems: 'center', padding: '8px 12px' }}>
          <div className="skeleton" style={{ width: 40, height: 40, borderRadius: 6 }} />
          <div style={{ flex: 1 }}>
            <div className="skeleton" style={{ height: 13, width: `${45 + ((i * 13) % 30)}%`, marginBottom: 7 }} />
            <div className="skeleton" style={{ height: 10, width: '28%' }} />
          </div>
        </div>
      ))}
    </div>
  )
}
