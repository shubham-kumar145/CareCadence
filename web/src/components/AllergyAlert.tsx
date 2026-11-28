import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router'
import { ShieldAlert, TriangleAlert } from 'lucide-react'
import { api } from '../lib/api'
import { useSession } from '../lib/session'
import { useAllergies } from '../lib/hooks'
import type { AllergyMatch, Severity } from '../lib/types'
import { cx } from './ui'

export const SEVERITY: Record<Severity, { label: string; cls: string; dot: string }> = {
  'life-threatening': { label: 'Life-threatening', cls: 'bg-missed text-paper', dot: 'bg-missed' },
  severe: { label: 'Severe', cls: 'bg-missed text-paper', dot: 'bg-missed' },
  moderate: { label: 'Moderate', cls: 'bg-late text-paper', dot: 'bg-late' },
  mild: { label: 'Mild', cls: 'bg-late-soft text-late', dot: 'bg-late' },
  unknown: { label: 'Severity not known', cls: 'bg-missed-soft text-missed', dot: 'bg-missed' },
}

export function SeverityPill({ s, className }: { s: Severity; className?: string }) {
  return <span className={cx('inline-block rounded-full px-2.5 py-0.5 text-[0.8rem] font-bold', SEVERITY[s].cls, className)}>{SEVERITY[s].label}</span>
}

/** Red strip under the top bar on every page while the person has an active allergy. Cannot be dismissed. */
export function AllergyStrip() {
  const { user } = useSession()
  const q = useAllergies()
  const active = (q.data?.allergies || []).filter((a) => a.status === 'active')
  if (!active.length) return null
  const doctor = user?.role === 'doctor'
  return (
    <div role="alert" aria-label="Medicine allergy alert" className="border-b-2 border-missed bg-missed-soft">
      <div className="mx-auto flex max-w-5xl items-center gap-2 px-4 py-2 sm:gap-3 sm:px-6 sm:py-2.5">
        <span className="flex shrink-0 items-center gap-1.5 font-bold text-missed"><ShieldAlert className="size-5 shrink-0" /><span className="hidden sm:inline">{doctor ? 'ALLERGY ALERT' : 'Allergy alert'}</span><span className="sm:hidden">Allergy</span></span>
        <ul className="flex min-w-0 flex-1 gap-1.5 overflow-x-auto [scrollbar-width:none] sm:flex-wrap">
          {active.map((a) => (
            <li key={a.id} className="flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-surface px-2.5 py-0.5 text-[0.92rem] font-bold text-missed ring-1 ring-missed/40">
              <span className={cx('size-2 rounded-full', SEVERITY[a.severity].dot)} />{a.medicine}
              <span className="hidden font-normal text-ink-soft sm:inline">· {SEVERITY[a.severity].label.toLowerCase()}</span>
            </li>
          ))}
        </ul>
        <Link to="/history?tab=allergies" className="shrink-0 text-[0.92rem] font-bold text-missed underline underline-offset-2">Details</Link>
      </div>
    </div>
  )
}

/** Live check while typing a medicine name (debounced). */
export function useAllergyCheck(names: string[]) {
  const { elderId } = useSession()
  const key = names.map((n) => n.trim()).filter((n) => n.length >= 3).join('|')
  const [debounced, setDebounced] = useState(key)
  useEffect(() => { const t = setTimeout(() => setDebounced(key), 350); return () => clearTimeout(t) }, [key])
  return useQuery({
    queryKey: ['allergy-check', elderId, debounced],
    enabled: Boolean(elderId && debounced),
    queryFn: async () => {
      const out: AllergyMatch[] = []
      for (const n of debounced.split('|')) {
        const r = await api<{ matches: AllergyMatch[] }>(`/allergies/check?medicine=${encodeURIComponent(n)}`, { elderId })
        out.push(...r.matches.map((m) => ({ ...m, prescribed: n })))
      }
      return out
    },
    staleTime: 30_000,
  })
}

/**
 * The warning shown when a medicine matches a recorded allergy.
 * It cannot be skipped: going ahead needs a tick and a written reason, and both are logged.
 */
export function AllergyMatchAlert({ matches, reason, onReason, confirmed, onConfirm }: {
  matches: AllergyMatch[]; reason: string; onReason: (s: string) => void; confirmed: boolean; onConfirm: (v: boolean) => void
}) {
  if (!matches.length) return null
  const meds = [...new Set(matches.map((m) => m.prescribed).filter(Boolean))]
  return (
    <div role="alert" className="pop overflow-hidden rounded-2xl border-2 border-missed">
      <div className="flex items-center gap-3 bg-missed px-4 py-3 text-paper">
        <TriangleAlert className="size-7 shrink-0" />
        <p className="text-[1.1rem] font-bold leading-snug">Allergy alert{meds.length ? `: ${meds.join(', ')}` : ''}</p>
      </div>
      <div className="space-y-3 bg-missed-soft p-4">
        <ul className="space-y-2">
          {matches.map((m, i) => (
            <li key={m.id + i} className="rounded-xl bg-surface p-3">
              <p className="flex flex-wrap items-center gap-2 font-bold">Recorded allergy: {m.medicine} <SeverityPill s={m.severity} />{m.status === 'resolved' && <span className="text-[0.85rem] font-normal text-ink-soft">(marked resolved)</span>}</p>
              {m.reaction && <p className="mt-0.5">Reaction: {m.reaction}</p>}
              <p className="text-[0.92rem] text-ink-soft">{m.prescribed ? `${m.prescribed} ` : ''}{m.why}.</p>
            </li>
          ))}
        </ul>
        <label className="flex items-start gap-3 font-bold">
          <input type="checkbox" checked={confirmed} onChange={(e) => onConfirm(e.target.checked)} className="mt-1 size-5 accent-[#A93226]" />
          I have read this allergy and still want to go ahead.
        </label>
        {confirmed && (
          <label className="block">
            <span className="mb-1 block font-bold">Why is it safe in this case? <span className="font-normal text-ink-soft">(saved in the activity log, and the family is told)</span></span>
            <textarea value={reason} onChange={(e) => onReason(e.target.value)} rows={2} required minLength={5} maxLength={300}
              className="w-full rounded-xl border-2 border-missed/50 bg-surface px-3 py-2 outline-none focus:border-missed" placeholder="e.g. Different medicine family, checked with the specialist" />
          </label>
        )}
      </div>
    </div>
  )
}

export const overrideReady = (matches: AllergyMatch[], confirmed: boolean, reason: string) => !matches.length || (confirmed && reason.trim().length >= 5)
