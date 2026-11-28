import { useState } from 'react'
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { useInsights } from '../lib/hooks'
import { useSession } from '../lib/session'
import { Empty, PageTitle, Spinner, cx } from '../components/ui'

const LEVEL = {
  Low: { text: 'Steady', cls: 'text-taken', bg: 'bg-taken-soft', note: 'No action needed.' },
  Watch: { text: 'Watch', cls: 'text-late', bg: 'bg-late-soft', note: 'The caregiver gets a daily summary.' },
  High: { text: 'Needs attention', cls: 'text-missed', bg: 'bg-missed-soft', note: 'The caregiver is alerted now.' },
}

export default function Insights() {
  const [days, setDays] = useState(7)
  const { user } = useSession()
  const q = useInsights(days)
  if (q.isLoading) return <Spinner />
  const d = q.data
  if (!d) return <Empty title="Could not load progress" />
  const a = d.adherence
  const lv = LEVEL[a.level]
  const chart = d.series.map((s) => ({
    day: new Date(s.date + 'T00:00:00').toLocaleDateString(undefined, { weekday: 'short', day: 'numeric' }),
    'On time': s.onTime, Late: s.taken - s.onTime, Missed: s.missed,
  }))
  const comp = [
    { k: 'Late or missed doses', v: a.components.lateness, max: 0.5, c: 'bg-[#E0A21B]' },
    { k: 'Missed in a row', v: a.components.misses, max: 0.3, c: 'bg-missed' },
    { k: 'Uneven timing', v: a.components.irregular, max: 0.2, c: 'bg-[#8B7BE6]' },
  ]

  return (
    <div className="space-y-8">
      <PageTitle title="Progress" sub={user?.role === 'caregiver' ? 'How medicines are going, and why.' : 'How your medicines are going.'}
        action={
          <div className="flex rounded-2xl bg-line/50 p-1" role="group" aria-label="Period">
            {[7, 30].map((n) => <button key={n} onClick={() => setDays(n)} aria-pressed={days === n} className={cx('h-10 rounded-xl px-4 font-bold', days === n ? 'bg-surface shadow-sm' : 'text-ink-soft')}>{n} days</button>)}
          </div>
        } />

      <section className="grid gap-5 lg:grid-cols-[1.1fr_1fr]">
        <div className={cx('rounded-3xl p-6', lv.bg)}>
          <p className="font-bold">Adherence risk score</p>
          <p className="mt-1 flex items-baseline gap-3"><span className={cx('text-[3.4rem] font-bold leading-none', lv.cls)}>{a.ars.toFixed(2)}</span><span className={cx('text-[1.3rem] font-bold', lv.cls)}>{lv.text}</span></p>
          <p className="mt-2">{lv.note} Why: {a.reasons.join(', ')}.</p>
          <div className="mt-5 space-y-3">
            {comp.map((c) => (
              <div key={c.k}>
                <div className="flex justify-between text-[0.95rem]"><span>{c.k}</span><b>{c.v.toFixed(2)} <span className="font-normal text-ink-soft">of {c.max}</span></b></div>
                <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-surface"><div className={cx('h-full rounded-full', c.c)} style={{ width: `${(c.v / c.max) * 100}%` }} /></div>
              </div>
            ))}
          </div>
          <p className="mt-4 text-[0.85rem] text-ink-soft">Score = 0.5 × (1 − on-time rate) + 0.3 × misses in a row (up to 3) + 0.2 × timing spread (up to 60 min). Below 0.25 steady, 0.25–0.5 watch, above 0.5 needs attention.</p>
        </div>
        <dl className="grid grid-cols-2 gap-4">
          {[
            ['Taken', `${Math.round(a.dar * 100)}%`, `${a.taken} of ${a.due} doses`],
            ['On time', `${Math.round(a.otr * 100)}%`, 'within 30 min'],
            ['Missed in a row', String(a.missesInRow), a.missesInRow ? 'most recent doses' : 'none'],
            ['Timing spread', `${Math.round(a.delaySpread)} min`, 'how much taking time varies'],
          ].map(([k, v, s]) => (
            <div key={k} className="rounded-3xl border-2 border-line bg-surface p-5">
              <dt className="text-ink-soft">{k}</dt><dd className="mt-1 text-[2rem] font-bold leading-none">{v}</dd><dd className="mt-1.5 text-[0.9rem] text-ink-soft">{s}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="rounded-3xl border-2 border-line bg-surface p-5">
        <h2 className="text-[1.3rem] font-bold">Day by day</h2>
        <div className="mt-4 h-72">
          <ResponsiveContainer>
            <BarChart data={chart} margin={{ left: -18, right: 8 }}>
              <CartesianGrid vertical={false} stroke="var(--color-line)" />
              <XAxis dataKey="day" tick={{ fill: 'var(--color-ink-soft)', fontSize: 13 }} tickLine={false} axisLine={false} interval={days > 7 ? 3 : 0} />
              <YAxis allowDecimals={false} tick={{ fill: 'var(--color-ink-soft)', fontSize: 13 }} tickLine={false} axisLine={false} />
              <Tooltip cursor={{ fill: 'var(--color-line)', opacity: 0.4 }} contentStyle={{ borderRadius: 14, border: '2px solid var(--color-line)', background: 'var(--color-surface)', color: 'var(--color-ink)' }} />
              <Legend wrapperStyle={{ paddingTop: 8 }} />
              <Bar dataKey="On time" stackId="a" fill="#2F855A" isAnimationActive={false} />
              <Bar dataKey="Late" stackId="a" fill="#E0A21B" isAnimationActive={false} />
              <Bar dataKey="Missed" stackId="a" fill="#A93226" radius={[6, 6, 0, 0]} isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>

      <section className="grid items-start gap-5 lg:grid-cols-2">
        <div className="rounded-3xl border-2 border-line bg-surface p-5">
          <h2 className="text-[1.3rem] font-bold">Which time of day slips</h2>
          <ul className="mt-4 space-y-3">
            {d.moments.map((m) => (
              <li key={m.label}>
                <div className="flex justify-between"><span className="font-bold">{m.label}</span><span>{Math.round(m.otr * 100)}% on time</span></div>
                <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-line"><div className={cx('h-full rounded-full', m.otr >= 0.8 ? 'bg-taken' : m.otr >= 0.5 ? 'bg-[#E0A21B]' : 'bg-missed')} style={{ width: `${m.otr * 100}%` }} /></div>
              </li>
            ))}
            {!d.moments.length && <li className="text-ink-soft">No history yet.</li>}
          </ul>
        </div>
        <div className="rounded-3xl border-2 border-line bg-surface p-5">
          <h2 className="text-[1.3rem] font-bold">Refills</h2>
          <table className="mt-3 w-full text-left">
            <thead><tr className="text-[0.9rem] text-ink-soft"><th className="py-2 font-normal">Medicine</th><th className="font-normal">Days left</th><th className="font-normal">Reorder by</th></tr></thead>
            <tbody className="divide-y-2 divide-line">
              {d.refills.map((r) => (
                <tr key={r.id}><td className="py-2.5 font-bold">{r.name} <span className="font-normal text-ink-soft">{r.strength}</span></td><td>{r.daysLeft ?? '—'}</td>
                  <td className={r.status === 'Reorder now' ? 'font-bold text-missed' : r.status === 'Soon' ? 'font-bold text-late' : ''}>{r.status === 'Reorder now' ? 'Now' : r.reorderBy ? new Date(r.reorderBy).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : 'As needed'}</td></tr>
              ))}
            </tbody>
          </table>
          <p className="mt-3 text-[0.85rem] text-ink-soft">Days left = tablets in hand ÷ tablets a day. Reorder by = run-out date − (pharmacy days + spare days).</p>
        </div>
      </section>
    </div>
  )
}
