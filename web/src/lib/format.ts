export type Tone = 'dawn' | 'day' | 'dusk' | 'night'

export function toneFor(time: string, label = ''): Tone {
  if (/bedtime/i.test(label)) return 'night'
  const [h, m] = time.split(':').map(Number)
  const t = h * 60 + m
  if (t < 11 * 60) return 'dawn'
  if (t < 16 * 60) return 'day'
  if (t < 21 * 60) return 'dusk'
  return 'night'
}

export const TONE_CLS: Record<Tone, string> = {
  dawn: 'bg-dawn text-dawn-ink',
  day: 'bg-day text-day-ink',
  dusk: 'bg-dusk text-dusk-ink',
  night: 'bg-night text-night-ink',
}

export const FOOD_LABEL: Record<string, string> = {
  before: 'Before food', with: 'With food', after: 'After food', empty: 'Empty stomach', bedtime: 'At bedtime', any: 'Any time',
}

export const FREQ_HELP: Record<string, string> = {
  OD: 'Once a day', BD: 'Twice a day', TDS: '3 times a day', QID: '4 times a day', HS: 'At bedtime', SOS: 'Only when needed',
  '1-0-0': 'Morning', '0-1-0': 'Afternoon', '0-0-1': 'Night', '1-0-1': 'Morning and night', '1-1-1': 'Morning, afternoon and night', '1-1-0': 'Morning and afternoon', '0-1-1': 'Afternoon and night',
}
export const freqText = (f: string) => FREQ_HELP[f.toUpperCase()] || f

export function prettyTime(hhmm: string) {
  const [h, m] = hhmm.split(':').map(Number)
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`
}

export function timeAgo(iso: string) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.round(s / 60)} min ago`
  if (s < 86400) return `${Math.round(s / 3600)} h ago`
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
}

export const fmtDate = (d: string) => new Date(d + 'T00:00:00').toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })
export const greeting = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening' }
const TITLE = /^(dr|mr|mrs|ms|prof)\.?$/i
/** How to greet someone: first name, or title + surname for "Dr. Anita Mehta" -> "Dr. Mehta". */
export const firstName = (n?: string) => {
  const w = (n || '').trim().split(/\s+/)
  return TITLE.test(w[0] || '') && w.length > 1 ? `${w[0].replace(/\.?$/, '.')} ${w[w.length - 1]}` : w[0] || ''
}
