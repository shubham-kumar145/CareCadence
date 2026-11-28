import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api, getTokens, setTokens, setLockHandler, type Tokens } from './api'
import { isNative, nativeNotify, nativeRequest, onNativeMessage } from './bridge'
import type { User, CircleMember } from './types'
import { LockDialog } from '../components/LockDialog'

// ---------------- display preferences ----------------
export interface Prefs { theme: 'light' | 'dark'; textScale: number; contrast: 'normal' | 'high' }
const PREFS_KEY = 'cc.prefs'
function loadPrefs(): Prefs {
  const boot = window.__CC_BOOT__
  let saved: Partial<Prefs> = {}
  try { saved = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}') } catch { /* ignore */ }
  return {
    theme: boot?.theme || saved.theme || 'light', // light by default; dark only when chosen in Settings
    textScale: boot?.textScale || saved.textScale || 1,
    contrast: boot?.contrast || saved.contrast || 'normal',
  }
}
function applyPrefs(p: Prefs) {
  const el = document.documentElement
  el.dataset.theme = p.theme
  el.dataset.contrast = p.contrast
  el.style.setProperty('--app-scale', String(p.textScale))
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', p.theme === 'dark' ? '#0D1813' : '#F3F7F1')
}

// ---------------- session ----------------
interface Session {
  user: User | null
  circle: CircleMember[]
  loading: boolean
  elderId: string | null // which elder we are looking at (caregivers can switch)
  setElderId: (id: string) => void
  login: (t: Tokens & { user: User }) => void
  logout: () => void
  prefs: Prefs
  setPrefs: (p: Partial<Prefs>) => void
  refetchMe: () => void
}
const Ctx = createContext<Session | null>(null)

export function SessionProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient()
  const [hasToken, setHasToken] = useState(Boolean(getTokens()))
  const [prefs, setPrefsState] = useState<Prefs>(loadPrefs)
  const [elderId, setElderIdState] = useState<string | null>(() => localStorage.getItem('cc.elder'))

  useEffect(() => { applyPrefs(prefs) }, [prefs])

  const me = useQuery({
    queryKey: ['me'], enabled: hasToken, retry: 1,
    queryFn: () => api<{ user: User; circle: CircleMember[] }>('/me'),
  })

  const logout = useCallback(() => {
    const t = getTokens()
    if (t) api('/auth/logout', { body: { refreshToken: t.refreshToken } }).catch(() => {})
    setTokens(null); setHasToken(false); qc.clear()
    localStorage.removeItem('cc.elder')
    // Next login starts on the home page, not the page we left.
    window.history.replaceState(null, '', '/')
    nativeNotify({ type: 'session.logout' })
  }, [qc])

  useEffect(() => {
    const h = () => { setHasToken(false); qc.clear(); window.history.replaceState(null, '', '/') }
    window.addEventListener('cc:logout', h)
    return () => window.removeEventListener('cc:logout', h)
  }, [qc])

  // Native shell can push new prefs or tokens at any time
  useEffect(() => onNativeMessage((m) => {
    if (m.type === 'prefs') setPrefsState((p) => ({ ...p, ...(m.prefs as Partial<Prefs>) }))
    if (m.type === 'refresh') qc.invalidateQueries()
  }), [qc])

  // qc.clear() does not reset an observer's last result, so the token decides who is logged in.
  // (Without this, Log out kept showing the page until a refresh.)
  const user = hasToken ? me.data?.user ?? null : null
  const circle = hasToken ? me.data?.circle ?? [] : []
  // Default elder: self for elders, first linked elder for caregivers
  const effectiveElder = user?.role === 'elder' ? user.id : (elderId && circle.some((c) => c.elderId === elderId) ? elderId : circle[0]?.elderId ?? null)

  const value = useMemo<Session>(() => ({
    user, circle, loading: hasToken && me.isLoading,
    elderId: effectiveElder,
    setElderId: (id) => { localStorage.setItem('cc.elder', id); setElderIdState(id); qc.invalidateQueries({ predicate: (q) => q.queryKey[0] !== 'me' }) },
    login: (t) => {
      setTokens({ accessToken: t.accessToken, refreshToken: t.refreshToken })
      // Inside the phone app: hand the session to the native shell, which owns reminders and the fingerprint lock.
      nativeNotify({ type: 'session.login', accessToken: t.accessToken, refreshToken: t.refreshToken, user: { id: t.user.id, name: t.user.name, email: t.user.email, role: t.user.role } })
      qc.setQueryData(['me'], { user: t.user, circle: [] }); setHasToken(true); qc.invalidateQueries({ queryKey: ['me'] }) },
    logout,
    prefs,
    setPrefs: (p) => setPrefsState((old) => {
      const next = { ...old, ...p }
      localStorage.setItem(PREFS_KEY, JSON.stringify(next))
      nativeNotify({ type: 'theme.changed', ...next })
      return next
    }),
    refetchMe: () => { me.refetch() },
  }), [user, circle, hasToken, me, effectiveElder, logout, prefs, qc])

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useSession() {
  const s = useContext(Ctx)
  if (!s) throw new Error('SessionProvider missing')
  return s
}

// ---------------- caregiver lock ----------------
interface LockState { reason: string; resolve: (proof: string) => void; reject: (e: Error) => void }
const LockCtx = createContext<{ state: LockState | null; close: () => void } | null>(null)

export function LockProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<LockState | null>(null)
  const ref = useRef(state)
  ref.current = state

  useEffect(() => {
    setLockHandler(async (reason) => {
      if (isNative()) {
        // Fingerprint / face check on the phone. The phone returns a one-time proof.
        try {
          const r = await nativeRequest<{ proof: string }>({ type: 'lock.request', reason })
          if (r.proof) return r.proof
        } catch (e) {
          if ((e as Error).message === 'Cancelled') throw e
          /* fall back to password */
        }
      }
      return new Promise<string>((resolve, reject) => setState({ reason, resolve, reject }))
    })
    return () => setLockHandler(null)
  }, [])

  const close = () => { ref.current?.reject(new Error('Cancelled')); setState(null) }
  return <LockCtx.Provider value={{ state, close: () => setState(null) }}>{children}<LockDialogHost onCancel={close} /></LockCtx.Provider>
}

export const useLockState = () => useContext(LockCtx)!

function LockDialogHost({ onCancel }: { onCancel: () => void }) {
  const ctx = useContext(LockCtx)!
  if (!ctx.state) return null
  const s = ctx.state
  return <LockDialog reason={s.reason} onCancel={onCancel} onProof={(p) => { s.resolve(p); ctx.close() }} />
}
