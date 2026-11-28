import Constants from 'expo-constants'
import * as SecureStore from 'expo-secure-store'
import { kvGet, kvSet } from './db'

// Server address: set on the login screen (saved), or EXPO_PUBLIC_API_URL, or app.json extra.apiUrl
const DEFAULT_URL = (process.env.EXPO_PUBLIC_API_URL || (Constants.expoConfig?.extra as { apiUrl?: string } | undefined)?.apiUrl || 'http://192.168.1.10:4000').replace(/\/$/, '')
export const getServer = () => kvGet<string>('server', DEFAULT_URL)
export const setServer = (u: string) => kvSet('server', u.trim().replace(/\/$/, ''))
export const apiBase = () => `${getServer()}/api`
export const webBase = () => getServer() // the API serves the built web app

export interface Tokens { accessToken: string; refreshToken: string }
let tokens: Tokens | null = null

export async function loadTokens() {
  const raw = await SecureStore.getItemAsync('cc.tokens')
  tokens = raw ? JSON.parse(raw) : null
  return tokens
}
export async function saveTokens(t: Tokens | null) {
  tokens = t
  if (t) await SecureStore.setItemAsync('cc.tokens', JSON.stringify(t))
  else await SecureStore.deleteItemAsync('cc.tokens')
}
export const getTokens = () => tokens

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message) }
}

let onLoggedOut: (() => void) | null = null
export const setOnLoggedOut = (fn: () => void) => { onLoggedOut = fn }

export async function refresh(): Promise<boolean> {
  if (!tokens?.refreshToken) return false
  try {
    const r = await fetch(`${apiBase()}/auth/refresh`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ refreshToken: tokens.refreshToken }) })
    if (!r.ok) return false
    const j = await r.json()
    await saveTokens({ accessToken: j.accessToken, refreshToken: j.refreshToken })
    return true
  } catch { return false }
}

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown; headers?: Record<string, string>; timeoutMs?: number } = {}, retried = false): Promise<T> {
  const headers: Record<string, string> = { 'content-type': 'application/json', ...(opts.headers || {}) }
  if (tokens?.accessToken) headers.authorization = `Bearer ${tokens.accessToken}`
  let res: Response
  try {
    res = await fetch(apiBase() + path, {
      method: opts.method || (opts.body ? 'POST' : 'GET'), headers,
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      signal: AbortSignal.timeout(opts.timeoutMs ?? 12000),
    })
  } catch {
    throw new ApiError(0, 'No internet connection')
  }
  if (res.status === 401 && !retried && !path.startsWith('/auth/login')) {
    if (await refresh()) return api<T>(path, opts, true)
    await saveTokens(null)
    onLoggedOut?.()
  }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new ApiError(res.status, data.error || 'Something went wrong')
  return data as T
}
