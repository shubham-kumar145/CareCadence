// Shared pieces for the medical history: record types, the document viewer, and the record + allergy forms.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Activity, Download, FileText, FlaskConical, Hospital, ImageIcon, Paperclip, Pill, Receipt, Stethoscope, Trash2, Upload, X } from 'lucide-react'
import { api, apiFile, ApiError } from '../lib/api'
import { useSession } from '../lib/session'
import { useRefreshHistory } from '../lib/hooks'
import type { Allergy, AllergyMatch, MedRecord, RecordFile, RecordType, Severity } from '../lib/types'
import { Button, ErrorNote, Field, Input, Modal, Spinner, cx, useToast } from './ui'
import { AllergyMatchAlert, SEVERITY, overrideReady, useAllergyCheck } from './AllergyAlert'

export const RECORD_TYPE: Record<RecordType, { label: string; icon: ReactNode; cls: string }> = {
  visit: { label: 'Hospital visit', icon: <Stethoscope className="size-4" />, cls: 'bg-dusk text-dusk-ink' },
  prescription: { label: 'Prescription', icon: <Pill className="size-4" />, cls: 'bg-taken-soft text-taken' },
  lab_report: { label: 'Lab report', icon: <FlaskConical className="size-4" />, cls: 'bg-day text-day-ink' },
  diagnostic_report: { label: 'Scan / test report', icon: <Activity className="size-4" />, cls: 'bg-dawn text-dawn-ink' },
  discharge_summary: { label: 'Discharge summary', icon: <Hospital className="size-4" />, cls: 'bg-missed-soft text-missed' },
  receipt: { label: 'Bill / receipt', icon: <Receipt className="size-4" />, cls: 'bg-line text-ink' },
  other: { label: 'Other', icon: <FileText className="size-4" />, cls: 'bg-line text-ink' },
}
export const RECORD_TYPES = Object.keys(RECORD_TYPE) as RecordType[]

export const MAX_MB = 10
const ACCEPT = 'application/pdf,image/jpeg,image/png,image/webp'
const OK_TYPES = ACCEPT.split(',')
export const fmtSize = (n: number) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`)
export const fmtDay = (d: string | null | undefined) => (d ? new Date(d.length === 10 ? d + 'T00:00:00' : d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '')
const today = () => new Date().toLocaleDateString('en-CA')

/** Which files can go up: checked here for a quick answer, and again by the server from the real bytes. */
function checkFiles(list: FileList | File[]) {
  const good: File[] = []; const bad: string[] = []
  for (const f of Array.from(list)) {
    if (!OK_TYPES.includes(f.type)) bad.push(`${f.name}: only PDF, JPG, PNG or WebP`)
    else if (f.size > MAX_MB * 1048576) bad.push(`${f.name}: larger than ${MAX_MB} MB`)
    else good.push(f)
  }
  return { good, bad }
}

// ---------------- document viewer ----------------

export function FileChip({ file, onOpen }: { file: RecordFile; onOpen: () => void }) {
  return (
    <button type="button" onClick={onOpen} className="flex max-w-full items-center gap-2 rounded-xl border-2 border-line bg-surface px-3 py-2 text-left hover:border-indigo">
      {file.mime === 'application/pdf' ? <FileText className="size-5 shrink-0 text-missed" /> : <ImageIcon className="size-5 shrink-0 text-indigo" />}
      <span className="min-w-0"><span className="block truncate font-bold">{file.name}</span><span className="block text-[0.82rem] text-ink-soft">{fmtSize(file.size)}</span></span>
    </button>
  )
}

export function FileViewer({ record, file, canEdit, onClose }: { record: Pick<MedRecord, 'id' | 'visitDate' | 'hospital' | 'type'>; file: RecordFile; canEdit: boolean; onClose: () => void }) {
  const { elderId } = useSession()
  const [url, setUrl] = useState<string | null>(null)
  const [err, setErr] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const toast = useToast()
  const refresh = useRefreshHistory()
  const path = `/records/${record.id}/files/${file.id}`
  useEffect(() => {
    let u: string | null = null
    apiFile(path, { elderId }).then((r) => { if (r.blob) { u = URL.createObjectURL(r.blob); setUrl(u) } }).catch(setErr)
    return () => { if (u) URL.revokeObjectURL(u) }
  }, [path, elderId])

  async function download() {
    try {
      const r = await apiFile(`${path}?download=1`, { elderId })
      const a = document.createElement('a')
      a.href = URL.createObjectURL(r.blob!); a.download = file.name; a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 2000)
    } catch (e) { toast((e as Error).message, 'error') }
  }
  async function remove() {
    if (!confirm(`Delete "${file.name}"? This cannot be undone.`)) return
    setBusy(true)
    try { await api(path, { method: 'DELETE', elderId, lockReason: `Delete ${file.name}` }); toast('Document deleted'); refresh(); onClose() }
    catch (e) { if ((e as Error).message !== 'Cancelled') toast((e as Error).message, 'error') } finally { setBusy(false) }
  }

  return (
    <Modal title={file.name} onClose={onClose} wide>
      <p className="-mt-2 mb-4 text-ink-soft">{RECORD_TYPE[record.type].label}{record.hospital ? ` · ${record.hospital}` : ''} · {fmtDay(record.visitDate)} · {fmtSize(file.size)}</p>
      <div className="grid min-h-64 place-items-center overflow-hidden rounded-2xl border-2 border-line bg-paper">
        {err ? <div className="p-6"><ErrorNote error={err} /></div>
          : !url ? <Spinner label="Opening document" />
          : file.mime === 'application/pdf' ? <iframe title={file.name} src={url} className="h-[65vh] w-full bg-white" />
          : <img src={url} alt={file.name} className="max-h-[65vh] w-auto object-contain" />}
      </div>
      <div className="mt-4 flex flex-wrap gap-3">
        <Button onClick={download}><Download className="size-5" />Download</Button>
        {url && <a href={url} target="_blank" rel="noreferrer"><Button variant="quiet" type="button">Open in new tab</Button></a>}
        {canEdit && <Button variant="quiet" className="ml-auto text-missed" busy={busy} onClick={remove}><Trash2 className="size-5" />Delete</Button>}
      </div>
    </Modal>
  )
}

// ---------------- add / edit a record ----------------

type RecForm = { type: RecordType; visitDate: string; hospital: string; doctorName: string; title: string; reason: string; diagnosis: string; treatment: string; medicines: string; notes: string }

export function RecordForm({ initial, hospitals, onClose, onSaved }: { initial?: MedRecord | { type?: RecordType }; hospitals: string[]; onClose: () => void; onSaved?: (r: MedRecord) => void }) {
  const { elderId } = useSession()
  const editing = Boolean(initial && 'id' in initial)
  const rec = editing ? (initial as MedRecord) : null
  const [f, setF] = useState<RecForm>({
    type: initial?.type || 'visit', visitDate: rec?.visitDate || today(), hospital: rec?.hospital || '', doctorName: rec?.doctorName || '', title: rec?.title || '',
    reason: rec?.reason || '', diagnosis: rec?.diagnosis || '', treatment: rec?.treatment || '', medicines: rec?.medicines.join(', ') || '', notes: rec?.notes || '',
  })
  const [files, setFiles] = useState<File[]>([])
  const [fileErrs, setFileErrs] = useState<string[]>([])
  const [progress, setProgress] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<unknown>(null)
  const pick = useRef<HTMLInputElement>(null)
  const toast = useToast()
  const refresh = useRefreshHistory()
  const set = (k: keyof RecForm) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setF((x) => ({ ...x, [k]: e.target.value }))

  const meds = useMemo(() => f.medicines.split(/[,\n]/).map((s) => s.trim()).filter(Boolean), [f.medicines])
  const newMeds = meds.filter((m) => !rec?.medicines.some((x) => x.toLowerCase() === m.toLowerCase()))
  const live = useAllergyCheck(newMeds)
  const [serverMatches, setServerMatches] = useState<AllergyMatch[]>([])
  const matches = serverMatches.length ? serverMatches : live.data || []
  const [ack, setAck] = useState(false)
  const [why, setWhy] = useState('')

  function addFiles(list: FileList | null) {
    if (!list) return
    const { good, bad } = checkFiles(list)
    setFiles((x) => [...x, ...good].slice(0, 10)); setFileErrs(bad)
  }

  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr(null)
    try {
      const body = { ...f, medicines: meds, ...(matches.length && ack ? { allergyOverride: { reason: why.trim() } } : {}) }
      const r = editing
        ? await api<{ record: MedRecord }>(`/records/${rec!.id}`, { method: 'PUT', body, elderId })
        : await api<{ record: MedRecord }>('/records', { body, elderId })
      let saved = r.record
      for (let i = 0; i < files.length; i++) {
        setProgress(`Uploading ${i + 1} of ${files.length}: ${files[i].name}`)
        const up = await apiFile(`/records/${saved.id}/files?name=${encodeURIComponent(files[i].name)}`, { method: 'POST', body: files[i], elderId })
        saved = (up.data as { record: MedRecord }).record
      }
      toast(editing ? 'Record updated' : files.length ? `Record saved with ${files.length} document${files.length > 1 ? 's' : ''}` : 'Record saved')
      refresh(); onSaved?.(saved); onClose()
    } catch (e2) {
      const d = (e2 as ApiError).details as { allergy?: boolean; matches?: AllergyMatch[] } | undefined
      if (d?.allergy && d.matches) { setServerMatches(d.matches); setAck(false) } else setErr(e2)
    } finally { setBusy(false); setProgress('') }
  }

  const area = 'w-full rounded-xl border-2 border-line bg-surface px-3.5 py-2.5 outline-none focus:border-indigo'
  return (
    <Modal title={editing ? 'Edit record' : 'Add a medical record'} onClose={onClose} wide>
      <form onSubmit={save} className="space-y-4">
        <fieldset>
          <legend className="mb-1.5 font-bold">What is it?</legend>
          <div className="flex flex-wrap gap-2">
            {RECORD_TYPES.map((t) => (
              <button key={t} type="button" onClick={() => setF((x) => ({ ...x, type: t }))} aria-pressed={f.type === t}
                className={cx('flex items-center gap-1.5 rounded-full border-2 px-3 py-1.5 font-bold', f.type === t ? 'border-indigo bg-indigo text-paper' : 'border-line hover:border-ink-soft')}>
                {RECORD_TYPE[t].icon}{RECORD_TYPE[t].label}
              </button>
            ))}
          </div>
        </fieldset>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Hospital or clinic">
            <Input list="known-hospitals" value={f.hospital} onChange={set('hospital')} placeholder="City Care Hospital" maxLength={120} />
            <datalist id="known-hospitals">{hospitals.map((h) => <option key={h} value={h} />)}</datalist>
          </Field>
          <Field label="Date"><Input type="date" value={f.visitDate} onChange={set('visitDate')} max={today()} required /></Field>
          <Field label="Doctor" hint="If known"><Input value={f.doctorName} onChange={set('doctorName')} placeholder="Dr. R. Iyer" maxLength={80} /></Field>
          <Field label="Title" hint="Optional, e.g. “Blood sugar test”"><Input value={f.title} onChange={set('title')} maxLength={120} /></Field>
        </div>
        <Field label="Reason for visit"><textarea value={f.reason} onChange={set('reason')} rows={2} maxLength={1000} className={area} placeholder="Chest pain while walking" /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Diagnosis"><textarea value={f.diagnosis} onChange={set('diagnosis')} rows={2} maxLength={1000} className={area} placeholder="Stable angina" /></Field>
          <Field label="Treatment or procedure"><textarea value={f.treatment} onChange={set('treatment')} rows={2} maxLength={2000} className={area} placeholder="ECG, started medicines" /></Field>
        </div>
        <Field label="Medicines prescribed" hint="Separate with commas. Each one is checked against recorded allergies.">
          <Input value={f.medicines} onChange={(e) => { set('medicines')(e); setServerMatches([]); setAck(false) }} placeholder="Metoprolol 25 mg, Ecosprin 75 mg" />
        </Field>
        {meds.length > 0 && <div className="-mt-2 flex flex-wrap gap-1.5">{meds.map((m) => <span key={m} className={cx('rounded-full px-2.5 py-0.5 text-[0.9rem] font-bold', matches.some((x) => x.prescribed === m) ? 'bg-missed text-paper' : 'bg-paper')}>{m}</span>)}</div>}
        <Field label="Doctor's notes"><textarea value={f.notes} onChange={set('notes')} rows={2} maxLength={3000} className={area} /></Field>

        <div className="rounded-2xl border-2 border-dashed border-line p-4"
          onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); addFiles(e.dataTransfer.files) }}>
          <div className="flex flex-wrap items-center gap-3">
            <Upload className="size-6 text-ink-soft" />
            <div className="min-w-0 flex-1"><p className="font-bold">{editing ? 'Add documents' : 'Attach documents'}</p><p className="text-[0.92rem] text-ink-soft">Prescription, report, bill or discharge summary. PDF, JPG, PNG or WebP, up to {MAX_MB} MB each. Stored encrypted.</p></div>
            <Button type="button" variant="quiet" onClick={() => pick.current?.click()}><Paperclip className="size-5" />Choose files</Button>
            <input ref={pick} type="file" accept={ACCEPT} multiple className="hidden" onChange={(e) => { addFiles(e.target.files); e.target.value = '' }} />
          </div>
          {files.length > 0 && (
            <ul className="mt-3 space-y-1.5">
              {files.map((x, i) => (
                <li key={i} className="flex items-center gap-2 rounded-xl bg-paper px-3 py-2">
                  {x.type === 'application/pdf' ? <FileText className="size-5 text-missed" /> : <ImageIcon className="size-5 text-indigo" />}
                  <span className="min-w-0 flex-1 truncate">{x.name}</span><span className="text-[0.85rem] text-ink-soft">{fmtSize(x.size)}</span>
                  <button type="button" aria-label={`Remove ${x.name}`} onClick={() => setFiles((l) => l.filter((_, j) => j !== i))} className="rounded-lg p-1 hover:bg-line/60"><X className="size-4" /></button>
                </li>
              ))}
            </ul>
          )}
          {fileErrs.map((m) => <p key={m} className="mt-2 text-[0.92rem] font-bold text-missed">{m}</p>)}
        </div>

        <AllergyMatchAlert matches={matches} reason={why} onReason={setWhy} confirmed={ack} onConfirm={setAck} />
        <ErrorNote error={err} />
        {progress && <p className="font-bold text-ink-soft" role="status">{progress}…</p>}
        <div className="flex gap-3">
          <Button type="button" variant="quiet" onClick={onClose} className="flex-1">Cancel</Button>
          <Button type="submit" busy={busy} disabled={!overrideReady(matches, ack, why)} variant={matches.length ? 'danger' : 'primary'} className="flex-1">{matches.length ? 'Save despite allergy' : 'Save record'}</Button>
        </div>
      </form>
    </Modal>
  )
}

// ---------------- add / edit an allergy ----------------

const SEVERITIES: Severity[] = ['mild', 'moderate', 'severe', 'life-threatening', 'unknown']

export function AllergyForm({ initial, onClose }: { initial?: Allergy; onClose: () => void }) {
  const { elderId } = useSession()
  const [f, setF] = useState({ medicine: initial?.medicine || '', ingredient: initial?.ingredient || '', reaction: initial?.reaction || '', severity: initial?.severity || 'unknown' as Severity, identifiedOn: initial?.identifiedOn || '', notes: initial?.notes || '' })
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<unknown>(null)
  const toast = useToast()
  const refresh = useRefreshHistory()
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF((x) => ({ ...x, [k]: e.target.value }))

  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr(null)
    try {
      if (initial) {
        await api(`/allergies/${initial.id}`, { method: 'PUT', body: f, elderId, lockReason: `Confirm changes to the ${initial.medicine} allergy` })
        toast('Allergy updated')
      } else {
        const r = await api<{ currentMedicineClashes: string[] }>('/allergies', { body: f, elderId })
        toast(r.currentMedicineClashes.length ? `Allergy saved. Warning: ${r.currentMedicineClashes.join(', ')} in the current medicines matches it.` : 'Allergy saved', r.currentMedicineClashes.length ? 'error' : 'ok')
      }
      refresh(); onClose()
    } catch (e2) { if ((e2 as Error).message !== 'Cancelled') setErr(e2) } finally { setBusy(false) }
  }

  return (
    <Modal title={initial ? `Edit allergy: ${initial.medicine}` : 'Add a medicine allergy'} onClose={onClose} wide>
      <form onSubmit={save} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Medicine"><Input value={f.medicine} onChange={set('medicine')} required minLength={2} maxLength={80} placeholder="Penicillin, Septran, Brufen…" /></Field>
          <Field label="Active ingredient" hint="If known"><Input value={f.ingredient} onChange={set('ingredient')} maxLength={80} placeholder="amoxicillin" /></Field>
        </div>
        <Field label="What happened (reaction)"><Input value={f.reaction} onChange={set('reaction')} maxLength={200} placeholder="Rash, swelling, breathing trouble…" /></Field>
        <fieldset>
          <legend className="mb-1.5 font-bold">How serious was it?</legend>
          <div className="flex flex-wrap gap-2">
            {SEVERITIES.map((s) => (
              <button key={s} type="button" onClick={() => setF((x) => ({ ...x, severity: s }))} aria-pressed={f.severity === s}
                className={cx('rounded-full border-2 px-3.5 py-1.5 font-bold', f.severity === s ? cx(SEVERITY[s].cls, 'border-transparent') : 'border-line hover:border-ink-soft')}>{SEVERITY[s].label}</button>
            ))}
          </div>
        </fieldset>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="When was it found?" hint="Optional"><Input type="date" value={f.identifiedOn} onChange={set('identifiedOn')} max={today()} /></Field>
        </div>
        <Field label="Notes"><textarea value={f.notes} onChange={set('notes')} rows={2} maxLength={1000} className="w-full rounded-xl border-2 border-line bg-surface px-3.5 py-2.5 outline-none focus:border-indigo" placeholder="Where it happened, who treated it" /></Field>
        <p className="rounded-2xl bg-paper p-3 text-[0.95rem] text-ink-soft">Allergies are never deleted. Every doctor and caregiver linked to this person will see it, and the app warns before any matching medicine is added.</p>
        <ErrorNote error={err} />
        <div className="flex gap-3">
          <Button type="button" variant="quiet" onClick={onClose} className="flex-1">Cancel</Button>
          <Button type="submit" busy={busy} variant="danger" className="flex-1">{initial ? 'Save changes' : 'Save allergy'}</Button>
        </div>
      </form>
    </Modal>
  )
}
