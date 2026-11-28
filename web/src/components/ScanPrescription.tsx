// Add medicines from a photo of a prescription or a medicine strip.
// The AI only READS the photo. A person checks every line, then saves with the caregiver lock;
// the allergy check runs exactly as when adding one medicine by hand.
import { useMemo, useRef, useState } from 'react'
import { Camera, ImagePlus, Info, RotateCcw, ScanLine, TriangleAlert } from 'lucide-react'
import { api, ApiError } from '../lib/api'
import { useSession } from '../lib/session'
import { useRefreshAll, useSchedule } from '../lib/hooks'
import type { AllergyMatch, Flag } from '../lib/types'
import { FOOD_LABEL, FREQ_HELP, prettyTime } from '../lib/format'
import { Button, ErrorNote, Input, Modal, Select, Spinner, cx, useToast } from './ui'
import { AllergyMatchAlert, overrideReady } from './AllergyAlert'
import { FREQS } from './MedForm'

type Suggestion = {
  name: string; strength: string; frequency: string; foodRule: string; onHand: number; critical: boolean
  known: boolean; frequencyRead: boolean; note: string; alreadyTaking: boolean; allergies: AllergyMatch[]
}
type Row = Suggestion & { keep: boolean; key: number }

/** Shrink the photo before sending: enough detail to read, small enough to upload on a phone. */
async function toJpegBase64(file: File): Promise<{ data: string; preview: string }> {
  const url = URL.createObjectURL(file)
  try {
    const img = await new Promise<HTMLImageElement>((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => bad(new Error('This file is not a photo we can read.')); i.src = url })
    const scale = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight))
    const c = document.createElement('canvas')
    c.width = Math.round(img.naturalWidth * scale); c.height = Math.round(img.naturalHeight * scale)
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
    const preview = c.toDataURL('image/jpeg', 0.85)
    return { data: preview.split(',')[1], preview }
  } finally { URL.revokeObjectURL(url) }
}

// Which parts of the day a frequency covers (the server works out the exact times after saving).
const SLOTS: Record<string, string[]> = {
  OD: ['morning'], BD: ['morning', 'night'], TDS: ['morning', 'noon', 'night'], QID: ['morning', 'noon', 'night', 'bedtime'], HS: ['bedtime'], SOS: [],
}
function slotsOf(freq: string) {
  if (SLOTS[freq]) return SLOTS[freq]
  const p = freq.split('-')
  return p.length === 3 ? (['morning', 'noon', 'night'] as const).filter((_, i) => p[i] !== '0') : ['morning']
}

export function ScanPrescription({ onClose, onSaved }: { onClose: () => void; onSaved?: (flags: Flag[]) => void }) {
  const { elderId } = useSession()
  const schedule = useSchedule()
  const routine = schedule.data?.routine
  const [stage, setStage] = useState<'pick' | 'reading' | 'review'>('pick')
  const [preview, setPreview] = useState('')
  const [rows, setRows] = useState<Row[]>([])
  const [by, setBy] = useState('')
  const [err, setErr] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const [serverMatches, setServerMatches] = useState<AllergyMatch[]>([])
  const [ack, setAck] = useState(false)
  const [why, setWhy] = useState('')
  const camera = useRef<HTMLInputElement>(null)
  const gallery = useRef<HTMLInputElement>(null)
  const toast = useToast()
  const refresh = useRefreshAll()

  async function read(file?: File) {
    if (!file) return
    setErr(null); setStage('reading')
    try {
      const img = await toJpegBase64(file)
      setPreview(img.preview)
      const r = await api<{ suggestions: Suggestion[]; readable: boolean; by: string }>('/medications/scan', { body: { image: img.data, mimeType: 'image/jpeg' }, elderId })
      if (!r.suggestions.length) throw new Error('No medicines could be read. Try a clearer photo in good light, with the whole prescription in view.')
      setRows(r.suggestions.map((s, i) => ({ ...s, keep: !s.alreadyTaking, key: i })))
      setBy(r.by); setStage('review')
    } catch (e) { setErr(e); setStage('pick') }
  }

  const set = (key: number, patch: Partial<Row>) => { setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r))); setServerMatches([]); setAck(false) }
  const kept = rows.filter((r) => r.keep && r.name.trim().length >= 2)
  const matches = useMemo(() => serverMatches.length ? serverMatches : kept.flatMap((r) => r.allergies.map((m) => ({ ...m, prescribed: r.name }))), [serverMatches, kept])
  const needsChoice = kept.some((r) => !r.frequencyRead && !r.frequency)

  const timeOf = (slot: string) => {
    if (!routine) return ''
    const t = { morning: routine.breakfast, noon: routine.lunch, night: routine.dinner, bedtime: routine.sleep }[slot]
    return t ? ` ~${prettyTime(t)}` : ''
  }

  async function save() {
    setBusy(true); setErr(null)
    try {
      const items = kept.map((r) => ({ name: r.name.trim(), strength: r.strength.trim(), frequency: r.frequency, foodRule: r.foodRule, onHand: Number(r.onHand) || 0, critical: r.critical, notes: r.note }))
      const res = await api<{ added: { name: string }[]; flags: Flag[] }>('/medications/bulk', {
        body: { items, source: 'photo', ...(matches.length && ack ? { allergyOverride: { reason: why.trim() } } : {}) },
        elderId, lockReason: `Confirm adding ${items.length} medicine${items.length > 1 ? 's' : ''} from the photo`,
      })
      toast(`${res.added.length} medicine${res.added.length > 1 ? 's' : ''} added. Reminders are updated.`)
      refresh(); onSaved?.(res.flags); onClose()
    } catch (e) {
      const d = (e as ApiError).details as { allergy?: boolean; matches?: AllergyMatch[] } | undefined
      if (d?.allergy && d.matches) { setServerMatches(d.matches); setAck(false) }
      else if ((e as Error).message !== 'Cancelled') setErr(e)
    } finally { setBusy(false) }
  }

  return (
    <Modal title="Add medicines from a photo" onClose={onClose} wide>
      <input ref={camera} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { read(e.target.files?.[0]); e.target.value = '' }} />
      <input ref={gallery} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => { read(e.target.files?.[0]); e.target.value = '' }} />

      {stage === 'pick' && (
        <div className="space-y-4">
          <p className="text-[1.05rem] text-ink-soft">Take a photo of the prescription or the medicine strip. The app reads the names, doses and timings, and you check them before anything is saved.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <button type="button" onClick={() => camera.current?.click()} className="flex flex-col items-center gap-2 rounded-2xl border-2 border-indigo bg-indigo p-6 font-bold text-paper hover:bg-indigo-hover">
              <Camera className="size-10" /><span className="text-[1.15rem]">Take a photo</span>
            </button>
            <button type="button" onClick={() => gallery.current?.click()} className="flex flex-col items-center gap-2 rounded-2xl border-2 border-line bg-surface p-6 font-bold hover:border-ink-soft">
              <ImagePlus className="size-10 text-indigo" /><span className="text-[1.15rem]">Choose a photo</span>
            </button>
          </div>
          <ul className="space-y-1 rounded-2xl bg-paper p-4 text-[0.95rem] text-ink-soft">
            <li>• Lay the paper flat in good light, with every medicine line in the photo.</li>
            <li>• Handwriting can be misread, so always compare with the paper.</li>
          </ul>
          <ErrorNote error={err} />
        </div>
      )}

      {stage === 'reading' && (
        <div className="flex flex-col items-center gap-4 py-4">
          {preview && <img src={preview} alt="The photo being read" className="max-h-64 rounded-2xl border-2 border-line object-contain" />}
          <Spinner label="Reading the prescription" />
        </div>
      )}

      {stage === 'review' && (
        <div className="space-y-4">
          <div className="flex items-start gap-3 rounded-2xl border-2 border-late/50 bg-late-soft p-4 text-late">
            <ScanLine className="mt-0.5 size-6 shrink-0" />
            <p className="font-bold">Check every line against the prescription. Nothing is saved until you press Add.</p>
          </div>
          <div className="grid items-start gap-4 sm:grid-cols-[160px_1fr]">
            {preview && <img src={preview} alt="The photo that was read" className="hidden w-full rounded-2xl border-2 border-line object-contain sm:block" />}
            <ul className="space-y-3">
              {rows.map((r) => {
                const slots = slotsOf(r.frequency).map((x) => (x === 'night' && r.foodRule === 'bedtime' ? 'bedtime' : x))
                return (
                  <li key={r.key} className={cx('rounded-2xl border-2 p-3 sm:p-4', r.keep ? 'border-line bg-surface' : 'border-dashed border-line bg-paper opacity-70')}>
                    <div className="flex items-center gap-3">
                      <input type="checkbox" checked={r.keep} onChange={(e) => set(r.key, { keep: e.target.checked })} className="size-7 shrink-0 accent-[#1E6B4E]" aria-label={`Add ${r.name || 'this medicine'}`} />
                      <Input value={r.name} onChange={(e) => set(r.key, { name: e.target.value })} aria-label="Medicine name" className="flex-1 text-[1.1rem] font-bold" />
                    </div>
                    <div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 sm:grid-cols-4">
                      <label className="block"><span className="mb-1 block text-[0.85rem] font-bold text-ink-soft">Strength</span>
                        <Input value={r.strength} onChange={(e) => set(r.key, { strength: e.target.value })} placeholder="500 mg" /></label>
                      <label className="block"><span className="mb-1 block text-[0.85rem] font-bold text-ink-soft">Tablets in hand</span>
                        <Input type="number" inputMode="numeric" min={0} value={r.onHand} onChange={(e) => set(r.key, { onHand: Number(e.target.value) })} /></label>
                      <label className="col-span-2 block sm:col-span-1"><span className="mb-1 block text-[0.85rem] font-bold text-ink-soft">How often</span>
                        <Select value={r.frequency} onChange={(e) => set(r.key, { frequency: e.target.value, frequencyRead: true })}>
                          {!FREQS.includes(r.frequency) && <option value={r.frequency}>{r.frequency}</option>}
                          {FREQS.map((x) => <option key={x} value={x}>{x} – {FREQ_HELP[x]}</option>)}
                        </Select></label>
                      <label className="col-span-2 block sm:col-span-1"><span className="mb-1 block text-[0.85rem] font-bold text-ink-soft">Food</span>
                        <Select value={r.foodRule} onChange={(e) => set(r.key, { foodRule: e.target.value })}>
                          {Object.entries(FOOD_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                        </Select></label>
                    </div>
                    <p className="mt-2 text-[0.95rem]">
                      <b>When:</b> {slots.length ? slots.map((s) => `${s[0].toUpperCase()}${s.slice(1)}${timeOf(s)}`).join(' · ') : 'Only when needed'}{r.foodRule !== 'any' && ` · ${FOOD_LABEL[r.foodRule].toLowerCase()}`}
                    </p>
                    <div className="mt-1 flex flex-wrap gap-1.5 text-[0.85rem] font-bold">
                      {r.alreadyTaking && <span className="rounded-full bg-dusk px-2.5 py-0.5 text-dusk-ink">Already in your list</span>}
                      {!r.frequencyRead && <span className="flex items-center gap-1 rounded-full bg-late-soft px-2.5 py-0.5 text-late"><TriangleAlert className="size-3.5" />Timing not written — please check</span>}
                      {!r.known && <span className="flex items-center gap-1 rounded-full bg-late-soft px-2.5 py-0.5 text-late"><Info className="size-3.5" />Not in our medicine list — check the spelling</span>}
                      {r.critical && <span className="rounded-full bg-missed-soft px-2.5 py-0.5 text-missed">Important medicine</span>}
                      {r.allergies.length > 0 && <span className="rounded-full bg-missed px-2.5 py-0.5 text-paper">Allergy match</span>}
                    </div>
                  </li>
                )
              })}
            </ul>
          </div>
          <p className="text-[0.9rem] text-ink-soft">Exact reminder times are worked out from your daily routine after adding. {by && `Read by ${by === 'gemini' ? 'Gemini' : 'Groq'}.`}</p>
          <AllergyMatchAlert matches={matches} reason={why} onReason={setWhy} confirmed={ack} onConfirm={setAck} />
          <ErrorNote error={err} />
          <div className="flex flex-col gap-3 sm:flex-row">
            <Button type="button" variant="quiet" onClick={() => { setStage('pick'); setRows([]); setPreview('') }}><RotateCcw className="size-5" />Another photo</Button>
            <Button type="button" size="lg" className="sm:flex-1" busy={busy} disabled={!kept.length || needsChoice || !overrideReady(matches, ack, why)} variant={matches.length ? 'danger' : 'primary'} onClick={save}>
              {kept.length ? `${matches.length ? 'Add despite allergy' : 'Add'} ${kept.length} medicine${kept.length > 1 ? 's' : ''}` : 'Tick at least one medicine'}
            </Button>
          </div>
        </div>
      )}
    </Modal>
  )
}
