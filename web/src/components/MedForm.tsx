import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Mic, Wand2 } from 'lucide-react'
import { api, ApiError } from '../lib/api'
import { useSession } from '../lib/session'
import { useRefreshAll } from '../lib/hooks'
import type { AllergyMatch, Flag, Medication } from '../lib/types'
import { FOOD_LABEL, FREQ_HELP } from '../lib/format'
import { canListen, listenOnce } from '../lib/voice'
import { Button, ErrorNote, Field, Input, Modal, Select, useToast } from './ui'
import { AllergyMatchAlert, overrideReady, useAllergyCheck } from './AllergyAlert'

type Form = { name: string; strength: string; frequency: string; foodRule: string; onHand: number; critical: boolean; condition: string; notes: string; leadDays: number; safetyDays: number }
const EMPTY: Form = { name: '', strength: '', frequency: 'OD', foodRule: 'any', onHand: 30, critical: false, condition: '', notes: '', leadDays: 2, safetyDays: 3 }
export const FREQS = ['OD', 'BD', 'TDS', 'QID', '1-0-0', '0-1-0', '0-0-1', '1-0-1', '1-1-0', '0-1-1', '1-1-1', 'HS', 'SOS']

export function MedForm({ initial, onClose, onSaved }: { initial?: Partial<Medication>; onClose: () => void; onSaved?: (flags: Flag[]) => void }) {
  const { elderId } = useSession()
  const editing = Boolean(initial?.id)
  const [f, setF] = useState<Form>({ ...EMPTY, ...Object.fromEntries(Object.entries(initial || {}).filter(([, v]) => v !== undefined && v !== null)) } as Form)
  const [words, setWords] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<unknown>(null)
  const refresh = useRefreshAll()
  const toast = useToast()
  const catalog = useQuery({ queryKey: ['catalog'], queryFn: () => api<{ medicines: { name: string; brands: string[]; group: string }[] }>('/medications/catalog'), staleTime: Infinity })
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((x) => ({ ...x, [k]: v }))
  // Allergy safety: checked live as the name is typed, and again by the server on save.
  const nameChanged = !editing || f.name.trim().toLowerCase() !== (initial?.name || '').toLowerCase()
  const live = useAllergyCheck(nameChanged ? [f.name] : [])
  const [serverMatches, setServerMatches] = useState<AllergyMatch[]>([])
  const matches = serverMatches.length ? serverMatches : (nameChanged ? live.data || [] : [])
  const [ack, setAck] = useState(false)
  const [why, setWhy] = useState('')

  async function fillFromWords(text: string) {
    if (!text.trim()) return
    const r = await api<{ form: Partial<Form> & { known: boolean } }>('/assist/parse-medicine', { body: { text } })
    setF((x) => ({ ...x, ...Object.fromEntries(Object.entries(r.form).filter(([k, v]) => v !== undefined && v !== '' && k in EMPTY)) }))
    toast(r.form.known ? 'Form filled. Please check it.' : 'Form filled. We do not know this medicine, so please check carefully.')
  }

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true); setErr(null)
    try {
      const body = { ...f, onHand: Number(f.onHand), leadDays: Number(f.leadDays), safetyDays: Number(f.safetyDays), ...(matches.length && ack ? { allergyOverride: { reason: why.trim() } } : {}) }
      if (editing) {
        await api(`/medications/${initial!.id}`, { method: 'PUT', body, elderId, lockReason: `Confirm changes to ${f.name}` })
        toast(`${f.name} updated`)
        onSaved?.([])
      } else {
        const r = await api<{ flags: Flag[] }>('/medications', { body, elderId, lockReason: `Confirm adding ${f.name}` })
        toast(`${f.name} added`)
        onSaved?.(r.flags)
      }
      refresh()
      onClose()
    } catch (e2) {
      const d = (e2 as ApiError).details as { allergy?: boolean; matches?: AllergyMatch[] } | undefined
      if (d?.allergy && d.matches) { setServerMatches(d.matches); setAck(false); return }
      if ((e2 as Error).message !== 'Cancelled') setErr(e2)
    } finally { setBusy(false) }
  }

  return (
    <Modal title={editing ? `Edit ${initial?.name}` : 'Add a medicine'} onClose={onClose} wide>
      {!editing && (
        <div className="mb-6 rounded-2xl bg-paper p-4">
          <p className="font-bold">Quick fill</p>
          <p className="text-[0.95rem] text-ink-soft">Type or say it the way the prescription says, like "Metformin 500 mg 1-0-1 after food, 30 tablets".</p>
          <div className="mt-3 flex gap-2">
            <Input value={words} onChange={(e) => setWords(e.target.value)} placeholder="Metformin 500 mg 1-0-1 after food" aria-label="Medicine in words" />
            {canListen() && <Button type="button" variant="quiet" aria-label="Speak" onClick={async () => { try { const w = await listenOnce(); setWords(w); await fillFromWords(w) } catch (e2) { toast((e2 as Error).message, 'error') } }}><Mic className="size-5" /></Button>}
            <Button type="button" variant="quiet" onClick={() => fillFromWords(words).catch((e2) => setErr(e2))}><Wand2 className="size-5" />Fill</Button>
          </div>
        </div>
      )}
      <form onSubmit={save} className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <Field label="Medicine name">
            <Input list="med-catalog" value={f.name} onChange={(e) => { set('name', e.target.value); setServerMatches([]); setAck(false) }} required minLength={2} placeholder="e.g. Metformin or Glycomet" />
            <datalist id="med-catalog">{catalog.data?.medicines.flatMap((m) => [m.name, ...m.brands.map((b) => b[0].toUpperCase() + b.slice(1))]).map((n) => <option key={n} value={n} />)}</datalist>
          </Field>
        </div>
        <Field label="Strength" hint="As written on the strip"><Input value={f.strength} onChange={(e) => set('strength', e.target.value)} placeholder="500 mg" /></Field>
        <Field label="How often" hint={FREQ_HELP[f.frequency] || 'Custom'}>
          <Select value={FREQS.includes(f.frequency) ? f.frequency : f.frequency} onChange={(e) => set('frequency', e.target.value)}>
            {!FREQS.includes(f.frequency) && <option value={f.frequency}>{f.frequency}</option>}
            {FREQS.map((x) => <option key={x} value={x}>{x} – {FREQ_HELP[x]}</option>)}
          </Select>
        </Field>
        <Field label="Food rule">
          <Select value={f.foodRule} onChange={(e) => set('foodRule', e.target.value)}>
            {Object.entries(FOOD_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
        </Field>
        <Field label="Tablets in hand" hint="Used to work out refill dates"><Input type="number" inputMode="numeric" min={0} value={f.onHand} onChange={(e) => set('onHand', Number(e.target.value))} /></Field>
        <Field label="For (optional)"><Input value={f.condition} onChange={(e) => set('condition', e.target.value)} placeholder="Blood pressure" /></Field>
        <Field label="Pharmacy days" hint="Days to get a refill + spare days">
          <div className="flex gap-2"><Input type="number" min={0} max={30} value={f.leadDays} onChange={(e) => set('leadDays', Number(e.target.value))} aria-label="Days to get a refill" /><Input type="number" min={0} max={30} value={f.safetyDays} onChange={(e) => set('safetyDays', Number(e.target.value))} aria-label="Spare days" /></div>
        </Field>
        <div className="sm:col-span-2">
          <label className="flex items-start gap-3 rounded-2xl border-2 border-line p-4">
            <input type="checkbox" checked={f.critical} onChange={(e) => set('critical', e.target.checked)} className="mt-1 size-5 accent-[#A93226]" />
            <span><b>Important medicine</b> (like insulin or a blood thinner)<br /><span className="text-ink-soft">It is never moved to share a reminder, and the caregiver is alerted sooner if it is missed.</span></span>
          </label>
        </div>
        <div className="sm:col-span-2"><Field label="Notes (optional)"><Input value={f.notes} onChange={(e) => set('notes', e.target.value)} placeholder="Doctor's instructions" /></Field></div>
        <div className="sm:col-span-2 space-y-3">
          <AllergyMatchAlert matches={matches} reason={why} onReason={setWhy} confirmed={ack} onConfirm={setAck} />
          <ErrorNote error={err} />
          <p className="text-[0.95rem] text-ink-soft">Saving changes the reminders, so it needs the caregiver lock. Enter the dose exactly as prescribed.</p>
          <div className="flex gap-3"><Button type="button" variant="quiet" onClick={onClose} className="flex-1">Cancel</Button><Button type="submit" busy={busy} disabled={!overrideReady(matches, ack, why)} variant={matches.length ? 'danger' : 'primary'} className="flex-1">{matches.length ? (editing ? 'Save despite allergy' : 'Add despite allergy') : editing ? 'Save changes' : 'Add medicine'}</Button></div>
        </div>
      </form>
    </Modal>
  )
}
