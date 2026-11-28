// Reminders live ON THE PHONE, so they fire with no internet.
// Step 1 (due time) and step 2 (spoken re-nudge) are local notifications.
// The server only handles the caregiver alert and the "missed" mark.
import * as Notifications from 'expo-notifications'
import * as Speech from 'expo-speech'
import * as Crypto from 'expo-crypto'
import Constants from 'expo-constants'
import { Platform } from 'react-native'
import { api } from './api'
import { kvGet, kvSet, outboxAdd, outboxAll, outboxRemove, type OutboxAction } from './db'

export interface Dose { id: string; medicationId: string; name: string; strength: string; foodRule: string; critical: boolean; status: string; dueAt: string; ladderLevel: number }
export interface Moment { key: string; label: string; date: string; time: string; timeLabel: string; dueAt: string; status: 'taken' | 'missed' | 'late' | 'upcoming'; doses: Dose[] }

export const localDateStr = (d = new Date()) => {
  const y = d.getFullYear(); const m = String(d.getMonth() + 1).padStart(2, '0'); const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false, priority: Notifications.AndroidNotificationPriority.MAX }),
})

export async function setupNotifications() {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('reminders', {
      name: 'Medicine reminders', importance: Notifications.AndroidImportance.MAX, sound: 'default',
      vibrationPattern: [0, 400, 250, 400], lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC, bypassDnd: true,
    })
    await Notifications.setNotificationChannelAsync('alerts', { name: 'Caregiver alerts', importance: Notifications.AndroidImportance.HIGH, sound: 'default' })
  }
  await Notifications.setNotificationCategoryAsync('dose', [
    { identifier: 'TAKEN', buttonTitle: 'Taken', options: { opensAppToForeground: false } },
    { identifier: 'SNOOZE', buttonTitle: 'Snooze 10 min', options: { opensAppToForeground: false } },
  ])
  const perm = await Notifications.getPermissionsAsync()
  if (!perm.granted) await Notifications.requestPermissionsAsync()
}

/** Expo push token so the server can send caregiver alerts. Needs an EAS project id; skipped if missing. */
export async function getPushToken(): Promise<string | undefined> {
  try {
    const projectId = (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId ?? Constants.easConfig?.projectId
    if (!projectId) return undefined
    return (await Notifications.getExpoPushTokenAsync({ projectId })).data
  } catch { return undefined }
}

// ---------------- cache ----------------
export const cachedMoments = () => kvGet<Moment[]>('upcoming', [])
export const cachedAt = () => kvGet<string | null>('upcomingAt', null)
export const todayMoments = () => cachedMoments().filter((m) => m.date === localDateStr())

function saveMoments(ms: Moment[]) { kvSet('upcoming', ms); kvSet('upcomingAt', new Date().toISOString()) }

/** Ladder timing (the server tells us if demo mode is on: 1 minute instead of 15). */
async function nudgeMinutes(critical: boolean) {
  const demo = kvGet<boolean>('demoFast', false)
  return demo ? 1 : critical ? 10 : 15
}

/** Fetch the next 48 hours from the server, cache them, and re-schedule all local reminders. */
export async function syncReminders(): Promise<{ ok: boolean; count: number }> {
  try {
    await flushOutbox()
    const [up, health] = await Promise.all([
      api<{ moments: Moment[] }>('/doses/upcoming?hours=48'),
      api<{ demoFast: boolean }>('/health').catch(() => ({ demoFast: false })),
    ])
    kvSet('demoFast', health.demoFast)
    saveMoments(up.moments)
  } catch {
    // offline: keep the reminders we already have
    return { ok: false, count: 0 }
  }
  return { ok: true, count: await scheduleFromCache() }
}

export async function scheduleFromCache() {
  await Notifications.cancelAllScheduledNotificationsAsync()
  const now = Date.now()
  let count = 0
  for (const m of cachedMoments()) {
    if (m.status === 'taken' || m.status === 'missed') continue
    const pending = m.doses.filter((d) => d.status !== 'taken')
    if (!pending.length) continue
    const due = new Date(m.dueAt).getTime()
    const critical = pending.some((d) => d.critical)
    const list = pending.map((d) => `${d.name} ${d.strength}`.trim()).join(', ')
    const say = `It is time for your ${m.label.toLowerCase()} medicines: ${list}.`
    const data = { date: m.date, time: m.time, say }
    if (due > now) {
      await Notifications.scheduleNotificationAsync({
        identifier: `dose|${m.date}|${m.time}`,
        content: { title: `${m.label} · ${m.timeLabel}`, body: `${list}${critical ? ' (important medicine)' : ''}`, categoryIdentifier: 'dose', sound: 'default', data, priority: Notifications.AndroidNotificationPriority.MAX },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: due, channelId: 'reminders' },
      })
      count++
    }
    const nudgeAt = due + (await nudgeMinutes(critical)) * 60000
    if (nudgeAt > now) {
      await Notifications.scheduleNotificationAsync({
        identifier: `nudge|${m.date}|${m.time}`,
        content: { title: `Reminder: ${m.label.toLowerCase()} medicines`, body: `Not marked taken yet: ${list}. Tap Taken when done.`, categoryIdentifier: 'dose', sound: 'default', data: { ...data, say: `Reminder. ${say} Please tap taken when done.` } },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: nudgeAt, channelId: 'reminders' },
      })
      count++
    }
  }
  return count
}

// ---------------- taking doses (works offline) ----------------
const uuid = () => Crypto.randomUUID()

export async function markMomentTaken(date: string, time: string) {
  const at = new Date().toISOString()
  outboxAdd({ clientId: uuid(), type: 'moment_taken', date, time, at })
  const ms = cachedMoments().map((m) => m.date === date && m.time === time
    ? { ...m, status: 'taken' as const, doses: m.doses.map((d) => ({ ...d, status: 'taken' })) } : m)
  saveMoments(ms)
  await Notifications.cancelScheduledNotificationAsync(`nudge|${date}|${time}`).catch(() => {})
  await Notifications.cancelScheduledNotificationAsync(`dose|${date}|${time}`).catch(() => {})
  flushOutbox().catch(() => {})
}

export async function markDoseTaken(doseId: string) {
  const at = new Date().toISOString()
  outboxAdd({ clientId: uuid(), type: 'taken', doseId, at })
  const ms = cachedMoments().map((m) => {
    const doses = m.doses.map((d) => (d.id === doseId ? { ...d, status: 'taken' } : d))
    return { ...m, doses, status: doses.every((d) => d.status === 'taken') ? ('taken' as const) : m.status }
  })
  saveMoments(ms)
  flushOutbox().catch(() => {})
}

export async function snooze(date: string, time: string) {
  const m = cachedMoments().find((x) => x.date === date && x.time === time)
  if (!m) return
  await Notifications.scheduleNotificationAsync({
    identifier: `snooze|${date}|${time}`,
    content: { title: `Snoozed: ${m.label}`, body: m.doses.map((d) => d.name).join(', '), categoryIdentifier: 'dose', sound: 'default', data: { date, time, say: `Time for your ${m.label.toLowerCase()} medicines.` } },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds: 600, channelId: 'reminders' },
  })
}

let flushing = false
/** Send taps made offline. Safe to call many times: the server ignores duplicates. */
export async function flushOutbox() {
  if (flushing) return
  const items = outboxAll()
  if (!items.length) return
  flushing = true
  try {
    const r = await api<{ results: { clientId: string; ok: boolean; duplicate?: boolean }[] }>('/sync', { body: { actions: items as OutboxAction[] } })
    outboxRemove(r.results.filter((x) => x.ok || x.duplicate).map((x) => x.clientId))
    // drop actions the server could not match (e.g. a dose that was regenerated)
    outboxRemove(r.results.filter((x) => !x.ok && !x.duplicate).map((x) => x.clientId))
  } finally { flushing = false }
}

/** Read the reminder aloud. */
export function say(text: string) {
  Speech.stop()
  Speech.speak(text, { language: 'en-IN', rate: 0.9 })
}

export function handleResponse(resp: Notifications.NotificationResponse) {
  const data = resp.notification.request.content.data as { date?: string; time?: string; say?: string }
  if (!data?.date || !data.time) return
  if (resp.actionIdentifier === 'TAKEN') return markMomentTaken(data.date, data.time)
  if (resp.actionIdentifier === 'SNOOZE') return snooze(data.date, data.time)
}
