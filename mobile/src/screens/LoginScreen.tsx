import { useState } from 'react'
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, TextInput, View } from 'react-native'
import { api, getServer, saveTokens, setServer } from '../api'
import { kvSet } from '../db'
import { Btn, T, usePrefs } from '../ui'

export function LoginScreen({ onDone }: { onDone: () => void }) {
  const { p, prefs } = usePrefs()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [server, setSrv] = useState(getServer())
  const [showServer, setShowServer] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  const input = { minHeight: 56, borderWidth: 2, borderColor: p.line, borderRadius: 16, paddingHorizontal: 16, fontSize: 18 * prefs.textScale, color: p.ink, backgroundColor: p.surface, fontFamily: 'AtkinsonHyperlegible_400Regular' } as const

  async function login() {
    setBusy(true); setErr('')
    try {
      setServer(server)
      const r = await api<{ accessToken: string; refreshToken: string; user: { id: string; name: string; role: string } }>('/auth/login', { body: { email: email.trim(), password } })
      await saveTokens({ accessToken: r.accessToken, refreshToken: r.refreshToken })
      kvSet('user', r.user)
      onDone()
    } catch (e) {
      setErr((e as Error).message === 'No internet connection' ? `Cannot reach the server at ${server}. Check the address and that the phone is on the same Wi-Fi.` : (e as Error).message)
    } finally { setBusy(false) }
  }

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, backgroundColor: p.paper }}>
      <ScrollView contentContainerStyle={{ padding: 24, paddingTop: 72, gap: 18 }} keyboardShouldPersistTaps="handled">
        <View style={{ backgroundColor: p.night, borderRadius: 28, padding: 24, gap: 8 }}>
          <T bold size={30} color={p.nightInk}>CareCadence</T>
          <T size={18} color={p.nightInk}>Seven alarms a day become four calm moments.</T>
        </View>
        <T bold size={28}>Log in</T>
        <View style={{ gap: 6 }}>
          <T bold>Email</T>
          <TextInput value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" style={input} accessibilityLabel="Email" />
        </View>
        <View style={{ gap: 6 }}>
          <T bold>Password</T>
          <TextInput value={password} onChangeText={setPassword} secureTextEntry autoComplete="password" style={input} accessibilityLabel="Password" onSubmitEditing={login} />
        </View>
        {err ? <View style={{ backgroundColor: p.missedSoft, borderRadius: 14, padding: 14 }}><T bold color={p.missed}>{err}</T></View> : null}
        <Btn title="Log in" big busy={busy} onPress={login} />

        <View style={{ borderWidth: 2, borderColor: p.line, borderRadius: 20, padding: 16, gap: 10 }}>
          <T bold>Demo accounts (password demo1234)</T>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {[['Kamla (elder)', 'elder@demo.in'], ['Rahul (caregiver)', 'caregiver@demo.in'], ['Ramesh (elder)', 'elder2@demo.in']].map(([l, e]) => (
              <Btn key={e} title={l} kind="quiet" onPress={() => { setEmail(e); setPassword('demo1234') }} style={{ minHeight: 44 }} />
            ))}
          </View>
        </View>

        <Pressable onPress={() => setShowServer((s) => !s)} accessibilityRole="button"><T color={p.inkSoft}>Server: {server} {showServer ? '▲' : '▼'}</T></Pressable>
        {showServer && (
          <View style={{ gap: 6 }}>
            <T bold>Server address</T>
            <TextInput value={server} onChangeText={setSrv} autoCapitalize="none" autoCorrect={false} keyboardType="url" style={input} placeholder="http://192.168.1.10:4000" placeholderTextColor={p.inkSoft} />
            <T size={14} color={p.inkSoft}>Use your laptop's Wi-Fi IP address while testing, or your Cloud Run URL.</T>
          </View>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  )
}
