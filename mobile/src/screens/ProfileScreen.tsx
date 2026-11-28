import { useState } from 'react'
import { Alert, ScrollView, Switch, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import * as Notifications from 'expo-notifications'
import { getServer } from '../api'
import { kvGet, outboxCount } from '../db'
import { biometricOn, disableBiometric, enableBiometric } from '../lock'
import { cachedAt, say, syncReminders } from '../reminders'
import { Btn, Card, Segmented, T, usePrefs } from '../ui'

export function ProfileScreen({ onLogout, onScan }: { onLogout: () => void; onScan: () => void }) {
  const { p, prefs, setPrefs } = usePrefs()
  const insets = useSafeAreaInsets()
  const user = kvGet<{ name: string; email?: string; role: string } | null>('user', null)
  const [bio, setBio] = useState(biometricOn())
  const [busy, setBusy] = useState('')
  const [note, setNote] = useState('')

  async function toggleBio(v: boolean) {
    try {
      if (v) { const ok = await enableBiometric(); setBio(ok); if (ok) setNote('Fingerprint lock is on. Changes to medicines now need your fingerprint or face.') }
      else { await disableBiometric(); setBio(false); setNote('Fingerprint lock is off. Your password will be asked instead.') }
    } catch (e) { Alert.alert('Fingerprint lock', (e as Error).message) }
  }

  async function test() {
    setBusy('test')
    await Notifications.scheduleNotificationAsync({
      content: { title: 'Test reminder', body: 'This is how your medicine reminders will look.', categoryIdentifier: 'dose', sound: 'default', data: { say: 'This is a test reminder from CareCadence.' } },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds: 60, channelId: 'reminders' },
    })
    setBusy(''); setNote('A test reminder will arrive in 1 minute. You can lock the phone and turn off Wi-Fi.')
  }

  async function sync() {
    setBusy('sync')
    const r = await syncReminders()
    setBusy(''); setNote(r.ok ? `Synced. ${r.count} reminders set for the next 2 days.` : 'Offline. Your saved reminders are still set.')
  }

  const Row = ({ label, sub, children }: { label: string; sub?: string; children: React.ReactNode }) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 }}>
      <View style={{ flex: 1 }}><T bold>{label}</T>{sub ? <T size={14} color={p.inkSoft}>{sub}</T> : null}</View>
      {children}
    </View>
  )

  return (
    <ScrollView style={{ backgroundColor: p.paper }} contentContainerStyle={{ padding: 20, paddingTop: insets.top + 16, paddingBottom: 60, gap: 16 }}>
      <T bold size={30} accessibilityRole="header">Profile</T>
      <Card style={{ padding: 18 }}>
        <T bold size={22}>{user?.name}</T>
        <T color={p.inkSoft}>{user?.role === 'doctor' ? 'Doctor' : user?.role === 'caregiver' ? 'Caregiver' : 'Taking medicines'} · {user?.email || ''}</T>
      </Card>

      {note ? <View style={{ backgroundColor: p.takenSoft, borderRadius: 16, padding: 14 }}><T bold color={p.taken}>{note}</T></View> : null}

      <Card style={{ padding: 18, gap: 14 }}>
        <T bold size={20}>Display</T>
        <Segmented value={prefs.theme} options={[['light', 'Light'], ['dark', 'Dark'], ['system', 'Auto']]} onChange={(v) => setPrefs({ theme: v })} />
        <Segmented value={prefs.textScale} options={[[1, 'A'], [1.1, 'A+'], [1.25, 'A++'], [1.4, 'A+++']]} onChange={(v) => setPrefs({ textScale: v })} />
        <Segmented value={prefs.contrast} options={[['normal', 'Normal contrast'], ['high', 'High contrast']]} onChange={(v) => setPrefs({ contrast: v })} />
      </Card>

      <Card style={{ padding: 18 }}>
        <T bold size={20}>Security</T>
        <Row label="Caregiver lock with fingerprint" sub="Adding or changing medicines needs a fingerprint or face check.">
          <Switch value={bio} onValueChange={toggleBio} accessibilityLabel="Caregiver lock with fingerprint" />
        </Row>
        <Row label="Unlock app with fingerprint" sub="Ask for fingerprint or face when the app opens.">
          <Switch value={prefs.unlockOnOpen} onValueChange={(v) => setPrefs({ unlockOnOpen: v })} accessibilityLabel="Unlock app with fingerprint" />
        </Row>
      </Card>

      <Card style={{ padding: 18, gap: 12 }}>
        <T bold size={20}>Reminders</T>
        <T color={p.inkSoft}>Reminders are saved on this phone and work without internet. Last synced: {cachedAt() ? new Date(cachedAt()!).toLocaleString() : 'never'}. Waiting to sync: {outboxCount()}.</T>
        <Btn title="Sync now" kind="quiet" busy={busy === 'sync'} onPress={sync} />
        <Btn title="Send a test reminder" kind="quiet" busy={busy === 'test'} onPress={test} />
        <Btn title="Hear a reminder" kind="quiet" onPress={() => say('It is time for your with breakfast medicines: Metformin 500 milligram and Amlodipine 5 milligram.')} />
      </Card>

      {(user?.role === 'caregiver' || user?.role === 'doctor') && (
        <Card style={{ padding: 18, gap: 12 }}>
          <T bold size={20}>Care circle</T>
          <T color={p.inkSoft}>Scan the QR code on the elder's phone (Care tab → Settings → Show my QR code).</T>
          <Btn title="Scan QR code" onPress={onScan} />
        </Card>
      )}

      <T size={14} color={p.inkSoft}>Server: {getServer()}</T>
      <Btn title="Log out" kind="danger" onPress={() => Alert.alert('Log out?', 'Reminders on this phone will stop.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Log out', style: 'destructive', onPress: onLogout }])} />
    </ScrollView>
  )
}
