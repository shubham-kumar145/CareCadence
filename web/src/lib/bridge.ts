// Typed bridge between the web layer and the native Expo shell.
// Every message has a type, a version and an id. Only JSON objects with v === 1 are accepted.

export const BRIDGE_VERSION = 1

declare global {
  interface Window {
    ReactNativeWebView?: { postMessage: (msg: string) => void }
    __CC_BOOT__?: { accessToken?: string; refreshToken?: string; theme?: 'light' | 'dark'; textScale?: number; contrast?: 'normal' | 'high'; platform?: string }
  }
}

export type NativeRequest =
  | { type: 'lock.request'; reason: string }
  | { type: 'reminders.sync' }
  | { type: 'speak'; text: string }
  | { type: 'voice.listen' }
  | { type: 'qr.scan' }
  | { type: 'session.logout' }
  | { type: 'session.refresh' }
  | { type: 'session.login'; accessToken: string; refreshToken: string; user: { id: string; name: string; email: string; role: string } }
  | { type: 'app.settings' }
  | { type: 'theme.changed'; theme: 'light' | 'dark'; textScale: number; contrast: 'normal' | 'high' }

type Pending = { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: number }
const pending = new Map<string, Pending>()
const listeners = new Set<(msg: { type: string; [k: string]: unknown }) => void>()

export const isNative = () => typeof window !== 'undefined' && Boolean(window.ReactNativeWebView)

function onMessage(ev: MessageEvent | Event) {
  const raw = (ev as MessageEvent).data
  let msg: { v?: number; id?: string; type?: string; ok?: boolean; error?: string; [k: string]: unknown }
  try { msg = typeof raw === 'string' ? JSON.parse(raw) : raw } catch { return }
  if (!msg || msg.v !== BRIDGE_VERSION || typeof msg.type !== 'string') return
  if (msg.id && pending.has(msg.id)) {
    const p = pending.get(msg.id)!
    pending.delete(msg.id)
    clearTimeout(p.timer)
    if (msg.ok === false) p.reject(new Error(msg.error || 'Cancelled'))
    else p.resolve(msg)
    return
  }
  listeners.forEach((l) => l(msg as { type: string }))
}
if (typeof window !== 'undefined') {
  window.addEventListener('message', onMessage)
  document.addEventListener('message', onMessage as EventListener) // Android WebView
}

/** Send a request to the native shell and wait for its reply. */
export function nativeRequest<T = Record<string, unknown>>(req: NativeRequest, timeoutMs = 60000): Promise<T> {
  return new Promise((resolve, reject) => {
    if (!isNative()) return reject(new Error('Not inside the app'))
    const id = Math.random().toString(36).slice(2) + Date.now().toString(36)
    const timer = window.setTimeout(() => { pending.delete(id); reject(new Error('The phone did not answer')) }, timeoutMs)
    pending.set(id, { resolve: resolve as (v: unknown) => void, reject, timer })
    window.ReactNativeWebView!.postMessage(JSON.stringify({ v: BRIDGE_VERSION, id, ...req }))
  })
}

/** Fire-and-forget message to native. */
export function nativeNotify(req: NativeRequest) {
  if (isNative()) window.ReactNativeWebView!.postMessage(JSON.stringify({ v: BRIDGE_VERSION, ...req }))
}

export function onNativeMessage(fn: (msg: { type: string; [k: string]: unknown }) => void) {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}
