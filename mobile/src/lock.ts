// Caregiver lock with fingerprint / face.
// When turned on, the phone keeps a random secret in secure storage that can only be read
// after a successful fingerprint/face check. The server only accepts a lock proof when the
// phone sends that secret, so the lock can't be skipped by calling the API directly.
import * as LocalAuthentication from 'expo-local-authentication'
import * as SecureStore from 'expo-secure-store'
import * as Crypto from 'expo-crypto'
import { Platform } from 'react-native'
import { api } from './api'
import { kvGet, kvSet } from './db'

const SECRET_KEY = 'cc.lockSecret'

export async function biometricAvailable() {
  const [hw, enrolled] = await Promise.all([LocalAuthentication.hasHardwareAsync(), LocalAuthentication.isEnrolledAsync()])
  return hw && enrolled
}

export const deviceId = () => kvGet<string | null>('deviceId', null)
export const biometricOn = () => kvGet<boolean>('biometricOn', false)

/** Register this phone (push token + optional lock secret). */
export async function registerDevice(extra: { pushToken?: string; lockSecret?: string } = {}) {
  const r = await api<{ deviceId: string }>('/devices', { body: { deviceId: deviceId() || undefined, platform: Platform.OS, ...extra } })
  kvSet('deviceId', r.deviceId)
  return r.deviceId
}

export async function enableBiometric(): Promise<boolean> {
  if (!(await biometricAvailable())) throw new Error('Set up fingerprint or face unlock on this phone first.')
  const ok = await LocalAuthentication.authenticateAsync({ promptMessage: 'Turn on fingerprint lock', cancelLabel: 'Cancel' })
  if (!ok.success) return false
  const bytes = Crypto.getRandomBytes(32)
  const secret = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
  await SecureStore.setItemAsync(SECRET_KEY, secret, { requireAuthentication: true, authenticationPrompt: 'Confirm with fingerprint' })
  await registerDevice({ lockSecret: secret })
  kvSet('biometricOn', true)
  return true
}

export async function disableBiometric() {
  await SecureStore.deleteItemAsync(SECRET_KEY).catch(() => {})
  kvSet('biometricOn', false)
}

/** Ask for fingerprint/face; returns a one-time lock proof from the server, or null if not set up. */
export async function getLockProof(reason: string): Promise<string | null> {
  if (!biometricOn() || !deviceId()) return null
  let secret: string | null = null
  try {
    // Reading this item shows the fingerprint / face prompt.
    secret = await SecureStore.getItemAsync(SECRET_KEY, { requireAuthentication: true, authenticationPrompt: reason })
  } catch {
    throw new Error('Cancelled')
  }
  if (!secret) return null
  const r = await api<{ proof: string }>('/auth/lock-proof', { body: { method: 'biometric', deviceId: deviceId(), lockSecret: secret } })
  return r.proof
}

/** Simple unlock when the app opens. */
export async function unlockApp() {
  const r = await LocalAuthentication.authenticateAsync({ promptMessage: 'Unlock CareCadence', cancelLabel: 'Use later', disableDeviceFallback: false })
  return r.success
}
