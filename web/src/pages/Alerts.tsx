import { useEffect } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { BellRing, CheckCircle2, Info, PackageOpen, CircleAlert } from 'lucide-react'
import { useNotices } from '../lib/hooks'
import { api } from '../lib/api'
import { timeAgo } from '../lib/format'
import { Empty, PageTitle, Spinner, cx } from '../components/ui'

const ICON: Record<string, [typeof Info, string]> = {
  caregiver_alert: [BellRing, 'text-missed bg-missed-soft'],
  missed: [CircleAlert, 'text-missed bg-missed-soft'],
  refill: [PackageOpen, 'text-late bg-late-soft'],
  plan_approved: [CheckCircle2, 'text-taken bg-taken-soft'],
  info: [Info, 'text-dusk-ink bg-dusk'],
}

export default function Alerts() {
  const q = useNotices()
  const qc = useQueryClient()
  const unread = q.data?.unread || 0
  useEffect(() => {
    if (!unread) return
    const t = setTimeout(() => api('/notifications/read', { body: {} }).then(() => qc.invalidateQueries({ queryKey: ['notices'] })), 2500)
    return () => clearTimeout(t)
  }, [unread, qc])

  if (q.isLoading) return <Spinner />
  const list = q.data?.notifications || []
  return (
    <div className="space-y-6">
      <PageTitle title="Alerts" sub="Missed doses, refills and plan changes." />
      {list.length === 0 ? <Empty title="No alerts">You will see missed-dose and refill alerts here.</Empty> : (
        <ul className="space-y-3">
          {list.map((n) => {
            const [Icon, cls] = ICON[n.type] || ICON.info
            return (
              <li key={n._id} className={cx('flex gap-4 rounded-2xl border-2 bg-surface p-4', n.read ? 'border-line' : 'border-indigo')}>
                <span className={cx('grid size-12 shrink-0 place-items-center rounded-2xl', cls)}><Icon className="size-6" /></span>
                <div className="min-w-0">
                  <p className="font-bold">{n.title}</p>
                  <p>{n.body}</p>
                  <p className="mt-0.5 text-[0.88rem] text-ink-soft">{n.elderId?.name ? `${n.elderId.name} · ` : ''}{timeAgo(n.createdAt)}</p>
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
