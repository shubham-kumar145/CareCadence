// The whole app screen: the CareCadence web app, exactly as it looks on a phone browser.
// Native features (fingerprint lock, offline reminders, voice, read-aloud, QR) answer it through the bridge.
// It talks to the native shell through a typed, versioned bridge that only accepts our own web address.
import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, View } from 'react-native'
import { WebView, type WebViewMessageEvent, type WebViewProps, type WebViewNavigation } from 'react-native-webview'

import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { getTokens, refresh, webBase, type Tokens } from '../api'
import { getLockProof } from '../lock'
import { say, syncReminders } from '../reminders'
import { listenOnce } from '../voice'
import { usePrefs } from '../ui'

// react-native-webview's class typing does not accept `ref` with the React 19.3 types; same component, typed for refs.
const WV = WebView as unknown as React.ComponentType<WebViewProps & { ref?: React.Ref<WebView> }>

export interface CareHandle { open: (path: string) => void }
type Msg = { v: number; id?: string; type: string; [k: string]: unknown }

type User = { id: string; name: string; email: string; role: string }
export const CareScreen = forwardRef<CareHandle, {
  path: string; onLogout: () => void; scanQr: () => Promise<string>
  onLogin: (t: Tokens, user: User) => void; onSettings: () => void
  /** shown when the web app cannot load (offline): the saved Today screen, or a sign-in hint */
  offline: (retry: () => void) => React.ReactNode
}>(function CareScreen({ path, onLogout, scanQr, onLogin, onSettings, offline }, ref) {
  const { p, prefs, mode, setPrefs } = usePrefs()
  const insets = useSafeAreaInsets()
  const web = useRef<WebView>(null)
  const [failed, setFailed] = useState(false)
  const [url, setUrl] = useState(webBase() + path)
  const origin = useMemo(() => webBase().replace(/^(https?:\/\/[^/]+).*$/, '$1'), [])

  useImperativeHandle(ref, () => ({ open: (to) => { setUrl(`${webBase()}${to}${to.includes('?') ? '&' : '?'}t=${Date.now()}`) } }), [])

  // push display prefs to the web layer when they change
  useEffect(() => {
    web.current?.postMessage(JSON.stringify({ v: 1, type: 'prefs', prefs: { theme: mode, textScale: prefs.textScale, contrast: prefs.contrast } }))
  }, [mode, prefs.textScale, prefs.contrast])

  const t = getTokens()
  const boot = `${t ? '' : "try{localStorage.removeItem('cc.session')}catch(e){}"} window.__CC_BOOT__ = ${JSON.stringify({ accessToken: t?.accessToken, refreshToken: t?.refreshToken, theme: mode, textScale: prefs.textScale, contrast: prefs.contrast, platform: 'app' })}; true;`

  const reply = (id: string | undefined, body: Record<string, unknown>) => {
    if (!id) return
    web.current?.postMessage(JSON.stringify({ v: 1, id, type: 'reply', ...body }))
  }

  async function onMessage(e: WebViewMessageEvent) {
    if (!e.nativeEvent.url.startsWith(origin)) return // origin lock
    let m: Msg
    try { m = JSON.parse(e.nativeEvent.data) } catch { return }
    if (m.v !== 1 || typeof m.type !== 'string') return
    try {
      switch (m.type) {
        case 'lock.request': {
          const proof = await getLockProof(String(m.reason || 'Confirm this change'))
          return proof ? reply(m.id, { ok: true, proof }) : reply(m.id, { ok: false, error: 'NotSetUp' })
        }
        case 'session.refresh': {
          const ok = await refresh()
          const tk = getTokens()
          return ok && tk ? reply(m.id, { ok: true, ...tk }) : reply(m.id, { ok: false, error: 'LoggedOut' })
        }
        case 'reminders.sync': await syncReminders(); return reply(m.id, { ok: true })
        case 'speak': say(String(m.text || '')); return reply(m.id, { ok: true })
        case 'voice.listen': return reply(m.id, { ok: true, text: await listenOnce() })
        case 'qr.scan': return reply(m.id, { ok: true, data: await scanQr() })
        case 'theme.changed': setPrefs({ theme: m.theme as 'light' | 'dark', textScale: Number(m.textScale) || prefs.textScale, contrast: m.contrast as 'normal' | 'high' }); return
        case 'session.logout': onLogout(); return
        case 'session.login': {
          const u = m.user as User | undefined
          if (typeof m.accessToken === 'string' && typeof m.refreshToken === 'string' && u?.id) onLogin({ accessToken: m.accessToken, refreshToken: m.refreshToken }, u)
          return
        }
        case 'app.settings': onSettings(); return
      }
    } catch (err) {
      reply(m.id, { ok: false, error: (err as Error).message || 'Cancelled' })
    }
  }

  const retry = () => { setFailed(false); setUrl(webBase() + path + `${path.includes('?') ? '&' : '?'}t=${Date.now()}`) }
  if (failed) return <>{offline(retry)}</>

  return (
    <View style={{ flex: 1, backgroundColor: p.paper, paddingTop: insets.top, paddingBottom: insets.bottom }}>
      <WV
        ref={web}
        source={{ uri: url }}
        injectedJavaScriptBeforeContentLoaded={boot}
        onMessage={onMessage}
        originWhitelist={[origin + '*']}
        onShouldStartLoadWithRequest={(r: WebViewNavigation) => r.url.startsWith(origin) || r.url === 'about:blank'}
        onError={() => setFailed(true)}
        onHttpError={(e: { nativeEvent: { statusCode: number } }) => { if (e.nativeEvent.statusCode >= 500) setFailed(true) }}
        startInLoadingState
        renderLoading={() => <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: p.paper }}><ActivityIndicator size="large" color={p.indigo} /></View>}
        mediaPlaybackRequiresUserAction={false}
        allowsBackForwardNavigationGestures
        setSupportMultipleWindows={false}
        style={{ backgroundColor: p.paper }}
      />
    </View>
  )
})
