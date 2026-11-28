import { useEffect, useRef, useState, type ReactNode } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router'
import { Bell, CalendarClock, ChartLine, ChevronDown, FileHeart, LogOut, Menu, Pill, ScrollText, Settings, Sparkles, Sun, Users, X } from 'lucide-react'
import { useSession } from '../lib/session'
import { useNotices } from '../lib/hooks'
import { isNative } from '../lib/bridge'
import { Button, Modal, cx } from './ui'
import { firstName } from '../lib/format'
import { Logo } from './Logo'
import { AllergyStrip } from './AllergyAlert'

type Item = { to: string; label: string; icon: ReactNode; end?: boolean }

export function Shell() {
  const { user, circle, elderId, setElderId, logout } = useSession()
  const notices = useNotices()
  const [more, setMore] = useState(false)
  const [askLogout, setAskLogout] = useState(false)
  const nav = useNavigate()
  const loc = useLocation()
  const caregiver = user?.role === 'caregiver' || user?.role === 'doctor' // both look after linked patients
  const doctor = user?.role === 'doctor'
  const ic = 'size-6'

  const items: Item[] = [
    ...(caregiver ? [{ to: '/', label: doctor ? 'Patients' : 'Home', icon: <Users className={ic} />, end: true }] : []),
    ...(doctor ? [{ to: '/history', label: 'Medical history', icon: <FileHeart className={ic} /> }] : []),
    { to: caregiver ? '/today' : '/', label: 'Today', icon: <Sun className={ic} />, end: true },
    { to: '/medicines', label: 'Medicines', icon: <Pill className={ic} /> },
    { to: '/assistant', label: 'Helper', icon: <Sparkles className={ic} /> },
    { to: '/plan', label: 'Daily plan', icon: <CalendarClock className={ic} /> },
    ...(doctor ? [] : [{ to: '/history', label: 'Medical history', icon: <FileHeart className={ic} /> }]),
    { to: '/insights', label: 'Progress', icon: <ChartLine className={ic} /> },
    { to: '/alerts', label: 'Alerts', icon: <Bell className={ic} /> },
    { to: '/log', label: 'Activity log', icon: <ScrollText className={ic} /> },
    { to: '/settings', label: 'Settings', icon: <Settings className={ic} /> },
  ]
  const at = (to: string) => items.find((i) => i.to === to)!
  const bottom = doctor ? [at('/'), at('/history'), at('/medicines'), at('/insights')]
    : caregiver ? [at('/'), at('/today'), at('/medicines'), at('/assistant')] : [at('/'), at('/medicines'), at('/assistant'), at('/insights')]
  const rest = items.filter((i) => !bottom.includes(i))
  const elderName = caregiver ? circle.find((c) => c.elderId === elderId)?.name : user?.name
  const unread = notices.data?.unread || 0

  const link = (i: Item, compact = false) => (
    <NavLink key={i.to} to={i.to} end={i.end} onClick={() => setMore(false)}
      className={({ isActive }) => cx(
        compact ? 'flex min-w-0 flex-1 flex-col items-center gap-1 py-1.5 text-[0.8rem] font-bold leading-none' : 'flex items-center gap-3 rounded-xl px-3.5 py-2.5 font-bold',
        isActive ? (compact ? 'text-indigo' : 'bg-indigo text-paper') : 'text-ink-soft hover:text-ink hover:bg-line/40', compact && 'hover:bg-transparent')}>
      {({ isActive }) => (
        <>
          {/* phone: the active tab gets a soft pill behind its icon, so it is easy to see where you are */}
          <span className={cx('relative', compact && 'grid h-8 w-14 place-items-center rounded-full transition-colors', compact && isActive && 'bg-indigo/15')}>{i.icon}{i.to === '/alerts' && unread > 0 && <span className="absolute -right-2 -top-1.5 grid size-5 place-items-center rounded-full bg-missed text-[0.7rem] text-paper">{unread}</span>}</span>
          <span className={cx(compact && 'max-w-full truncate')}>{i.label}</span>
        </>
      )}
    </NavLink>
  )

  return (
    <div className="min-h-dvh md:grid md:grid-cols-[260px_1fr]">
      {/* sidebar (desktop) */}
      <aside className="sticky top-0 hidden h-dvh self-start flex-col border-r-2 border-line bg-surface px-4 py-6 md:flex">
        <Logo className="mb-8 px-2" />
        <nav className="flex flex-1 flex-col gap-1" aria-label="Main">{items.map((i) => link(i))}</nav>
        <div className="mt-6 border-t-2 border-line pt-4">
          <p className="px-2 font-bold">{user?.name}</p>
          <p className="px-2 text-[0.9rem] text-ink-soft">{doctor ? 'Doctor' : caregiver ? 'Caregiver' : 'Your account'}</p>
          {!isNative() && <button onClick={() => setAskLogout(true)} className="mt-3 flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 font-bold text-ink-soft hover:bg-line/40"><LogOut className="size-5" />Log out</button>}
        </div>
      </aside>

      <div className="min-w-0 pb-28 md:pb-10">
        {/* top bar */}
        <div className="sticky top-0 z-30 border-b-2 border-line bg-paper/90 backdrop-blur">
          <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
            <div className="md:hidden"><Logo compact /></div>
            {caregiver && circle.length > 0 ? (
              <label className="flex min-w-0 items-center gap-2">
                <span className="hidden text-ink-soft sm:inline">{doctor ? 'Patient' : 'Caring for'}</span>
                <select value={elderId || ''} onChange={(e) => setElderId(e.target.value)} className="h-11 min-w-0 rounded-xl border-2 border-line bg-surface px-3 font-bold">
                  {circle.map((c) => <option key={c.elderId} value={c.elderId}>{c.name}</option>)}
                </select>
              </label>
            ) : <p className="hidden font-bold md:block">{elderName}</p>}
            <div className="flex items-center gap-1.5">
              <button onClick={() => nav('/alerts')} className="relative rounded-full p-2.5 hover:bg-line/50" aria-label={`Alerts, ${unread} unread`}>
                <Bell className="size-6" />
                {unread > 0 && <span className="absolute right-0.5 top-0.5 grid size-5 place-items-center rounded-full bg-missed text-[0.7rem] font-bold text-paper">{unread}</span>}
              </button>
              <AccountMenu name={user?.name || ''} email={user?.email || ''} role={doctor ? 'Doctor' : caregiver ? 'Caregiver' : 'Elder'} onSettings={() => nav('/settings')} onLogout={isNative() ? undefined : () => setAskLogout(true)} />
            </div>
          </div>
        </div>
        {!(caregiver && loc.pathname === '/') && <AllergyStrip />}
        <main key={loc.pathname} className="mx-auto max-w-5xl px-4 pt-4 sm:px-6 sm:pt-6"><Outlet /></main>
      </div>

      {/* bottom bar (phone / WebView) */}
      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-40 flex border-t-2 border-line bg-surface/95 px-1 pb-[max(env(safe-area-inset-bottom),8px)] pt-2 shadow-[0_-6px_20px_-12px_rgba(28,43,35,.25)] backdrop-blur md:hidden">
        {bottom.map((i) => link(i, true))}
        <button onClick={() => setMore(true)} className="flex min-w-0 flex-1 flex-col items-center gap-1 py-1.5 text-[0.8rem] font-bold leading-none text-ink-soft">
          <span className="relative grid h-8 w-14 place-items-center"><Menu className="size-6" />{unread > 0 && <span className="absolute -right-2 -top-1.5 size-3 rounded-full bg-missed" />}</span>More
        </button>
      </nav>
      {more && (
        <div className="fixed inset-0 z-50 bg-[#0B1A13]/50 md:hidden" onClick={() => setMore(false)}>
          <div className="absolute inset-x-0 bottom-0 rounded-t-3xl bg-surface p-5 pb-8" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-center justify-between"><p className="text-[1.2rem] font-bold">More</p><button onClick={() => setMore(false)} aria-label="Close" className="p-2"><X className="size-6" /></button></div>
            <nav className="grid gap-1">{rest.map((i) => link(i))}</nav>
            {!isNative() && <button onClick={() => { setMore(false); setAskLogout(true) }} className="mt-2 flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 font-bold text-ink-soft"><LogOut className="size-5" />Log out</button>}
          </div>
        </div>
      )}
      {askLogout && (
        <Modal title="Log out of CareCadence?" onClose={() => setAskLogout(false)}>
          <p className="text-[1.05rem] text-ink-soft">Your medicines and reminders stay saved. You can log in again any time with your email and password.</p>
          <div className="mt-6 flex gap-3">
            <Button variant="quiet" className="flex-1" onClick={() => setAskLogout(false)}>Stay logged in</Button>
            <Button variant="danger" className="flex-1" onClick={() => { setAskLogout(false); logout() }}><LogOut className="size-5" />Log out</Button>
          </div>
        </Modal>
      )}
    </div>
  )
}

const initials = (name: string) => name.split(/\s+/).filter((w) => w && !/^(dr|mr|mrs|ms|prof)\.?$/i.test(w)).slice(0, 2).map((w) => w[0].toUpperCase()).join('') || '?'

function AccountMenu({ name, email, role, onSettings, onLogout }: { name: string; email: string; role: string; onSettings: () => void; onLogout?: () => void }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const click = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    window.addEventListener('mousedown', click); window.addEventListener('keydown', key)
    return () => { window.removeEventListener('mousedown', click); window.removeEventListener('keydown', key) }
  }, [open])
  const item = 'flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left font-bold hover:bg-line/50'
  return (
    <div ref={ref} className="relative">
      <button onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open} aria-label={`Account: ${name}`}
        className="flex items-center gap-2 rounded-full border-2 border-line bg-surface py-1 pl-1 pr-2.5 hover:border-ink-soft">
        <span className="grid size-9 place-items-center rounded-full bg-indigo text-[0.9rem] font-bold text-paper">{initials(name)}</span>
        <span className="hidden max-w-40 truncate font-bold sm:block">{firstName(name)}</span>
        <ChevronDown className={cx('size-4 text-ink-soft transition-transform', open && 'rotate-180')} />
      </button>
      {open && (
        <div role="menu" className="pop absolute right-0 top-[calc(100%+0.5rem)] z-50 w-72 rounded-2xl border-2 border-line bg-surface p-2 shadow-xl">
          <div className="flex items-center gap-3 border-b-2 border-line px-3 pb-3 pt-2">
            <span className="grid size-11 shrink-0 place-items-center rounded-full bg-indigo font-bold text-paper">{initials(name)}</span>
            <div className="min-w-0">
              <p className="truncate font-bold">{name}</p>
              <p className="truncate text-[0.88rem] text-ink-soft">{email}</p>
              <span className="mt-1 inline-block rounded-full bg-dusk px-2 py-0.5 text-[0.75rem] font-bold text-dusk-ink">{role}</span>
            </div>
          </div>
          <div className="pt-2">
            <button role="menuitem" className={item} onClick={() => { setOpen(false); onSettings() }}><Settings className="size-5 text-ink-soft" />Settings</button>
            {onLogout && <button role="menuitem" className={cx(item, 'text-missed hover:bg-missed-soft')} onClick={() => { setOpen(false); onLogout() }}><LogOut className="size-5" />Log out</button>}
          </div>
        </div>
      )}
    </div>
  )
}

