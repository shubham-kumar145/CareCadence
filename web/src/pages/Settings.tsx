import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { QRCodeSVG } from 'qrcode.react'
import { Link } from 'react-router'
import { FileHeart, Moon, QrCode, Smartphone, Sun, UserMinus } from 'lucide-react'
import { api } from '../lib/api'
import { useSession } from '../lib/session'
import { isNative, nativeNotify, nativeRequest } from '../lib/bridge'
import { Button, Field, Input, PageTitle, cx, useToast, ErrorNote } from '../components/ui'

export default function Settings() {
  const { user, prefs, setPrefs, circle, refetchMe, logout } = useSession()
  const caregiver = user?.role !== 'elder' // caregivers and doctors join someone else's circle
  return (
    <div className="space-y-5 sm:space-y-8">
      <PageTitle title="Settings" />
      <Display prefs={prefs} setPrefs={setPrefs} />
      {caregiver ? <JoinCircle onJoined={refetchMe} doctor={user?.role === 'doctor'} /> : <ShareCode />}
      <Circle circle={circle} caregiver={caregiver} onChanged={refetchMe} />
      {!caregiver && <Profile />}
      {isNative() && (
        <Section title="Phone settings" sub="Fingerprint unlock, a test reminder and other settings of this phone.">
          <Button variant="quiet" onClick={() => nativeNotify({ type: 'app.settings' })}><Smartphone className="size-5" />Open phone settings</Button>
        </Section>
      )}
      <Button variant="quiet" onClick={logout}>Log out</Button>
    </div>
  )
}

function Section({ title, sub, children }: { title: string; sub?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border-2 border-line bg-surface p-4 sm:rounded-3xl sm:p-5">
      <h2 className="text-[1.3rem] font-bold">{title}</h2>
      {sub && <p className="text-ink-soft">{sub}</p>}
      <div className="mt-4">{children}</div>
    </section>
  )
}

function Display({ prefs, setPrefs }: { prefs: ReturnType<typeof useSession>['prefs']; setPrefs: ReturnType<typeof useSession>['setPrefs'] }) {
  const seg = (active: boolean) => cx('flex h-12 flex-1 items-center justify-center gap-2 rounded-xl font-bold', active ? 'bg-surface shadow-sm' : 'text-ink-soft')
  return (
    <Section title="Display" sub="Make text bigger or switch to dark mode.">
      <div className="grid gap-5 sm:grid-cols-3">
        <div><p className="mb-1.5 font-bold">Theme</p><div className="flex rounded-2xl bg-line/50 p-1">
          <button className={seg(prefs.theme === 'light')} onClick={() => setPrefs({ theme: 'light' })} aria-pressed={prefs.theme === 'light'}><Sun className="size-5" />Light</button>
          <button className={seg(prefs.theme === 'dark')} onClick={() => setPrefs({ theme: 'dark' })} aria-pressed={prefs.theme === 'dark'}><Moon className="size-5" />Dark</button>
        </div></div>
        <div><p className="mb-1.5 font-bold">Text size</p><div className="flex rounded-2xl bg-line/50 p-1">
          {[[1, 'A'], [1.15, 'A+'], [1.3, 'A++']].map(([v, l]) => <button key={v} className={seg(prefs.textScale === v)} onClick={() => setPrefs({ textScale: v as number })} aria-pressed={prefs.textScale === v} style={{ fontSize: `${(v as number) * 1}rem` }}>{l}</button>)}
        </div></div>
        <div><p className="mb-1.5 font-bold">Contrast</p><div className="flex rounded-2xl bg-line/50 p-1">
          <button className={seg(prefs.contrast === 'normal')} onClick={() => setPrefs({ contrast: 'normal' })} aria-pressed={prefs.contrast === 'normal'}>Normal</button>
          <button className={seg(prefs.contrast === 'high')} onClick={() => setPrefs({ contrast: 'high' })} aria-pressed={prefs.contrast === 'high'}>High</button>
        </div></div>
      </div>
    </Section>
  )
}

function ShareCode() {
  const q = useQuery({ queryKey: ['linkcode'], queryFn: () => api<{ code: string; expiresAt: string; qr: string }>('/care/code'), enabled: false })
  return (
    <Section title="Add a caregiver or doctor" sub="Your caregiver or doctor scans this QR code, or types the code. It works for 15 minutes. A doctor can then see your medical history and allergies.">
      {q.data ? (
        <div className="flex flex-wrap items-center gap-6">
          <div className="rounded-2xl bg-white p-4"><QRCodeSVG value={q.data.qr} size={180} fgColor="#1C2B23" /></div>
          <div>
            <p className="text-ink-soft">Code</p>
            <p className="text-[2.6rem] font-bold tracking-[0.18em]">{q.data.code}</p>
            <p className="text-ink-soft">Valid until {new Date(q.data.expiresAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}</p>
            <Button variant="quiet" className="mt-3" onClick={() => q.refetch()}>New code</Button>
          </div>
        </div>
      ) : <Button onClick={() => q.refetch()} busy={q.isFetching}><QrCode className="size-5" />Show my QR code</Button>}
    </Section>
  )
}

function JoinCircle({ onJoined, doctor }: { onJoined: () => void; doctor?: boolean }) {
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<unknown>(null)
  const toast = useToast()
  const qc = useQueryClient()
  async function join(c: string) {
    setBusy(true); setErr(null)
    try {
      const r = await api<{ elderName: string }>('/care/link', { body: { code: c } })
      toast(doctor ? `${r.elderName} is now in your patient list` : `You now care for ${r.elderName}`); setCode(''); onJoined(); qc.invalidateQueries({ queryKey: ['elders'] })
    } catch (e) { setErr(e) } finally { setBusy(false) }
  }
  async function scan() {
    try {
      const r = await nativeRequest<{ data: string }>({ type: 'qr.scan' })
      const parsed = JSON.parse(r.data)
      if (parsed.t !== 'carecadence-link') throw new Error('This is not a CareCadence code')
      await join(parsed.code)
    } catch (e) { if ((e as Error).message !== 'Cancelled') setErr(e) }
  }
  return (
    <Section title={doctor ? 'Add a patient' : 'Join a care circle'} sub={doctor ? 'Ask the patient to open Settings and show their QR code. You will see their medical history, allergies and medicines.' : 'Ask the person you care for to open Settings and show their QR code.'}>
      <form onSubmit={(e) => { e.preventDefault(); join(code) }} className="flex flex-wrap items-end gap-3">
        {isNative() && <Button type="button" onClick={scan}><QrCode className="size-5" />Scan QR code</Button>}
        <div className="w-48"><Field label="Or type the code"><Input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} maxLength={8} className="tracking-[0.15em] font-bold" placeholder="ABC123" /></Field></div>
        <Button type="submit" variant="quiet" busy={busy} disabled={code.length < 4}>Join</Button>
      </form>
      <div className="mt-3"><ErrorNote error={err} /></div>
    </Section>
  )
}

function Circle({ circle, caregiver, onChanged }: { circle: ReturnType<typeof useSession>['circle']; caregiver: boolean; onChanged: () => void }) {
  const toast = useToast()
  const qc = useQueryClient()
  if (!circle.length) return null
  async function remove(id: string, name: string) {
    if (!confirm(caregiver ? `Stop seeing ${name}'s records?` : `Remove ${name}? They will no longer see your medicines or medical history.`)) return
    try { await api(`/care/links/${id}`, { method: 'DELETE' }); toast(caregiver ? 'Removed from your list' : `${name} no longer has access`); onChanged(); qc.invalidateQueries({ queryKey: ['elders'] }) }
    catch (e) { toast((e as Error).message, 'error') }
  }
  const label = (role?: string) => role === 'doctor' ? 'Doctor' : role === 'viewer' ? 'View only' : caregiver ? 'Can edit' : 'Caregiver'
  return (
    <Section title={caregiver ? 'People you look after' : 'Your care circle'} sub={caregiver ? undefined : 'Everyone here can see your medicines and medical history. Remove anyone at any time.'}>
      <ul className="divide-y-2 divide-line">
        {circle.map((c) => (
          <li key={c.elderId || c.caregiverId} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0"><p className="font-bold">{c.name}</p>{c.email && <p className="break-all text-ink-soft">{c.email}{c.phone ? ` · ${c.phone}` : ''}</p>}</div>
            <div className="flex shrink-0 items-center gap-2">
              <span className={cx('rounded-full px-3 py-1 text-[0.9rem] font-bold', c.role === 'doctor' ? 'bg-dusk text-dusk-ink' : 'bg-paper')}>{label(c.role)}</span>
              <Button size="sm" variant="ghost" aria-label={`Remove ${c.name}`} onClick={() => remove((c.elderId || c.caregiverId)!, c.name)}><UserMinus className="size-4" />{caregiver ? 'Leave' : 'Remove'}</Button>
            </div>
          </li>
        ))}
      </ul>
    </Section>
  )
}

function Profile() {
  const { user, refetchMe } = useSession()
  const [f, setF] = useState({ name: '', age: '', phone: '', conditions: '', allergies: '', doctorName: '', doctorPhone: '', emName: '', emPhone: '' })
  const [busy, setBusy] = useState(false)
  const toast = useToast()
  useEffect(() => {
    if (user) setF({ name: user.name, age: user.age ? String(user.age) : '', phone: user.phone || '', conditions: user.conditions || '', allergies: user.allergies.join(', '), doctorName: user.doctor?.name || '', doctorPhone: user.doctor?.phone || '', emName: user.emergencyContact?.name || '', emPhone: user.emergencyContact?.phone || '' })
  }, [user])
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value })
  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true)
    try {
      await api('/me', { method: 'PUT', body: { name: f.name, ...(f.age ? { age: Number(f.age) } : {}), phone: f.phone, conditions: f.conditions, doctor: { name: f.doctorName, phone: f.doctorPhone }, emergencyContact: { name: f.emName, phone: f.emPhone } } })
      toast('Profile saved'); refetchMe()
    } catch (e2) { toast((e2 as Error).message, 'error') } finally { setBusy(false) }
  }
  return (
    <Section title="Profile" sub="Health notes are encrypted before they are saved.">
      <form onSubmit={save} className="grid gap-4 sm:grid-cols-2">
        <Field label="Name"><Input value={f.name} onChange={set('name')} required /></Field>
        <div className="grid grid-cols-2 gap-3"><Field label="Age"><Input type="number" value={f.age} onChange={set('age')} /></Field><Field label="Phone"><Input value={f.phone} onChange={set('phone')} /></Field></div>
        <Field label="Health conditions" hint="Only you and your caregivers see this"><Input value={f.conditions} onChange={set('conditions')} /></Field>
        <div><p className="mb-1.5 font-bold">Medicine allergies</p><Link to="/history?tab=allergies"><Button type="button" variant="quiet" className="w-full justify-start"><FileHeart className="size-5 text-missed" />{user?.allergies.length ? 'See and manage allergies' : 'Add an allergy'}</Button></Link><span className="mt-1 block text-[0.9rem] text-ink-soft">With reaction and severity, in Medical history.</span></div>
        <div className="grid grid-cols-2 gap-3"><Field label="Doctor"><Input value={f.doctorName} onChange={set('doctorName')} /></Field><Field label="Doctor's phone"><Input value={f.doctorPhone} onChange={set('doctorPhone')} /></Field></div>
        <div className="grid grid-cols-2 gap-3"><Field label="Emergency contact"><Input value={f.emName} onChange={set('emName')} /></Field><Field label="Their phone"><Input value={f.emPhone} onChange={set('emPhone')} /></Field></div>
        <div className="sm:col-span-2"><Button type="submit" busy={busy}>Save profile</Button></div>
      </form>
    </Section>
  )
}
