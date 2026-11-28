import { useCallback, useEffect, useRef, useState } from 'react'
import { ActivityIndicator, AppState, Pressable, View } from 'react-native'
import { StatusBar } from 'expo-status-bar'
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context'
import * as Notifications from 'expo-notifications'
import { useFonts, AtkinsonHyperlegible_400Regular, AtkinsonHyperlegible_700Bold } from '@expo-google-fonts/atkinson-hyperlegible'
import Ionicons from '@expo/vector-icons/Ionicons'
import { api, loadTokens, saveTokens, setOnLoggedOut, getTokens } from './src/api'
import { kvSet, wipeAll, kvGet } from './src/db'
import { registerDevice } from './src/lock'
import { flushOutbox, getPushToken, handleResponse, say, setupNotifications, syncReminders } from './src/reminders'
import { PrefsProvider, T, Btn, usePrefs } from './src/ui'
import { LoginScreen } from './src/screens/LoginScreen'
import { TodayScreen } from './src/screens/TodayScreen'
import { CareScreen, type CareHandle } from './src/screens/CareScreen'
import { ProfileScreen } from './src/screens/ProfileScreen'
import { QrScanner } from './src/screens/QrScanner'
import { unlockApp } from './src/lock'

type Tab = 'today' | 'care' | 'profile'

export default function App() {
  const [fonts] = useFonts({ AtkinsonHyperlegible_400Regular, AtkinsonHyperlegible_700Bold })
  if (!fonts) return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator size="large" /></View>
  return (
    <SafeAreaProvider>
      <PrefsProvider>
        <Root />
      </PrefsProvider>
    </SafeAreaProvider>
  )
}

function Root() {
  const { p, mode, prefs } = usePrefs()
  const [state, setState] = useState<'boot' | 'login' | 'locked' | 'ready'>('boot')

  const logout = useCallback(async () => {
    const t = getTokens()
    if (t) api('/auth/logout', { body: { refreshToken: t.refreshToken } }).catch(() => {})
    await Notifications.cancelAllScheduledNotificationsAsync()
    await saveTokens(null)
    wipeAll()
    setState('login')
  }, [])

  useEffect(() => {
    setOnLoggedOut(() => setState('login'))
    ;(async () => {
      const t = await loadTokens()
      if (!t) return setState('login')
      setState(prefs.unlockOnOpen ? 'locked' : 'ready')
    })()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // After login: refresh profile, register this phone for push, set up reminders.
  const afterLogin = useCallback(async () => {
    try {
      await setupNotifications()
      const me = await api<{ user: { id: string; name: string; email: string; role: string } }>('/me')
      kvSet('user', me.user)
      const pushToken = await getPushToken()
      await registerDevice({ pushToken })
    } catch { /* offline is fine */ }
    syncReminders()
  }, [])

  useEffect(() => { if (state === 'ready') afterLogin() }, [state, afterLogin])

  if (state === 'boot') return <View style={{ flex: 1, backgroundColor: p.paper }} />
  return (
    <>
      <StatusBar style={mode === 'dark' ? 'light' : 'dark'} />
      {state === 'login' && <LoginScreen onDone={() => setState('ready')} />}
      {state === 'locked' && <Locked onUnlock={() => setState('ready')} />}
      {state === 'ready' && <Main onLogout={logout} />}
    </>
  )
}

function Locked({ onUnlock }: { onUnlock: () => void }) {
  const { p } = usePrefs()
  const tryUnlock = useCallback(async () => { if (await unlockApp()) onUnlock() }, [onUnlock])
  useEffect(() => { tryUnlock() }, [tryUnlock])
  return (
    <View style={{ flex: 1, backgroundColor: p.night, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 20 }}>
      <Ionicons name="finger-print" size={88} color={p.nightInk} />
      <T bold size={26} color={p.nightInk}>CareCadence is locked</T>
      <Btn title="Unlock" onPress={tryUnlock} style={{ alignSelf: 'stretch' }} />
    </View>
  )
}

function Main({ onLogout }: { onLogout: () => void }) {
  const { p } = usePrefs()
  const insets = useSafeAreaInsets()
  const [tab, setTab] = useState<Tab>('today')
  const [carePath, setCarePath] = useState('/medicines')
  const care = useRef<CareHandle>(null)
  const [scanning, setScanning] = useState(false)
  const scanResolver = useRef<{ resolve: (s: string) => void; reject: (e: Error) => void } | null>(null)

  const openCare = (path: string) => { setCarePath(path); setTab('care'); care.current?.open(path) }

  // Notification taps and the Taken / Snooze buttons
  useEffect(() => {
    const r = Notifications.addNotificationResponseReceivedListener((resp) => {
      handleResponse(resp)
      if (resp.actionIdentifier === Notifications.DEFAULT_ACTION_IDENTIFIER) setTab('today')
    })
    // Read the reminder aloud when it arrives while the app is open
    const rc = Notifications.addNotificationReceivedListener((n) => {
      const d = n.request.content.data as { say?: string }
      if (d?.say) say(d.say)
    })
    const last = Notifications.getLastNotificationResponse()
    if (last) handleResponse(last)
    // When the app comes back to the front, send offline taps and refresh reminders
    const s = AppState.addEventListener('change', (st) => { if (st === 'active') { flushOutbox().catch(() => {}); syncReminders() } })
    return () => { r.remove(); rc.remove(); s.remove() }
  }, [])

  const scanQr = () => new Promise<string>((resolve, reject) => { scanResolver.current = { resolve, reject }; setScanning(true) })
  const scanAndLink = async () => {
    try {
      const data = await scanQr()
      const parsed = JSON.parse(data)
      if (parsed.t !== 'carecadence-link') throw new Error('This is not a CareCadence code')
      const r = await api<{ elderName: string }>('/care/link', { body: { code: parsed.code } })
      say(`You now care for ${r.elderName}.`)
      openCare('/')
    } catch (e) { if ((e as Error).message !== 'Cancelled') say((e as Error).message) }
  }

  const user = kvGet<{ role: string } | null>('user', null)
  const tabs: [Tab, string, keyof typeof Ionicons.glyphMap][] = [['today', 'Today', 'sunny'], ['care', user?.role === 'doctor' ? 'Patients' : user?.role === 'caregiver' ? 'Family' : 'Care', 'grid'], ['profile', 'Profile', 'person-circle']]

  return (
    <View style={{ flex: 1, backgroundColor: p.paper }}>
      <View style={{ flex: 1 }}>
        <View style={{ flex: 1, display: tab === 'today' ? 'flex' : 'none' }}><TodayScreen onOpenHelper={(id) => openCare(id ? `/assistant?run=${id}` : '/assistant')} /></View>
        {/* Keep the WebView mounted so it stays fast and keeps its state */}
        <View style={{ flex: 1, display: tab === 'care' ? 'flex' : 'none' }}><CareScreen ref={care} path={carePath} onLogout={onLogout} scanQr={scanQr} /></View>
        {tab === 'profile' && <ProfileScreen onLogout={onLogout} onScan={scanAndLink} />}
      </View>
      <View style={{ flexDirection: 'row', borderTopWidth: 2, borderColor: p.line, backgroundColor: p.surface, paddingBottom: Math.max(insets.bottom, 8), paddingTop: 6 }} accessibilityRole="tablist">
        {tabs.map(([key, label, icon]) => (
          <Pressable key={key} onPress={() => setTab(key)} accessibilityRole="tab" accessibilityState={{ selected: tab === key }} style={{ flex: 1, alignItems: 'center', paddingVertical: 6 }}>
            <Ionicons name={icon} size={28} color={tab === key ? p.indigo : p.inkSoft} />
            <T bold size={14} color={tab === key ? p.indigo : p.inkSoft}>{label}</T>
          </Pressable>
        ))}
      </View>
      <QrScanner visible={scanning}
        onResult={(d) => { setScanning(false); scanResolver.current?.resolve(d); scanResolver.current = null }}
        onCancel={() => { setScanning(false); scanResolver.current?.reject(new Error('Cancelled')); scanResolver.current = null }} />
    </View>
  )
}
