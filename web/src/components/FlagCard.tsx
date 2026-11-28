import { Stethoscope } from 'lucide-react'
import type { Flag } from '../lib/types'

/** Flags, never verdicts: every flag says who to ask. */
export function FlagCard({ flag }: { flag: Flag }) {
  return (
    <div className="flex gap-3 rounded-2xl border-2 border-late/50 bg-late-soft p-4">
      <Stethoscope className="mt-0.5 size-6 shrink-0 text-late" aria-hidden />
      <div>
        <p className="font-bold text-late">Ask your {flag.who === 'doctor' ? 'doctor or pharmacist' : 'pharmacist'}</p>
        <p className="mt-0.5">{flag.message}</p>
        <p className="mt-1 text-[0.85rem] text-ink-soft">{flag.title} · Rulebook {flag.rulebook} (sample, pharmacist review needed)</p>
      </div>
    </div>
  )
}
