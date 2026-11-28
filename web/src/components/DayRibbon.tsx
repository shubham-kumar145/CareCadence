import type { Moment } from '../lib/types'
import { toneFor } from '../lib/format'

const START = 5 * 60
const END = 24 * 60
const W = 1000
const H = 215
const BASE = 150
const LIFT = 105

const xOf = (min: number) => ((Math.min(END, Math.max(START, min)) - START) / (END - START)) * W
const yOf = (min: number) => BASE - LIFT * Math.sin(Math.PI * ((Math.min(END, Math.max(START, min)) - START) / (END - START)))
const toMin = (hhmm: string) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m }

const FILL: Record<string, string> = { dawn: '#FFB27A', day: '#F5C842', dusk: '#9B8CF0', night: '#1F4D3F' }

/** The day drawn as the sun's path. Each moment sits on the arc at its time; "now" is a marker. */
export function DayRibbon({ moments, now }: { moments: Moment[]; now: string }) {
  const nowMin = toMin(now)
  const path = Array.from({ length: 61 }, (_, i) => {
    const m = START + ((END - START) * i) / 60
    return `${i ? 'L' : 'M'}${xOf(m).toFixed(1)},${yOf(m).toFixed(1)}`
  }).join(' ')
  const pastPath = Array.from({ length: 61 }, (_, i) => {
    const m = START + ((Math.min(nowMin, END) - START) * i) / 60
    return `${i ? 'L' : 'M'}${xOf(m).toFixed(1)},${yOf(m).toFixed(1)}`
  }).join(' ')
  const nowX = (xOf(nowMin) / W) * 100

  return (
    <>
    {/* Phone: the arc's labels would be tiny, so show one large tile per medicine time instead. */}
    <ol className="grid gap-2 sm:hidden" style={{ gridTemplateColumns: `repeat(${Math.min(moments.length, 4)}, minmax(0, 1fr))` }} aria-label="Your day">
      {moments.map((m) => {
        const tone = toneFor(m.time, m.label)
        const done = m.status === 'taken'; const missed = m.status === 'missed'; const late = m.status === 'late'
        return (
          <li key={m.time} className={`flex flex-col items-center gap-1 rounded-2xl border-2 px-1 py-2 text-center ${done ? 'border-taken/40 bg-taken-soft' : missed ? 'border-missed/40 bg-missed-soft' : late ? 'border-late bg-late-soft' : 'border-line bg-surface'}`}>
            <span className="grid size-8 place-items-center rounded-full text-[0.95rem] font-bold" style={{ background: done ? '#2F855A' : missed ? '#B3261E' : FILL[tone], color: done || missed || tone === 'night' ? '#fff' : '#1C2B23' }}>
              {done ? '✓' : missed ? '✕' : m.doses.length}
            </span>
            <span className="text-[0.95rem] font-bold leading-tight">{m.timeLabel.replace(':00', '')}</span>
            <span className="text-[0.75rem] font-bold leading-tight text-ink-soft">{done ? 'Taken' : missed ? 'Missed' : late ? 'Due now' : 'Later'}</span>
          </li>
        )
      })}
    </ol>
    <figure className="relative hidden select-none sm:block" aria-label="Your day">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-hidden>
        <path d={path} fill="none" stroke="currentColor" strokeOpacity=".18" strokeWidth="6" strokeLinecap="round" strokeDasharray="2 12" className="text-ink" />
        {nowMin > START && <path d={pastPath} fill="none" stroke="#F2A541" strokeWidth="6" strokeLinecap="round" />}
        <line x1="0" x2={W} y1={BASE + 22} y2={BASE + 22} className="stroke-line" strokeWidth="2" />
        {[6, 9, 12, 15, 18, 21].map((h) => (
          <text key={h} x={xOf(h * 60)} y={BASE + 52} textAnchor="middle" className="fill-ink-soft" style={{ fontSize: 26, fontFamily: 'inherit' }}>
            {h === 12 ? 'Noon' : `${((h + 11) % 12) + 1}${h < 12 ? 'am' : 'pm'}`}
          </text>
        ))}
        {moments.map((m) => {
          const t = toMin(m.time)
          const x = xOf(t); const y = yOf(t)
          const tone = toneFor(m.time, m.label)
          const done = m.status === 'taken'
          const missed = m.status === 'missed'
          return (
            <g key={m.time}>
              <line x1={x} x2={x} y1={y + 20} y2={BASE + 22} className="stroke-line" strokeWidth="2" />
              <circle cx={x} cy={y} r="24" fill={done ? '#2F855A' : missed ? '#B3261E' : FILL[tone]} stroke="var(--color-surface)" strokeWidth="5" />
              {done && <path d={`M${x - 8},${y} l6,6 l11,-12`} stroke="#fff" strokeWidth="4" fill="none" strokeLinecap="round" strokeLinejoin="round" />}
              {missed && <path d={`M${x - 6},${y - 6} l12,12 M${x + 6},${y - 6} l-12,12`} stroke="#fff" strokeWidth="4" strokeLinecap="round" />}
              {!done && !missed && <text x={x} y={y + 8} textAnchor="middle" fill={tone === 'night' ? '#fff' : '#1C2B23'} style={{ fontSize: 24, fontWeight: 700, fontFamily: 'inherit' }}>{m.doses.length}</text>}
            </g>
          )
        })}
      </svg>
      {nowMin >= START && nowMin <= END && (
        <div className="now-marker pointer-events-none absolute top-[4%] h-[78%] w-0.5 -translate-x-1/2 bg-[#F2A541]" style={{ left: `${nowX}%` }}>
          <span className="absolute -top-1 left-1/2 -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-full bg-[#F2A541] px-2.5 py-0.5 text-[0.8rem] font-bold text-[#1C2B23]">Now</span>
        </div>
      )}
      <figcaption className="sr-only">{moments.map((m) => `${m.timeLabel} ${m.label}: ${m.status}`).join('. ')}</figcaption>
    </figure>
    </>
  )
}
