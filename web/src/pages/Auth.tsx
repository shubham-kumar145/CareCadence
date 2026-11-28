import { useState } from 'react'
import { api } from '../lib/api'
import { useSession } from '../lib/session'
import type { User } from '../lib/types'
import { Button, Field, Input, ErrorNote, cx } from '../components/ui'
import { Logo } from '../components/Logo'

type Mode = 'login' | 'register'

// The welcome pages use a calm teal so they feel distinct from the blue app inside.

export default function Auth() {
  const { login } = useSession()
  const [mode, setMode] = useState<Mode>('login')
  const [form, setForm] = useState({ name: '', email: '', password: '', role: 'elder' as 'elder' | 'caregiver' | 'doctor', age: '' })
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<unknown>(null)
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.value })

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true); setErr(null)
    try {
      const body = mode === 'login'
        ? { email: form.email, password: form.password }
        : { name: form.name, email: form.email, password: form.password, role: form.role, ...(form.age ? { age: Number(form.age) } : {}) }
      const r = await api<{ accessToken: string; refreshToken: string; user: User }>(`/auth/${mode}`, { body })
      login(r)
    } catch (e2) { setErr(e2) } finally { setBusy(false) }
  }
  const demo = (email: string) => setForm({ ...form, email, password: 'demo1234' })

  return (
    <div className="grid min-h-dvh lg:grid-cols-[1.1fr_1fr]">
      {/* left: the promise, drawn as the day */}
      <section className="relative hidden overflow-hidden bg-gradient-to-br from-[#0F766E] via-[#0B5F59] to-[#063B37] p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div aria-hidden className="pointer-events-none absolute -right-24 -top-24 size-96 rounded-full bg-white/10" />
        <div aria-hidden className="pointer-events-none absolute -left-20 bottom-40 size-72 rounded-full bg-[#5EEAD4]/10" />
        <Logo className="relative [&_p:last-child]:text-white/75" />
        <div className="relative">
          <p className="max-w-[16ch] text-[3.2rem] font-bold leading-[1.05] tracking-[-0.02em]">Seven alarms a day become four calm moments.</p>
          <p className="mt-5 max-w-md text-[1.15rem] text-white/85">Reminders that work without internet, a helper that explains itself and asks before it acts, and family told when a dose is missed.</p>
        </div>
        <ol className="relative grid grid-cols-4 gap-3" aria-label="Example day">
          {[['7:30 AM', 'Before breakfast', 'bg-dawn text-dawn-ink'], ['8:00 AM', 'With breakfast', 'bg-day text-day-ink'], ['8:00 PM', 'With dinner', 'bg-dusk text-dusk-ink'], ['9:30 PM', 'Bedtime', 'bg-[#053F3A] text-white ring-1 ring-white/20']].map(([t, l, c]) => (
            <li key={t} className={cx('rounded-2xl p-4 shadow-lg', c)}><p className="text-[1.25rem] font-bold">{t}</p><p className="text-[0.95rem]">{l}</p></li>
          ))}
        </ol>
      </section>

      <section className="flex items-center justify-center bg-[#F2FAF8] px-5 py-10 [[data-theme=dark]_&]:bg-paper">
        <div className="w-full max-w-md">
          <Logo className="mb-8 lg:hidden" />
          <h1 className="text-[2.1rem] font-bold leading-tight">{mode === 'login' ? 'Welcome back' : 'Create your account'}</h1>
          <p className="mt-1 text-ink-soft">{mode === 'login' ? 'Log in to see today\'s medicines.' : 'For the person taking medicines, or for a family caregiver.'}</p>

          <div className="mt-6 grid grid-cols-2 rounded-2xl bg-[#0F766E]/10 p-1" role="tablist">
            {(['login', 'register'] as Mode[]).map((m) => (
              <button key={m} role="tab" aria-selected={mode === m} onClick={() => { setMode(m); setErr(null) }}
                className={cx('h-11 rounded-xl font-bold', mode === m ? 'bg-surface text-[#0F766E] shadow-sm [[data-theme=dark]_&]:text-[#5EEAD4]' : 'text-ink-soft')}>{m === 'login' ? 'Log in' : 'Sign up'}</button>
            ))}
          </div>

          <form onSubmit={submit} className="mt-6 space-y-4">
            {mode === 'register' && (
              <>
                <fieldset>
                  <legend className="mb-1.5 font-bold">I am</legend>
                  <div className="grid grid-cols-3 gap-3">
                    {([['elder', 'Taking medicines', 'For myself'], ['caregiver', 'A caregiver', 'For a parent'], ['doctor', 'A doctor', 'For my patients']] as const).map(([v, t, s]) => (
                      <label key={v} className={cx('cursor-pointer rounded-2xl border-2 p-3.5', form.role === v ? 'border-[#0F766E] bg-[#0F766E]/5' : 'border-line')}>
                        <input type="radio" name="role" value={v} checked={form.role === v} onChange={() => setForm({ ...form, role: v })} className="sr-only" />
                        <p className="font-bold leading-tight">{t}</p><p className="mt-0.5 text-[0.85rem] text-ink-soft">{s}</p>
                      </label>
                    ))}
                  </div>
                </fieldset>
                <Field label="Full name"><Input value={form.name} onChange={set('name')} autoComplete="name" required minLength={2} /></Field>
                {form.role === 'elder' && <Field label="Age" hint="Optional"><Input type="number" inputMode="numeric" min={1} max={120} value={form.age} onChange={set('age')} /></Field>}
              </>
            )}
            <Field label="Email"><Input type="email" value={form.email} onChange={set('email')} autoComplete="email" required /></Field>
            <Field label="Password" hint={mode === 'register' ? 'At least 6 characters' : undefined}>
              <Input type="password" value={form.password} onChange={set('password')} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} required minLength={mode === 'register' ? 6 : 1} />
            </Field>
            <ErrorNote error={err} />
            <Button type="submit" size="lg" variant="teal" busy={busy} className="w-full">{mode === 'login' ? 'Log in' : 'Create account'}</Button>
          </form>

          {mode === 'login' && (
            <div className="mt-8 rounded-2xl border-2 border-[#0F766E]/20 bg-surface p-4">
              <p className="font-bold">Demo accounts</p>
              <p className="text-[0.9rem] text-ink-soft">Password for all: demo1234</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button variant="quiet" size="sm" onClick={() => demo('elder@demo.in')}>Kamla (elder)</Button>
                <Button variant="quiet" size="sm" onClick={() => demo('caregiver@demo.in')}>Rahul (caregiver)</Button>
                <Button variant="quiet" size="sm" onClick={() => demo('elder2@demo.in')}>Ramesh (elder)</Button>
                <Button variant="quiet" size="sm" onClick={() => demo('doctor@demo.in')}>Dr. Mehta (doctor)</Button>
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  )
}
