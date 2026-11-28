import { Check, Clock, Volume2, AlertTriangle, BellRing } from 'lucide-react'
import type { Moment } from '../lib/types'
import { toneFor, TONE_CLS, FOOD_LABEL } from '../lib/format'
import { Button, cx } from './ui'
import { speak } from '../lib/voice'

const STATUS: Record<Moment['status'], { text: string; cls: string }> = {
  taken: { text: 'Taken', cls: 'bg-taken text-paper' },
  missed: { text: 'Missed', cls: 'bg-missed text-paper' },
  late: { text: 'Due now', cls: 'bg-late-soft text-late border-2 border-late' },
  upcoming: { text: 'Later', cls: 'bg-surface/70 text-ink' },
}

export function MomentCard({ m, onTakeAll, onTakeOne, busy, readOnly, highlight }: {
  m: Moment; onTakeAll?: () => void; onTakeOne?: (doseId: string) => void; busy?: boolean; readOnly?: boolean; highlight?: boolean
}) {
  const tone = toneFor(m.time, m.label)
  const st = STATUS[m.status]
  const ladder = Math.max(...m.doses.map((d) => d.ladderLevel))
  const say = `${m.label}, ${m.timeLabel}. ${m.doses.map((d) => `${d.name} ${d.strength}`).join(', ')}.`
  return (
    <article className={cx('overflow-hidden rounded-2xl border-2 bg-surface sm:rounded-3xl', highlight ? 'border-indigo shadow-[0_8px_30px_-12px_rgba(30,107,78,.5)]' : 'border-line')}>
      <header className={cx('flex items-center justify-between gap-3 px-4 py-3 sm:px-5 sm:py-4', TONE_CLS[tone])}>
        <div>
          <p className="whitespace-nowrap text-[1.7rem] font-bold leading-none tracking-tight sm:text-[2rem]">{m.timeLabel}</p>
          <p className="mt-1 text-[1.05rem] font-bold sm:text-[1.1rem]">{m.label}</p>
        </div>
        <div className="flex items-center gap-1 sm:gap-2">
          <button onClick={() => speak(say)} className="rounded-full p-2 hover:bg-black/10 sm:p-2.5" aria-label={`Read ${m.label} aloud`}><Volume2 className="size-6" /></button>
          <span className={cx('rounded-full px-3.5 py-1.5 text-[0.95rem] font-bold', st.cls)}>{st.text}</span>
        </div>
      </header>
      <ul className="divide-y-2 divide-line">
        {m.doses.map((d) => (
          <li key={d.id} className="flex items-center gap-3 px-4 py-3 sm:gap-4 sm:px-5 sm:py-3.5">
            <div className="min-w-0 flex-1">
              <p className="text-[1.15rem] font-bold leading-snug sm:text-[1.2rem]">{d.name} <span className="font-normal text-ink-soft">{d.strength}</span></p>
              <p className="text-ink-soft">{FOOD_LABEL[d.foodRule] || d.foodRule}{d.status === 'missed' && <b className="text-missed"> · Missed</b>}</p>
              {d.critical && <p className="text-[0.9rem] font-bold text-missed">Important medicine</p>}
            </div>
            {d.status === 'taken'
              ? <span className="pop flex shrink-0 items-center gap-1.5 font-bold text-taken"><Check className="size-6" />{d.lateCorrected ? 'Taken late' : 'Taken'}</span>
              : !readOnly && onTakeOne && m.doses.length > 1 && (
                <Button variant="quiet" size="sm" className="shrink-0" onClick={() => onTakeOne(d.id)} disabled={busy} aria-label={`Mark ${d.name} taken`}>Taken</Button>
              )}
          </li>
        ))}
      </ul>
      {m.status !== 'taken' && (
        <footer className="space-y-3 px-4 pb-4 pt-1 sm:px-5 sm:pb-5 sm:pt-2">
          {m.status === 'late' && ladder >= 1 && (
            <p className="flex items-start gap-2 text-[0.95rem] text-late">
              {ladder >= 2 ? <BellRing className="mt-0.5 size-5 shrink-0" /> : <Clock className="mt-0.5 size-5 shrink-0" />}
              {ladder >= 2 ? 'Your caregiver has been told. Taking it now still counts.' : 'Reminder sent again. Your caregiver will be told if it stays untaken.'}
            </p>
          )}
          {m.status === 'missed' && (
            <p className="flex items-start gap-2 text-[0.95rem] text-missed"><AlertTriangle className="mt-0.5 size-5 shrink-0" />Marked missed. If you did take it, tap below and it will be corrected. Do not take a double dose.</p>
          )}
          {!readOnly && onTakeAll && (
            <Button variant="taken" size="lg" className="w-full" onClick={onTakeAll} busy={busy}>
              <Check className="size-7" /> {m.doses.length > 1 ? `I took all ${m.doses.length}` : 'I took it'}
            </Button>
          )}
        </footer>
      )}
    </article>
  )
}
