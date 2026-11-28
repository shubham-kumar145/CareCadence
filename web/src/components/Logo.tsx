import { cx } from './ui'

export function Logo({ compact, className }: { compact?: boolean; className?: string }) {
  return (
    <div className={cx('flex items-center gap-2.5', className)}>
      <svg viewBox="0 0 64 64" className="size-10 shrink-0" aria-hidden>
        <rect width="64" height="64" rx="16" fill="#1E6B4E" />
        <path d="M10 40a22 22 0 0 1 44 0" fill="none" stroke="#FFD98A" strokeWidth="5" strokeLinecap="round" />
        <circle cx="20" cy="27" r="4.5" fill="#FFB27A" /><circle cx="32" cy="22" r="4.5" fill="#FFE38A" /><circle cx="44" cy="27" r="4.5" fill="#C9BEFA" />
        <rect x="10" y="46" width="44" height="5" rx="2.5" fill="#fff" opacity=".85" />
      </svg>
      {!compact && <div className="leading-tight"><p className="text-[1.3rem] font-bold tracking-tight">CareCadence</p><p className="text-[0.85rem] text-ink-soft">Medicine companion</p></div>}
      {compact && <p className="text-[1.15rem] font-bold tracking-tight">CareCadence</p>}
    </div>
  )
}
