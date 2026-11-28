import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { Sparkles } from 'lucide-react'
import { useSchedule, useRefreshAll } from '../lib/hooks'
import { useSession } from '../lib/session'
import { api } from '../lib/api'
import type { Routine } from '../lib/types'
import { toneFor, TONE_CLS, FOOD_LABEL } from '../lib/format'
import { FlagCard } from '../components/FlagCard'
import { Button, Empty, Field, Input, PageTitle, Spinner, cx, useToast } from '../components/ui'

const ROUTINE_FIELDS: [keyof Routine, string][] = [['wake', 'Wake up'], ['breakfast', 'Breakfast'], ['lunch', 'Lunch'], ['dinner', 'Dinner'], ['sleep', 'Bedtime']]

export default function Plan() {
  const { elderId } = useSession()
  const q = useSchedule()
  const [routine, setRoutine] = useState<Routine | null>(null)
  const [busy, setBusy] = useState(false)
  const refresh = useRefreshAll()
  const toast = useToast()
  useEffect(() => { if (q.data) setRoutine(q.data.routine) }, [q.data])

  if (q.isLoading || !routine) return <Spinner />
  const s = q.data!
  const changed = JSON.stringify(routine) !== JSON.stringify(s.routine)

  async function saveRoutine() {
    setBusy(true)
    try {
      await api('/me', { method: 'PUT', body: { routine, elderId }, elderId, lockReason: 'Confirm the new daily routine' })
      toast('Routine saved. Reminders moved to match.')
      refresh(); q.refetch()
    } catch (e) { if ((e as Error).message !== 'Cancelled') toast((e as Error).message, 'error') } finally { setBusy(false) }
  }

  return (
    <div className="space-y-8">
      <PageTitle title="Daily plan" sub="Medicines are grouped into a few calm moments based on the daily routine." action={<Link to="/assistant"><Button variant="quiet"><Sparkles className="size-5" />Ask the helper</Button></Link>} />

      <section className="rounded-3xl border-2 border-line bg-surface p-5">
        <h2 className="text-[1.3rem] font-bold">Daily routine</h2>
        <p className="text-ink-soft">Reminders follow these times. Change them if meals or sleep move.</p>
        <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-5">
          {ROUTINE_FIELDS.map(([k, label]) => (
            <Field key={k} label={label}><Input type="time" value={routine[k]} onChange={(e) => setRoutine({ ...routine, [k]: e.target.value })} /></Field>
          ))}
        </div>
        {changed && <div className="mt-4 flex gap-3"><Button onClick={saveRoutine} busy={busy}>Save routine</Button><Button variant="quiet" onClick={() => setRoutine(s.routine)}>Undo</Button></div>}
      </section>

      {s.moments.length === 0 ? <Empty title="No plan yet">Add medicines first.</Empty> : (
        <section>
          <div className="mb-4 flex flex-wrap items-baseline gap-x-6 gap-y-1">
            <p className="text-[1.6rem] font-bold">{s.stats.doses} doses → {s.stats.moments} moments</p>
            <p className="text-ink-soft">{s.stats.reductionPct}% fewer interruptions · no dose moved more than {s.stats.maxMoveMin} min</p>
          </div>
          <ol className="relative space-y-4 border-l-4 border-line pl-6">
            {s.moments.map((m) => (
              <li key={m.key} className="relative">
                <span className={cx('absolute -left-[38px] top-4 size-5 rounded-full border-4 border-paper', TONE_CLS[toneFor(m.time, m.label)])} aria-hidden />
                <div className="overflow-hidden rounded-2xl border-2 border-line bg-surface">
                  <div className={cx('flex items-baseline gap-3 px-4 py-2.5', TONE_CLS[toneFor(m.time, m.label)])}><b className="text-[1.3rem]">{m.timeLabel}</b><span className="font-bold">{m.label}</span>{m.critical && <span className="ml-auto text-[0.85rem] font-bold">Has an important medicine</span>}</div>
                  <ul className="divide-y-2 divide-line">
                    {m.doses.map((d) => (
                      <li key={d.medicationId} className="px-4 py-3">
                        <p className="font-bold">{d.name} {d.strength} <span className="font-normal text-ink-soft">· {FOOD_LABEL[d.foodRule]}</span></p>
                        <p className="text-[0.92rem] text-ink-soft">{d.why}</p>
                      </li>
                    ))}
                  </ul>
                </div>
              </li>
            ))}
          </ol>
        </section>
      )}

      {s.flags.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-[1.3rem] font-bold">Things to check</h2>
          {s.flags.map((f, i) => <FlagCard key={i} flag={f} />)}
          <p className="text-[0.9rem] text-ink-soft">{s.rulebook.note} Version {s.rulebook.version}.</p>
        </section>
      )}
    </div>
  )
}
