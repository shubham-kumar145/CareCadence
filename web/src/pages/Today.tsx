import { Link } from 'react-router'
import { WifiOff } from 'lucide-react'
import { useToday, useTake } from '../lib/hooks'
import { useSession } from '../lib/session'
import { DayRibbon } from '../components/DayRibbon'
import { MomentCard } from '../components/MomentCard'
import { MicBar } from '../components/MicBar'
import { Button, Empty, Spinner, useToast } from '../components/ui'
import { firstName, greeting } from '../lib/format'

export default function Today() {
  const { user } = useSession()
  const q = useToday()
  const take = useTake()
  const toast = useToast()
  const caregiver = user?.role !== 'elder'

  if (q.isLoading) return <Spinner label="Loading today" />
  const t = q.data
  if (!t) return <Empty title="Could not load today">{(q.error as Error)?.message}</Empty>

  const next = t.moments.find((m) => m.status === 'late') || t.moments.find((m) => m.status === 'upcoming')
  const left = t.progress.total - t.progress.taken - t.progress.missed
  const name = caregiver ? firstName(t.elder.name) : firstName(user?.name)

  const onTake = (v: { doseId?: string; date?: string; time?: string }, label: string) =>
    take.mutate(v, { onSuccess: () => toast(`${label}: marked taken`), onError: (e) => toast(e.message, 'error') })

  return (
    <div className="space-y-5 sm:space-y-8">
      <header>
        <p className="text-[1.05rem] text-ink-soft sm:text-[1.15rem]">{caregiver ? `${t.elder.name}'s day` : `${greeting()}, ${name}`}</p>
        <h1 className="mt-1 max-w-[22ch] text-[1.85rem] font-bold leading-[1.12] tracking-[-0.015em] sm:text-[2.7rem]">
          {t.moments.length === 0 ? 'No medicines today'
            : left === 0 && t.progress.missed === 0 ? 'All done for today. Well done.'
              : next ? `Next: ${next.label.toLowerCase()} at ${next.timeLabel}`
                : `${t.progress.taken} of ${t.progress.total} taken today`}
        </h1>
        {t.moments.length > 0 && <p className="mt-2 text-[1.1rem]">{t.progress.taken} of {t.progress.total} medicines taken{t.progress.missed ? `, ${t.progress.missed} missed` : ''}.</p>}
      </header>

      {q.isError && (
        <p className="flex items-center gap-2 rounded-xl bg-late-soft px-4 py-3 font-bold text-late"><WifiOff className="size-5" />You are offline. Showing your last saved plan.</p>
      )}

      {t.moments.length > 0 && <DayRibbon moments={t.moments} now={t.now} />}

      {!caregiver && <MicBar />}

      {t.moments.length === 0 ? (
        <Empty title="No reminders yet" action={<Link to="/medicines"><Button>Add medicines</Button></Link>}>
          Add your medicines, then ask the helper to make a simple schedule.
        </Empty>
      ) : (
        <section aria-label="Medicine times" className="grid items-start gap-4 sm:gap-5 lg:grid-cols-2">
          {t.moments.map((m) => (
            <MomentCard key={m.time} m={m} highlight={m === next} busy={take.isPending}
              onTakeAll={() => onTake({ date: m.date, time: m.time }, m.label)}
              onTakeOne={(id) => onTake({ doseId: id }, m.doses.find((d) => d.id === id)?.name || 'Dose')} />
          ))}
        </section>
      )}
    </div>
  )
}
