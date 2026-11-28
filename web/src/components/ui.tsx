import { createContext, useCallback, useContext, useEffect, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from 'react'
import { LoaderCircle, X } from 'lucide-react'

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ')

type Variant = 'primary' | 'quiet' | 'ghost' | 'danger' | 'taken' | 'teal'
const VARIANTS: Record<Variant, string> = {
  primary: 'bg-indigo text-paper hover:bg-indigo-hover',
  quiet: 'bg-surface text-ink border-2 border-line hover:border-ink-soft',
  ghost: 'text-ink hover:bg-line/50',
  danger: 'bg-missed text-paper hover:opacity-90',
  taken: 'bg-taken text-paper hover:opacity-90',
  teal: 'bg-[#0F766E] text-white hover:bg-[#115E59]', // welcome / login pages
}
export function Button({ variant = 'primary', size = 'md', busy, className, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'md' | 'lg'; busy?: boolean }) {
  const sizes = { sm: 'h-10 px-4 text-[0.9rem]', md: 'h-12 px-5', lg: 'h-16 px-7 text-[1.15rem]' }
  return (
    <button {...rest} disabled={rest.disabled || busy}
      className={cx('inline-flex items-center justify-center gap-2 rounded-xl font-bold transition-colors disabled:opacity-50', VARIANTS[variant], sizes[size], className)}>
      {busy && <LoaderCircle className="size-5 animate-spin" aria-hidden />}
      {children}
    </button>
  )
}

export function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block font-bold">{label}</span>
      {children}
      {hint && !error && <span className="mt-1 block text-[0.9rem] text-ink-soft">{hint}</span>}
      {error && <span className="mt-1 block text-[0.9rem] font-bold text-missed">{error}</span>}
    </label>
  )
}
const inputCls = 'w-full h-12 rounded-xl border-2 border-line bg-surface px-3.5 text-ink placeholder:text-ink-soft/70 focus:border-indigo outline-none'
export const Input = (p: InputHTMLAttributes<HTMLInputElement>) => <input {...p} className={cx(inputCls, p.className)} />
export const Select = (p: SelectHTMLAttributes<HTMLSelectElement>) => <select {...p} className={cx(inputCls, 'pr-8', p.className)} />

export function Spinner({ label = 'Loading' }: { label?: string }) {
  return <div className="flex items-center gap-3 py-10 text-ink-soft" role="status"><LoaderCircle className="size-6 animate-spin" /> {label}…</div>
}

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="rounded-2xl border-2 border-dashed border-line px-6 py-10 text-center">
      <p className="text-[1.2rem] font-bold">{title}</p>
      {children && <div className="mx-auto mt-2 max-w-md text-ink-soft">{children}</div>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  )
}

export function ErrorNote({ error }: { error: unknown }) {
  if (!error) return null
  return <p role="alert" className="rounded-xl bg-missed-soft px-4 py-3 font-bold text-missed">{(error as Error).message}</p>
}

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null
    ref.current?.querySelector<HTMLElement>('input,select,textarea,button')?.focus()
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', k)
    return () => { window.removeEventListener('keydown', k); prev?.focus() }
  }, [onClose])
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-[#0B1A13]/55 p-0 sm:items-center sm:p-6" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div ref={ref} role="dialog" aria-modal="true" aria-label={title}
        className={cx('max-h-[92vh] w-full overflow-y-auto rounded-t-3xl bg-surface p-6 shadow-2xl sm:rounded-3xl', wide ? 'sm:max-w-2xl' : 'sm:max-w-md')}>
        <div className="mb-4 flex items-start justify-between gap-4">
          <h2 className="text-[1.35rem] font-bold leading-tight">{title}</h2>
          <button onClick={onClose} className="-m-2 rounded-lg p-2 hover:bg-line/50" aria-label="Close"><X className="size-6" /></button>
        </div>
        {children}
      </div>
    </div>
  )
}

// ---------------- toasts ----------------
type Toast = { id: number; text: string; tone: 'ok' | 'error' }
const ToastCtx = createContext<(text: string, tone?: 'ok' | 'error') => void>(() => {})
export function ToastProvider({ children }: { children: ReactNode }) {
  const [list, setList] = useState<Toast[]>([])
  const push = useCallback((text: string, tone: 'ok' | 'error' = 'ok') => {
    const id = Date.now() + Math.random()
    setList((l) => [...l, { id, text, tone }])
    setTimeout(() => setList((l) => l.filter((t) => t.id !== id)), 4200)
  }, [])
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-24 z-[60] flex flex-col items-center gap-2 px-4 md:bottom-6">
        {list.map((t) => (
          <div key={t.id} className={cx('pop pointer-events-auto max-w-md rounded-2xl px-5 py-3 font-bold shadow-lg', t.tone === 'ok' ? 'bg-ink text-paper' : 'bg-missed text-paper')}>{t.text}</div>
        ))}
      </div>
    </ToastCtx.Provider>
  )
}
export const useToast = () => useContext(ToastCtx)

export function PageTitle({ title, sub, action }: { title: string; sub?: ReactNode; action?: ReactNode }) {
  return (
    <header className="mb-4 flex flex-wrap items-end justify-between gap-3 sm:mb-6 sm:gap-4">
      <div>
        <h1 className="text-[1.75rem] font-bold leading-tight tracking-[-0.01em] sm:text-[2.3rem]">{title}</h1>
        {sub && <p className="mt-1 text-[1rem] text-ink-soft sm:text-[1.05rem]">{sub}</p>}
      </div>
      {action}
    </header>
  )
}
