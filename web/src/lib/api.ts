// API client with token refresh and the caregiver-lock retry.

import { isNative, nativeRequest } from './bridge'

const BASE = (import.meta.env.VITE_API_URL as string | undefined) || '/api'
const KEY = 'cc.session'

export interface Tokens { accessToken: string; refreshToken: string }

let tokens: Tokens | null = (() => {
  const boot = typeof window !== 'undefined' ? window.__CC_BOOT__ : undefined
  if (boot?.accessToken && boot.refreshToken) return { accessToken: boot.accessToken, refreshToken: boot.refreshToken }
  try { return JSON.parse(localStorage.getItem(KEY) || 'null') } catch { return null }
})()

export const getTokens = () => tokens
export function setTokens(t: Tokens | null) {
  tokens = t
  try { if (t) localStorage.setItem(KEY, JSON.stringify(t)); else localStorage.removeItem(KEY) } catch { /* storage may be blocked */ }
}

export class ApiError extends Error {
  status: number
  details?: unknown
  constructor(status: number, message: string, details?: unknown) { super(message); this.status = status; this.details = details }
}

let lockHandler: ((reason: string) => Promise<string>) | null = null
/** The LockProvider registers how to get a one-time lock proof (fingerprint in the app, password on the web). */
export const setLockHandler = (fn: typeof lockHandler) => { lockHandler = fn }

let refreshing: Promise<boolean> | null = null
async function refresh(): Promise<boolean> {
  // Inside the app, the phone owns the session (refresh tokens rotate), so ask it for a fresh token.
  if (isNative()) {
    try {
      const r = await nativeRequest<{ accessToken: string; refreshToken: string }>({ type: 'session.refresh' }, 15000)
      if (r.accessToken) { setTokens({ accessToken: r.accessToken, refreshToken: r.refreshToken }); return true }
    } catch { /* fall through */ }
    return false
  }
  if (!tokens?.refreshToken) return false
  refreshing ||= fetch(`${BASE}/auth/refresh`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ refreshToken: tokens.refreshToken }) })
    .then(async (r) => { if (!r.ok) return false; const j = await r.json(); setTokens({ accessToken: j.accessToken, refreshToken: j.refreshToken }); return true })
    .catch(() => false)
    .finally(() => { setTimeout(() => { refreshing = null }, 0) })
  return refreshing
}

type Opts = { method?: string; body?: unknown; lockReason?: string; elderId?: string | null }

export async function api<T = unknown>(path: string, opts: Opts = {}, retried = false, proof?: string): Promise<T> {
  let url = BASE + path
  if (opts.elderId) url += (url.includes('?') ? '&' : '?') + 'elderId=' + encodeURIComponent(opts.elderId)
  const headers: Record<string, string> = { 'content-type': 'application/json' }
  if (tokens?.accessToken) headers.authorization = `Bearer ${tokens.accessToken}`
  if (proof) headers['x-lock-proof'] = proof
  let res: Response
  try {
    res = await fetch(url, { method: opts.method || (opts.body ? 'POST' : 'GET'), headers, body: opts.body ? JSON.stringify(opts.body) : undefined })
  } catch {
    throw new ApiError(0, 'No internet connection. Your last saved data is shown.')
  }
  if (res.status === 401 && !retried && tokens?.refreshToken && !path.startsWith('/auth/')) {
    if (await refresh()) return api<T>(path, opts, true, proof)
    setTokens(null)
    window.dispatchEvent(new Event('cc:logout'))
  }
  const data = await res.json().catch(() => ({}))
  if (res.status === 428 && lockHandler && !proof) {
    const p = await lockHandler(opts.lockReason || 'Confirm this change')
    return api<T>(path, opts, retried, p)
  }
  if (!res.ok) throw new ApiError(res.status, data.error || 'Something went wrong', data.details)
  return data as T
}

/** Same session + lock handling as api(), for files: download as a Blob, or upload raw bytes. */
export async function apiFile(path: string, opts: { method?: 'GET' | 'POST'; body?: Blob; elderId?: string | null; lockReason?: string } = {}, retried = false, proof?: string): Promise<{ blob?: Blob; data?: unknown }> {
  let url = BASE + path
  if (opts.elderId) url += (url.includes('?') ? '&' : '?') + 'elderId=' + encodeURIComponent(opts.elderId)
  const headers: Record<string, string> = {}
  if (tokens?.accessToken) headers.authorization = `Bearer ${tokens.accessToken}`
  if (opts.body) headers['content-type'] = opts.body.type || 'application/octet-stream'
  if (proof) headers['x-lock-proof'] = proof
  let res: Response
  try { res = await fetch(url, { method: opts.method || 'GET', headers, body: opts.body }) } catch { throw new ApiError(0, 'No internet connection. Please try again.') }
  if (res.status === 401 && !retried && tokens?.refreshToken) {
    if (await refresh()) return apiFile(path, opts, true, proof)
    setTokens(null); window.dispatchEvent(new Event('cc:logout'))
  }
  if (res.status === 428 && lockHandler && !proof) return apiFile(path, opts, retried, await lockHandler(opts.lockReason || 'Confirm this change'))
  if (!res.ok) { const j = await res.json().catch(() => ({})); throw new ApiError(res.status, j.error || 'Something went wrong', j.details) }
  if ((res.headers.get('content-type') || '').includes('application/json')) return { data: await res.json() }
  return { blob: await res.blob() }
}
