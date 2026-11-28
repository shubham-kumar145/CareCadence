// The web layer inside the app: medicines, forms, search, dashboards and the AI helper.
// It talks to the native shell through a typed, versioned bridge that only accepts our own web address.
import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, View } from 'react-native'
import { WebView, type WebViewMessageEvent, type WebViewProps, type WebViewNavigation } from 'react-native-webview'

// react-native-webview's class typing does not accept `ref` with the React 19.3 types; same component, typed for refs.
const WV = WebView as unknown as React.ComponentType<WebViewProps & { ref?: React.Ref<WebView> }>
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { getTokens, refresh, webBase } from '../api'
import { getLockProof } from '../lock'
import { say, syncReminders } from '../reminders'
import { listenOnce } from '../voice'
import { Btn, T, usePrefs } from '../ui'

export interface CareHandle { open: (path: string) => void }
type Msg = { v: number; id?: string; type: string; [k: string]: unknown }

export const CareScreen = forwardRef<CareHandle, { path: string; onLogout: () => void; scanQr: () => Promise<string> }>(function CareScreen({ path, onLogout, scanQr }, ref) {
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
  const boot = `window.__CC_BOOT__ = ${JSON.stringify({ accessToken: t?.accessToken, refreshToken: t?.refreshToken, theme: mode, textScale: prefs.textScale, contrast: prefs.contrast, platform: 'app' })}; true;`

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
      }
    } catch (err) {
      reply(m.id, { ok: false, error: (err as Error).message || 'Cancelled' })
    }
  }

  if (failed) {
    return (
      <View style={{ flex: 1, backgroundColor: p.paper, padding: 24, paddingTop: insets.top + 40, gap: 14 }}>
        <T bold size={24}>Can't open this screen</T>
        <T color={p.inkSoft}>These screens need the internet. Your reminders and the Today tab still work offline.</T>
        <Btn title="Try again" onPress={() => { setFailed(false); setUrl(webBase() + path + `?t=${Date.now()}`) }} />
      </View>
    )
  }

  return (
    <View style={{ flex: 1, backgroundColor: p.paper, paddingTop: insets.top }}>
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
