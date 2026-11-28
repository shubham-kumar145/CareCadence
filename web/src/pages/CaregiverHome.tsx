import { Link, useNavigate } from 'react-router'
import { ShieldAlert } from 'lucide-react'
import { SEVERITY } from '../components/AllergyAlert'
import { useElders, useNotices } from '../lib/hooks'
import { useSession } from '../lib/session'
import { Button, Empty, PageTitle, Spinner, cx } from '../components/ui'
import { firstName, timeAgo } from '../lib/format'

const RISK = {
  Low: { cls: 'bg-taken-soft text-taken', text: 'Steady' },
  Watch: { cls: 'bg-late-soft text-late', text: 'Watch' },
  High: { cls: 'bg-missed-soft text-missed', text: 'Needs attention' },
}

export default function CaregiverHome() {
  const { user, setElderId } = useSession()
  const q = useElders(true)
  const notices = useNotices()
  const nav = useNavigate()
  const doctor = user?.role === 'doctor'
  const open = (id: string, to = doctor ? '/history' : '/today') => { setElderId(id); nav(to) }

  if (q.isLoading) return <Spinner />
  const elders = q.data?.elders || []
  const alerts = (notices.data?.notifications || []).filter((n) => n.type === 'caregiver_alert' && !n.read).slice(0, 3)

  return (
    <div className="space-y-8">
      <PageTitle title={`Hello, ${firstName(user?.name)}`} sub={elders.length ? (doctor ? `${elders.length} ${elders.length === 1 ? 'patient has' : 'patients have'} shared their records with you.` : `You care for ${elders.length} ${elders.length === 1 ? 'person' : 'people'}.`) : undefined} />

      {alerts.length > 0 && (
        <section aria-label="Urgent alerts" className="space-y-3">
          {alerts.map((a) => (
            <div key={a._id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-missed bg-missed-soft p-4">
              <div><p className="font-bold text-missed">{a.title}</p><p>{a.body} <span className="text-ink-soft">· {timeAgo(a.createdAt)}</span></p></div>
              {a.elderId && <Button variant="danger" size="sm" onClick={() => open(a.elderId!._id)}>Open their day</Button>}
            </div>
          ))}
        </section>
      )}

      {elders.length === 0 ? (
        <Empty title={doctor ? 'No patients yet' : 'No one linked yet'} action={<Link to="/settings"><Button>{doctor ? 'Add a patient with a code' : 'Join with a code'}</Button></Link>}>
          {doctor ? 'Ask the patient to open Settings and show their QR code, then type the 6-letter code.' : 'Ask the person you care for to open Settings, then scan their QR code with the app or type the 6-letter code.'}
        </Empty>
      ) : (
        <div className="grid gap-5 md:grid-cols-2">
          {elders.map((e) => {
            const pct = e.progress.total ? Math.round((e.progress.taken / e.progress.total) * 100) : 0
            const r = RISK[e.risk.level]
            return (
              <article key={e.elderId} className="rounded-3xl border-2 border-line bg-surface p-5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="text-[1.45rem] font-bold leading-tight">{e.name}</h2>
                    <p className="text-ink-soft">{e.age ? `${e.age} years · ` : ''}{e.role === 'doctor' ? 'Your patient' : e.role === 'viewer' ? 'View only' : 'Can edit'}</p>
                  </div>
                  <span className={cx('rounded-full px-3 py-1 text-[0.9rem] font-bold', r.cls)}>{r.text}</span>
                </div>

                {e.allergies.length > 0 ? (
                  <div className="mt-4 rounded-2xl border-2 border-missed bg-missed-soft p-3">
                    <p className="flex items-center gap-2 font-bold text-missed"><ShieldAlert className="size-5" />Allergic to</p>
                    <ul className="mt-1.5 flex flex-wrap gap-1.5">{e.allergies.map((a) => <li key={a.medicine} className="flex items-center gap-1.5 rounded-full bg-surface px-2.5 py-0.5 font-bold text-missed"><span className={cx('size-2 rounded-full', SEVERITY[a.severity].dot)} />{a.medicine}<span className="font-normal text-ink-soft">· {SEVERITY[a.severity].label.toLowerCase()}</span></li>)}</ul>
                  </div>
                ) : <p className="mt-4 text-[0.95rem] text-ink-soft">No medicine allergies recorded.</p>}

                <div className="mt-5">
                  <div className="flex items-baseline justify-between"><p className="font-bold">Today</p><p className="text-ink-soft">{e.progress.taken} of {e.progress.total} taken{e.progress.missed ? `, ${e.progress.missed} missed` : ''}</p></div>
                  <div className="mt-2 h-3 overflow-hidden rounded-full bg-line" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
                    <div className="h-full rounded-full bg-taken" style={{ width: `${pct}%` }} />
                  </div>
                </div>

                <dl className="mt-5 grid grid-cols-2 gap-3 text-[0.95rem]">
                  <div className="rounded-2xl bg-paper p-3"><dt className="text-ink-soft">Next</dt><dd className="font-bold">{e.next ? `${e.next.timeLabel}, ${e.next.label.toLowerCase()}` : 'Done for today'}</dd></div>
                  <div className="rounded-2xl bg-paper p-3"><dt className="text-ink-soft">Risk score</dt><dd className="font-bold">{e.risk.ars.toFixed(2)} <span className="font-normal text-ink-soft">({e.risk.reasons[0]})</span></dd></div>
                </dl>
                {(e.lowStock > 0 || e.unread > 0) && (
                  <p className="mt-3 text-[0.95rem] text-late">{[e.lowStock ? `${e.lowStock} medicine${e.lowStock > 1 ? 's' : ''} running low` : '', e.unread ? `${e.unread} unread alert${e.unread > 1 ? 's' : ''}` : ''].filter(Boolean).join(' · ')}</p>
                )}
                <div className="mt-5 flex flex-wrap gap-2">
                  {doctor ? <Button onClick={() => open(e.elderId, '/history')}>Medical history</Button> : <Button onClick={() => open(e.elderId)}>Open their day</Button>}
                  {doctor ? <Button variant="quiet" onClick={() => open(e.elderId, '/today')}>Today</Button> : <Button variant="quiet" onClick={() => open(e.elderId, '/history')}>Medical history</Button>}
                  <Button variant="quiet" onClick={() => open(e.elderId, '/insights')}>Progress</Button>
                  <Button variant="quiet" onClick={() => open(e.elderId, '/medicines')}>Medicines</Button>
                </div>
              </article>
            )
          })}
        </div>
      )}
    </div>
  )
}
