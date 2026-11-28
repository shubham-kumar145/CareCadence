import { useState } from 'react'
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, TextInput, View } from 'react-native'
import { api, getServer, saveTokens, setServer } from '../api'
import { kvSet } from '../db'
import { Btn, T, usePrefs } from '../ui'

type Mode = 'login' | 'register'
type Role = 'elder' | 'caregiver' | 'doctor'
const ROLES: [Role, string, string][] = [
  ['elder', 'Taking medicines', 'For myself'],
  ['caregiver', 'A caregiver', 'For a parent'],
  ['doctor', 'A doctor', 'For my patients'],
]
const DEMOS: [string, string][] = [
  ['Kamla (elder)', 'elder@demo.in'], ['Ramesh (elder)', 'elder2@demo.in'],
  ['Rahul (caregiver)', 'caregiver@demo.in'], ['Dr. Mehta (doctor)', 'doctor@demo.in'],
]

export function LoginScreen({ onDone }: { onDone: () => void }) {
  const { p, prefs } = usePrefs()
  const [mode, setMode] = useState<Mode>('login')
  const [name, setName] = useState('')
  const [role, setRole] = useState<Role>('elder')
  const [age, setAge] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [server, setSrv] = useState(getServer())
  const [showServer, setShowServer] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  const input = { minHeight: 56, borderWidth: 2, borderColor: p.line, borderRadius: 16, paddingHorizontal: 16, fontSize: 18 * prefs.textScale, color: p.ink, backgroundColor: p.surface, fontFamily: 'AtkinsonHyperlegible_400Regular' } as const

  async function submit() {
    setErr('')
    if (mode === 'register') {
      if (name.trim().length < 2) return setErr('Please write your full name.')
      if (password.length < 6) return setErr('The password needs at least 6 characters.')
    }
    setBusy(true)
    try {
      setServer(server)
      const body = mode === 'login'
        ? { email: email.trim(), password }
        : { name: name.trim(), email: email.trim(), password, role, ...(role === 'elder' && Number(age) > 0 ? { age: Number(age) } : {}) }
      const r = await api<{ accessToken: string; refreshToken: string; user: { id: string; name: string; role: string } }>(`/auth/${mode}`, { body })
      await saveTokens({ accessToken: r.accessToken, refreshToken: r.refreshToken })
      kvSet('user', r.user)
      onDone()
    } catch (e) {
      const msg = (e as Error).message
      setErr(msg === 'No internet connection'
        ? `Cannot reach the server at ${server}. If it was asleep, wait a minute and try again.`
        : msg)
    } finally { setBusy(false) }
  }

  const tab = (m: Mode, label: string) => (
    <Pressable key={m} onPress={() => { setMode(m); setErr('') }} accessibilityRole="tab" accessibilityState={{ selected: mode === m }}
      style={{ flex: 1, minHeight: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: mode === m ? p.surface : 'transparent' }}>
      <T bold color={mode === m ? p.indigo : p.inkSoft}>{label}</T>
    </Pressable>
  )

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, backgroundColor: p.paper }}>
      <ScrollView contentContainerStyle={{ padding: 24, paddingTop: 72, gap: 18 }} keyboardShouldPersistTaps="handled">
        <View style={{ backgroundColor: p.night, borderRadius: 28, padding: 24, gap: 8 }}>
          <T bold size={30} color={p.nightInk}>CareCadence</T>
          <T size={18} color={p.nightInk}>Seven alarms a day become four calm moments.</T>
        </View>

        <View accessibilityRole="tablist" style={{ flexDirection: 'row', backgroundColor: p.line, borderRadius: 18, padding: 4 }}>
          {tab('login', 'Log in')}
          {tab('register', 'Sign up')}
        </View>
        <T bold size={26}>{mode === 'login' ? 'Welcome back' : 'Create your account'}</T>

        {mode === 'register' && (
          <>
            <View style={{ gap: 8 }}>
              <T bold>I am</T>
              {ROLES.map(([v, t, s]) => (
                <Pressable key={v} onPress={() => setRole(v)} accessibilityRole="radio" accessibilityState={{ selected: role === v }}
                  style={{ borderWidth: 2, borderColor: role === v ? p.indigo : p.line, backgroundColor: p.surface, borderRadius: 16, padding: 14, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                  <View style={{ width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: role === v ? p.indigo : p.inkSoft, alignItems: 'center', justifyContent: 'center' }}>
                    {role === v && <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: p.indigo }} />}
                  </View>
                  <View><T bold>{t}</T><T size={15} color={p.inkSoft}>{s}</T></View>
                </Pressable>
              ))}
            </View>
            <View style={{ gap: 6 }}>
              <T bold>Full name</T>
              <TextInput value={name} onChangeText={setName} autoComplete="name" style={input} accessibilityLabel="Full name" />
            </View>
            {role === 'elder' && (
              <View style={{ gap: 6 }}>
                <T bold>Age <T color={p.inkSoft}>(optional)</T></T>
                <TextInput value={age} onChangeText={setAge} keyboardType="number-pad" maxLength={3} style={input} accessibilityLabel="Age" />
              </View>
            )}
          </>
        )}

        <View style={{ gap: 6 }}>
          <T bold>Email</T>
          <TextInput value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" style={input} accessibilityLabel="Email" />
        </View>
        <View style={{ gap: 6 }}>
          <T bold>Password{mode === 'register' ? <T color={p.inkSoft}> (at least 6 characters)</T> : null}</T>
          <TextInput value={password} onChangeText={setPassword} secureTextEntry autoComplete={mode === 'login' ? 'password' : 'password-new'} style={input} accessibilityLabel="Password" onSubmitEditing={submit} />
        </View>
        {err ? <View style={{ backgroundColor: p.missedSoft, borderRadius: 14, padding: 14 }}><T bold color={p.missed}>{err}</T></View> : null}
        <Btn title={mode === 'login' ? 'Log in' : 'Create account'} big busy={busy} onPress={submit} />

        {mode === 'login' && (
          <View style={{ borderWidth: 2, borderColor: p.line, borderRadius: 20, padding: 16, gap: 10 }}>
            <T bold>Demo accounts (password demo1234)</T>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {DEMOS.map(([l, e]) => (
                <Btn key={e} title={l} kind="quiet" onPress={() => { setEmail(e); setPassword('demo1234') }} style={{ minHeight: 44 }} />
              ))}
            </View>
          </View>
        )}

        <Pressable onPress={() => setShowServer((s) => !s)} accessibilityRole="button"><T color={p.inkSoft}>Server: {server} {showServer ? '▲' : '▼'}</T></Pressable>
        {showServer && (
          <View style={{ gap: 6 }}>
            <T bold>Server address</T>
            <TextInput value={server} onChangeText={setSrv} autoCapitalize="none" autoCorrect={false} keyboardType="url" style={input} placeholder="https://carecadence-r0qw.onrender.com" placeholderTextColor={p.inkSoft} />
            <T size={14} color={p.inkSoft}>Only change this if you run your own CareCadence server.</T>
          </View>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  )
}
