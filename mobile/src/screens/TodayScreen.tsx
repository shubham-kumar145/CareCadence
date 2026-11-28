import { useCallback, useEffect, useState } from 'react'
import { Pressable, RefreshControl, ScrollView, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import NetInfo from '@react-native-community/netinfo'
import Ionicons from '@expo/vector-icons/Ionicons'
import * as Haptics from 'expo-haptics'
import { api } from '../api'
import { kvGet, outboxCount } from '../db'
import { cachedAt, markDoseTaken, markMomentTaken, say, syncReminders, todayMoments, type Moment } from '../reminders'
import { listenOnce } from '../voice'
import { toneColors, toneFor } from '../theme'
import { Btn, Card, T, usePrefs } from '../ui'

const FOOD: Record<string, string> = { before: 'Before food', with: 'With food', after: 'After food', empty: 'Empty stomach', bedtime: 'At bedtime', any: 'Any time' }

export function TodayScreen({ onOpenHelper }: { onOpenHelper: (runId?: string) => void }) {
  const { p } = usePrefs()
  const insets = useSafeAreaInsets()
  const user = kvGet<{ name: string; role: string } | null>('user', null)
  const [moments, setMoments] = useState<Moment[]>(todayMoments())
  const [online, setOnline] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [pending, setPending] = useState(outboxCount())
  const [listening, setListening] = useState(false)
  const [reply, setReply] = useState('')

  const reload = useCallback(async () => {
    setRefreshing(true)
    await syncReminders()
    setMoments(todayMoments()); setPending(outboxCount()); setRefreshing(false)
  }, [])

  useEffect(() => {
    reload()
    const unsub = NetInfo.addEventListener((s) => {
      const on = Boolean(s.isConnected && s.isInternetReachable !== false)
      setOnline(on)
      if (on) reload()
    })
    const t = setInterval(() => { setMoments(todayMoments()); setPending(outboxCount()) }, 20000)
    return () => { unsub(); clearInterval(t) }
  }, [reload])

  const take = async (m: Moment) => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
    await markMomentTaken(m.date, m.time)
    setMoments(todayMoments()); setPending(outboxCount())
    say(`Well done. ${m.label} medicines marked as taken.`)
  }
  const takeOne = async (id: string) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
    await markDoseTaken(id); setMoments(todayMoments()); setPending(outboxCount())
  }

  async function mic() {
    setListening(true); setReply('')
    try {
      const words = await listenOnce()
      setReply(`“${words}”`)
      if (!online) {
        // Offline: we can still mark taken for the moment that is due now
        if (/took|taken|le li|kha li/i.test(words)) {
          const due = todayMoments().find((m) => m.status !== 'taken' && new Date(m.dueAt).getTime() <= Date.now() + 3600e3)
          if (due) { await take(due); setReply(`Marked ${due.label.toLowerCase()} as taken. It will sync when you are online.`); return }
        }
        setReply('You are offline. Tap the Taken button instead.'); return
      }
      const r = await api<{ kind: string; reply: string; run?: { _id: string; status: string; proposal?: { kind: string } } }>('/assist/voice', { body: { text: words } })
      setReply(r.reply); say(r.reply)
      await reload()
      if (r.run && (r.run.status === 'pending' || r.run.proposal?.kind === 'add_medicine')) onOpenHelper(r.run._id)
    } catch (e) { setReply((e as Error).message) } finally { setListening(false) }
  }

  const done = moments.flatMap((m) => m.doses).filter((d) => d.status === 'taken').length
  const total = moments.flatMap((m) => m.doses).length
  const next = moments.find((m) => m.status === 'late') || moments.find((m) => m.status === 'upcoming')
  const hour = new Date().getHours()
  const hello = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'

  return (
    <View style={{ flex: 1, backgroundColor: p.paper }}>
      <ScrollView contentContainerStyle={{ padding: 20, paddingTop: insets.top + 16, paddingBottom: 140, gap: 18 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={reload} tintColor={p.indigo} />}>
        <View>
          <T size={18} color={p.inkSoft}>{user?.role === 'doctor' ? 'Your patients' : user?.role === 'caregiver' ? 'Caring for your family' : `${hello}, ${user?.name.split(' ')[0] ?? ''}`}</T>
          <T bold size={30} accessibilityRole="header">
            {!total ? 'No medicines today' : done === total ? 'All done for today' : next ? `Next: ${next.label.toLowerCase()} at ${next.timeLabel}` : `${done} of ${total} taken`}
          </T>
          {total > 0 && <T size={17} style={{ marginTop: 4 }}>{done} of {total} medicines taken</T>}
        </View>

        {(!online || pending > 0) && (
          <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center', backgroundColor: p.lateSoft, borderRadius: 16, padding: 14 }}>
            <Ionicons name="cloud-offline" size={24} color={p.late} />
            <T bold color={p.late} style={{ flex: 1 }}>{!online ? 'Offline. Reminders still work. ' : ''}{pending ? `${pending} tap${pending > 1 ? 's' : ''} waiting to sync.` : ''}</T>
          </View>
        )}

        {reply ? <View style={{ backgroundColor: p.takenSoft, borderRadius: 16, padding: 14 }}><T bold color={p.taken}>{reply}</T></View> : null}

        {moments.length === 0 && (
          <Card style={{ padding: 20, gap: 12 }}>
            <T bold size={20}>No reminders yet</T>
            <T color={p.inkSoft}>Open the Care tab to add medicines, then ask the helper to make a schedule.{cachedAt() ? '' : ' Pull down to refresh.'}</T>
          </Card>
        )}

        {moments.map((m) => {
          const tone = toneColors(p, toneFor(m.time, m.label))
          const isNext = m === next
          const status = m.status === 'taken' ? ['Taken', p.taken, p.paper] : m.status === 'missed' ? ['Missed', p.missed, p.paper] : m.status === 'late' ? ['Due now', p.lateSoft, p.late] : ['Later', p.surface, p.ink]
          return (
            <Card key={m.time} style={isNext ? { borderColor: p.indigo, borderWidth: 3 } : undefined}>
              <View style={{ backgroundColor: tone.bg, padding: 18, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <View style={{ flex: 1 }}>
                  <T bold size={30} color={tone.fg}>{m.timeLabel}</T>
                  <T bold size={18} color={tone.fg}>{m.label}</T>
                </View>
                <Pressable onPress={() => say(`${m.label}, ${m.timeLabel}. ${m.doses.map((d) => `${d.name} ${d.strength}`).join(', ')}.`)} accessibilityLabel="Read aloud" hitSlop={10}>
                  <Ionicons name="volume-high" size={30} color={tone.fg} />
                </Pressable>
                <View style={{ backgroundColor: status[1], borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 }}><T bold size={15} color={status[2]}>{status[0]}</T></View>
              </View>
              {m.doses.map((d) => (
                <View key={d.id} style={{ flexDirection: 'row', alignItems: 'center', padding: 16, borderTopWidth: 2, borderColor: p.line, gap: 10 }}>
                  <View style={{ flex: 1 }}>
                    <T bold size={20}>{d.name} <T size={18} color={p.inkSoft}>{d.strength}</T></T>
                    <T color={p.inkSoft}>{FOOD[d.foodRule] || d.foodRule}{d.critical ? ' · Important medicine' : ''}</T>
                  </View>
                  {d.status === 'taken'
                    ? <Ionicons name="checkmark-circle" size={34} color={p.taken} accessibilityLabel="Taken" />
                    : m.doses.length > 1 && <Btn title="Taken" kind="quiet" onPress={() => takeOne(d.id)} style={{ minHeight: 46, paddingHorizontal: 14 }} />}
                </View>
              ))}
              {m.status !== 'taken' && (
                <View style={{ padding: 16, paddingTop: 4, gap: 10 }}>
                  {m.status === 'missed' && <T color={p.missed}>Marked missed. If you did take it, tap below. Do not take a double dose.</T>}
                  <Btn title={m.doses.length > 1 ? `I took all ${m.doses.length}` : 'I took it'} kind="taken" big onPress={() => take(m)} icon={<Ionicons name="checkmark" size={28} color={p.paper} />} />
                </View>
              )}
            </Card>
          )
        })}
      </ScrollView>

      {/* big mic button */}
      <Pressable onPress={mic} disabled={listening} accessibilityRole="button" accessibilityLabel="Speak to the helper"
        style={{ position: 'absolute', right: 20, bottom: 20, width: 76, height: 76, borderRadius: 38, backgroundColor: listening ? p.missed : p.indigo, alignItems: 'center', justifyContent: 'center', elevation: 6, shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 10, shadowOffset: { width: 0, height: 4 } }}>
        <Ionicons name="mic" size={36} color={p.paper} />
      </Pressable>
      {listening && <View style={{ position: 'absolute', right: 104, bottom: 40, backgroundColor: p.ink, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 8 }}><T bold color={p.paper}>Listening…</T></View>}
    </View>
  )
}
