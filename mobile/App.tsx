import { useCallback, useEffect, useRef, useState } from 'react'
import { ActivityIndicator, AppState, Modal, Pressable, View } from 'react-native'
import { StatusBar } from 'expo-status-bar'
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context'
import * as Notifications from 'expo-notifications'
import { useFonts, AtkinsonHyperlegible_400Regular, AtkinsonHyperlegible_700Bold } from '@expo-google-fonts/atkinson-hyperlegible'
import Ionicons from '@expo/vector-icons/Ionicons'
import { api, loadTokens, saveTokens, setOnLoggedOut, getTokens } from './src/api'
import { kvSet, wipeAll } from './src/db'
import { flushOutbox, getPushToken, handleResponse, say, setupNotifications, syncReminders } from './src/reminders'
import { PrefsProvider, T, Btn, usePrefs } from './src/ui'
import { TodayScreen } from './src/screens/TodayScreen'
import { CareScreen, type CareHandle } from './src/screens/CareScreen'
import { ProfileScreen } from './src/screens/ProfileScreen'
import { QrScanner } from './src/screens/QrScanner'
import { registerDevice, unlockApp } from './src/lock'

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
  const [state, setState] = useState<'boot' | 'locked' | 'ready'>('boot')

  useEffect(() => {
    ;(async () => {
      const t = await loadTokens()
      setState(t && prefs.unlockOnOpen ? 'locked' : 'ready')
    })()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  if (state === 'boot') return <View style={{ flex: 1, backgroundColor: p.paper }} />
  return (
    <>
      <StatusBar style={mode === 'dark' ? 'light' : 'dark'} />
      {state === 'locked' && <Locked onUnlock={() => setState('ready')} />}
      {state === 'ready' && <Main />}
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

// After sign-in: refresh the profile, register this phone for push, set up reminders.
async function afterLogin() {
  try {
    await setupNotifications()
    const me = await api<{ user: { id: string; name: string; email: string; role: string } }>('/me')
    kvSet('user', me.user)
    const pushToken = await getPushToken()
    await registerDevice({ pushToken })
  } catch { /* offline is fine */ }
  syncReminders()
}

function Main() {
  const { p } = usePrefs()
  const insets = useSafeAreaInsets()
  const care = useRef<CareHandle>(null)
  const [signedIn, setSignedIn] = useState(Boolean(getTokens()))
  const [webKey, setWebKey] = useState(0) // a new key reloads the web app from scratch
  const [settings, setSettings] = useState(false)
  const [scanning, setScanning] = useState(false)
  const scanResolver = useRef<{ resolve: (s: string) => void; reject: (e: Error) => void } | null>(null)

  const logout = useCallback(async () => {
    const t = getTokens()
    if (t) api('/auth/logout', { body: { refreshToken: t.refreshToken } }).catch(() => {})
    await Notifications.cancelAllScheduledNotificationsAsync()
    await saveTokens(null)
    wipeAll()
    setSettings(false)
    setSignedIn(false)
    setWebKey((k) => k + 1) // the web app restarts on its own login page
  }, [])

  useEffect(() => { setOnLoggedOut(() => { logout() }) }, [logout])
  useEffect(() => { if (signedIn) afterLogin() }, [signedIn])

  const onLogin = useCallback(async (t: { accessToken: string; refreshToken: string }, user: { id: string; name: string; email: string; role: string }) => {
    await saveTokens(t)
    kvSet('user', user)
    setSignedIn(true)
  }, [])

  // Notification taps and the Taken / Snooze buttons
  useEffect(() => {
    const r = Notifications.addNotificationResponseReceivedListener((resp) => {
      handleResponse(resp)
      if (resp.actionIdentifier === Notifications.DEFAULT_ACTION_IDENTIFIER) care.current?.open('/')
    })
    // Read the reminder aloud when it arrives while the app is open
    const rc = Notifications.addNotificationReceivedListener((n) => {
      const d = n.request.content.data as { say?: string }
      if (d?.say) say(d.say)
    })
    const last = Notifications.getLastNotificationResponse()
    if (last) handleResponse(last)
    // When the app comes back to the front, send offline taps and refresh reminders
    const s = AppState.addEventListener('change', (st) => { if (st === 'active' && getTokens()) { flushOutbox().catch(() => {}); syncReminders() } })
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
      setSettings(false)
      care.current?.open('/')
    } catch (e) { if ((e as Error).message !== 'Cancelled') say((e as Error).message) }
  }

  // No internet: the saved Today screen still works (reminders and "Taken" taps sync later).
  const offline = (retry: () => void) => (
    <View style={{ flex: 1, backgroundColor: p.paper }}>
      <View style={{ paddingTop: insets.top + 10, paddingHorizontal: 16, paddingBottom: 10, backgroundColor: p.lateSoft, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Ionicons name="cloud-offline" size={22} color={p.late} />
        <T bold color={p.late} style={{ flex: 1 }}>{signedIn ? 'No internet. Showing your saved plan.' : 'Connect to the internet to sign in.'}</T>
        <Btn title="Retry" kind="quiet" onPress={retry} style={{ minHeight: 40 }} />
      </View>
      {signedIn ? <TodayScreen onOpenHelper={() => retry()} /> : <View style={{ flex: 1 }} />}
    </View>
  )

  return (
    <View style={{ flex: 1, backgroundColor: p.paper }}>
      <CareScreen key={webKey} ref={care} path="/" onLogout={logout} onLogin={onLogin} onSettings={() => setSettings(true)} scanQr={scanQr} offline={offline} />
      <Modal visible={settings} animationType="slide" onRequestClose={() => setSettings(false)}>
        <View style={{ flex: 1, backgroundColor: p.paper, paddingTop: insets.top }}>
          <Pressable onPress={() => setSettings(false)} accessibilityRole="button" accessibilityLabel="Close phone settings"
            style={{ flexDirection: 'row', alignItems: 'center', gap: 8, padding: 16 }}>
            <Ionicons name="chevron-back" size={26} color={p.ink} /><T bold size={18}>Back to CareCadence</T>
          </Pressable>
          <ProfileScreen onLogout={logout} onScan={scanAndLink} />
        </View>
      </Modal>
      <QrScanner visible={scanning}
        onResult={(d) => { setScanning(false); scanResolver.current?.resolve(d); scanResolver.current = null }}
        onCancel={() => { setScanning(false); scanResolver.current?.reject(new Error('Cancelled')); scanResolver.current = null }} />
    </View>
  )
}
