import { useMemo, useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router'
import {
  CalendarRange, ChevronRight, ClipboardList, FileHeart, FileText, Filter, Hospital, Pencil, Phone, Pill, Plus,
  RotateCcw, Search, ShieldAlert, Stethoscope, Trash2, UserRound, X,
} from 'lucide-react'
import { api } from '../lib/api'
import { useSession } from '../lib/session'
import { useMedicalProfile, useRecords, useRefreshHistory, type RecordFilters } from '../lib/hooks'
import type { Allergy, MedRecord, RecordFile, RecordType } from '../lib/types'
import { freqText } from '../lib/format'
import { Button, Empty, ErrorNote, Input, Select, Spinner, cx, useToast } from '../components/ui'
import { SeverityPill, SEVERITY } from '../components/AllergyAlert'
import { AllergyForm, FileChip, FileViewer, RECORD_TYPE, RECORD_TYPES, RecordForm, fmtDay, fmtSize } from '../components/history'

type Tab = 'overview' | 'records' | 'allergies' | 'documents'
const TABS: { key: Tab; label: string; icon: ReactNode }[] = [
  { key: 'overview', label: 'Overview', icon: <FileHeart className="size-5" /> },
  { key: 'records', label: 'Visits', icon: <ClipboardList className="size-5" /> },
  { key: 'allergies', label: 'Allergies', icon: <ShieldAlert className="size-5" /> },
  { key: 'documents', label: 'Documents', icon: <FileText className="size-5" /> },
]

export default function MedicalHistory() {
  const { user, circle, elderId } = useSession()
  const [params, setParams] = useSearchParams()
  const t = params.get('tab')
  const tab: Tab = TABS.some((x) => x.key === t) ? (t as Tab) : 'overview'
  const go = (k: Tab) => setParams({ tab: k }, { replace: true })
  const profile = useMedicalProfile()
  const canEdit = user?.role === 'elder' || Boolean(circle.find((c) => c.elderId === elderId)?.canEdit)
  const [recForm, setRecForm] = useState<MedRecord | { type?: RecordType } | null>(null)
  const [allergyForm, setAllergyForm] = useState<Allergy | 'new' | null>(null)
  const [viewing, setViewing] = useState<{ record: MedRecord; file: RecordFile } | null>(null)
  const p = profile.data
  const doctorView = user?.role === 'doctor'

  if (profile.isLoading) return <Spinner />
  if (profile.isError || !p) return <ErrorNote error={profile.error} />
  const active = p.allergies.filter((a) => a.status === 'active')

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* header */}
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="flex items-center gap-2 text-[0.95rem] font-bold uppercase tracking-wider text-ink-soft"><FileHeart className="size-4" />Medical history</p>
          <h1 className="mt-1 text-[1.75rem] font-bold leading-tight tracking-[-0.01em] sm:text-[2.3rem]">{user?.role === 'elder' ? 'Your health record' : p.patient.name}</h1>
          <p className="mt-1 text-[1.05rem] text-ink-soft">
            {[p.patient.age ? `${p.patient.age} years` : '', `${p.counts.records} ${p.counts.records === 1 ? 'record' : 'records'}`, `${p.counts.hospitals} ${p.counts.hospitals === 1 ? 'hospital' : 'hospitals'}`, `${p.counts.documents} ${p.counts.documents === 1 ? 'document' : 'documents'}`].filter(Boolean).join(' · ')}
          </p>
        </div>
        {canEdit && (
          <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto">
            <Button variant="quiet" onClick={() => setAllergyForm('new')}><ShieldAlert className="size-5 text-missed" />Add allergy</Button>
            <Button onClick={() => setRecForm({})}><Plus className="size-5" />Add record</Button>
          </div>
        )}
      </header>

      {/* allergies are always on top, on every tab */}
      <AllergyPanel allergies={active} big={doctorView} onOpen={() => go('allergies')} />

      <div role="tablist" aria-label="Medical history" className="grid grid-cols-2 gap-1 rounded-2xl border-2 border-line bg-surface p-1.5 sm:flex">
        {TABS.map((x) => (
          <button key={x.key} role="tab" aria-selected={tab === x.key} onClick={() => go(x.key)}
            className={cx('flex min-w-0 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-2 py-2.5 text-[0.95rem] font-bold transition-colors sm:gap-2 sm:px-4 sm:text-base', tab === x.key ? 'bg-indigo text-paper shadow' : 'text-ink-soft hover:bg-line/40 hover:text-ink')}>
            {x.icon}{x.label}
            {x.key === 'allergies' && active.length > 0 && <span className={cx('grid min-w-6 place-items-center rounded-full px-1.5 text-[0.8rem] leading-6', tab === x.key ? 'bg-paper/20' : 'bg-missed text-paper')}>{active.length}</span>}
          </button>
        ))}
      </div>

      {tab === 'overview' && <Overview p={p} go={go} onOpenRecord={() => go('records')} />}
      {tab === 'records' && <Records canEdit={canEdit} hospitals={p.hospitals.map((h) => h.name)} onEdit={setRecForm} onView={(record, file) => setViewing({ record, file })} onAdd={() => setRecForm({})} />}
      {tab === 'allergies' && <Allergies list={p.allergies} canEdit={canEdit} onAdd={() => setAllergyForm('new')} onEdit={setAllergyForm} />}
      {tab === 'documents' && <Documents canEdit={canEdit} onView={(record, file) => setViewing({ record, file })} onUpload={() => setRecForm({ type: 'prescription' })} />}

      {recForm && <RecordForm initial={recForm} hospitals={p.hospitals.map((h) => h.name)} onClose={() => setRecForm(null)} />}
      {allergyForm && <AllergyForm initial={allergyForm === 'new' ? undefined : allergyForm} onClose={() => setAllergyForm(null)} />}
      {viewing && <FileViewer record={viewing.record} file={viewing.file} canEdit={canEdit} onClose={() => setViewing(null)} />}
    </div>
  )
}

// ---------------- allergy panel (top of every tab) ----------------

function AllergyPanel({ allergies, big, onOpen }: { allergies: Allergy[]; big: boolean; onOpen: () => void }) {
  if (!allergies.length) {
    return <p className="flex items-center gap-2 rounded-2xl border-2 border-line bg-surface px-4 py-3 text-ink-soft"><ShieldAlert className="size-5" />No medicine allergies recorded.</p>
  }
  return (
    <section aria-label="Medicine allergies" className="overflow-hidden rounded-2xl border-2 border-missed shadow-md sm:rounded-3xl">
      <div className="flex items-center gap-3 bg-missed px-4 py-3 text-paper sm:px-5">
        <ShieldAlert className={big ? 'size-8' : 'size-7'} />
        <h2 className={cx('min-w-0 flex-1 font-bold leading-tight', big ? 'text-[1.2rem] sm:text-[1.45rem]' : 'text-[1.1rem] sm:text-[1.25rem]')}>Medicine allergies<span className="hidden sm:inline"> — do not prescribe</span></h2>
        <button onClick={onOpen} className="flex shrink-0 items-center gap-1 rounded-full bg-paper/15 px-3 py-1 font-bold hover:bg-paper/25">Details<ChevronRight className="size-4" /></button>
      </div>
      <ul className={cx('grid gap-px bg-missed/30', allergies.length > 1 && 'sm:grid-cols-2')}>
        {allergies.map((a) => (
          <li key={a.id} className="bg-missed-soft px-4 py-3 sm:px-5 sm:py-3.5">
            <p className="flex flex-wrap items-center gap-2 text-[1.2rem] font-bold text-missed">{a.medicine}<SeverityPill s={a.severity} /></p>
            {a.ingredient && <p className="text-[0.92rem] text-ink-soft">Ingredient: {a.ingredient}</p>}
            {a.reaction && <p className="mt-0.5">{a.reaction}</p>}
          </li>
        ))}
      </ul>
    </section>
  )
}

// ---------------- overview ----------------

function Overview({ p, go, onOpenRecord }: { p: NonNullable<ReturnType<typeof useMedicalProfile>['data']>; go: (t: Tab) => void; onOpenRecord: () => void }) {
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Records" value={p.counts.records} onClick={() => go('records')} />
        <Stat label="Hospitals" value={p.counts.hospitals} onClick={() => go('records')} />
        <Stat label="Documents" value={p.counts.documents} onClick={() => go('documents')} />
        <Stat label="Active allergies" value={p.counts.activeAllergies} danger={p.counts.activeAllergies > 0} onClick={() => go('allergies')} />
      </div>

      <div className="grid grid-cols-1 gap-4 sm:gap-5 lg:grid-cols-2">
        <Card title="Patient" icon={<UserRound className="size-5" />}>
          <dl className="grid gap-3 sm:grid-cols-2">
            <Info label="Name" value={p.patient.name} />
            <Info label="Age" value={p.patient.age ? `${p.patient.age} years` : '—'} />
            <Info label="Health conditions" value={p.patient.conditions || 'None recorded'} wide />
            <Info label="Family doctor" value={[p.patient.doctor?.name, p.patient.doctor?.phone].filter(Boolean).join(' · ') || '—'} />
            <Info label="Emergency contact" value={[p.patient.emergencyContact?.name, p.patient.emergencyContact?.phone].filter(Boolean).join(' · ') || '—'} />
          </dl>
        </Card>

        <Card title="Medicines" icon={<Pill className="size-5" />}>
          {p.medicines.current.length === 0 ? <p className="text-ink-soft">No current medicines.</p> : (
            <ul className="divide-y-2 divide-line">
              {p.medicines.current.map((m) => (
                <li key={m.id} className="flex flex-wrap items-baseline justify-between gap-2 py-2">
                  <span><b>{m.name}</b> {m.strength} <span className="text-ink-soft">· {freqText(m.frequency)}</span></span>
                  {m.condition && <span className="text-[0.9rem] text-ink-soft">{m.condition}</span>}
                </li>
              ))}
            </ul>
          )}
          {p.medicines.past.length > 0 && (
            <details className="mt-3 rounded-2xl bg-paper p-3">
              <summary className="cursor-pointer font-bold">Past medicines ({p.medicines.past.length})</summary>
              <ul className="mt-2 space-y-1">{p.medicines.past.map((m) => <li key={m.id}><b>{m.name}</b> {m.strength} <span className="text-ink-soft">· stopped {fmtDay(m.stoppedAt)}</span></li>)}</ul>
            </details>
          )}
        </Card>

        <Card title="Hospitals and clinics" icon={<Hospital className="size-5" />}>
          {p.hospitals.length === 0 ? <p className="text-ink-soft">No visits recorded yet.</p> : (
            <ul className="space-y-2">
              {p.hospitals.map((h) => (
                <li key={h.name} className="flex items-start justify-between gap-3 rounded-2xl bg-paper px-4 py-3">
                  <div className="min-w-0"><p className="font-bold">{h.name}</p>{h.doctors.length > 0 && <p className="text-[0.92rem] text-ink-soft">{h.doctors.join(', ')}</p>}</div>
                  <div className="shrink-0 text-right text-[0.92rem]"><p className="font-bold">{h.visits} {h.visits === 1 ? 'record' : 'records'}</p><p className="text-ink-soft">last {fmtDay(h.lastVisit)}</p></div>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="Diagnoses" icon={<Stethoscope className="size-5" />}>
          <Timeline items={p.diagnoses} empty="No diagnoses recorded yet." />
        </Card>

        <Card title="Treatments and procedures" icon={<ClipboardList className="size-5" />}>
          <Timeline items={p.treatments} empty="No treatments recorded yet." />
        </Card>

        <Card title="Latest records" icon={<FileText className="size-5" />} action={<button onClick={onOpenRecord} className="font-bold text-indigo">See all</button>}>
          {p.recent.length === 0 ? <p className="text-ink-soft">Nothing yet. Add a visit, prescription or report.</p> : (
            <ul className="space-y-2">
              {p.recent.map((r) => (
                <li key={r.id} className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl bg-paper px-3 py-2.5 sm:flex-nowrap sm:px-4">
                  <TypePill t={r.type} />
                  <span className="order-last w-full font-bold sm:order-none sm:w-auto sm:min-w-0 sm:flex-1 sm:truncate">{r.title || r.diagnosis || r.reason || r.hospital || RECORD_TYPE[r.type].label}</span>
                  <span className="shrink-0 text-[0.9rem] text-ink-soft">{fmtDay(r.visitDate)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  )
}

function Stat({ label, value, danger, onClick }: { label: string; value: number; danger?: boolean; onClick: () => void }) {
  return (
    <button onClick={onClick} className={cx('min-w-0 rounded-2xl border-2 p-3 text-left transition-colors sm:p-4', danger ? 'border-missed bg-missed-soft text-missed' : 'border-line bg-surface hover:border-ink-soft')}>
      <p className="text-[1.7rem] font-bold leading-none sm:text-[2rem]">{value}</p>
      <p className={cx('mt-1 font-bold', danger ? '' : 'text-ink-soft')}>{label}</p>
    </button>
  )
}
function Card({ title, icon, action, children }: { title: string; icon: ReactNode; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="min-w-0 rounded-2xl border-2 border-line bg-surface p-4 sm:rounded-3xl sm:p-5">
      <div className="mb-3 flex items-center justify-between gap-3"><h2 className="flex items-center gap-2 text-[1.2rem] font-bold"><span className="text-ink-soft">{icon}</span>{title}</h2>{action}</div>
      {children}
    </section>
  )
}
function Info({ label, value, wide }: { label: string; value: string; wide?: boolean }) {
  return <div className={wide ? 'sm:col-span-2' : ''}><dt className="text-[0.9rem] text-ink-soft">{label}</dt><dd className="font-bold">{value}</dd></div>
}
function Timeline({ items, empty }: { items: { text: string; date: string; hospital: string }[]; empty: string }) {
  if (!items.length) return <p className="text-ink-soft">{empty}</p>
  return (
    <ol className="relative space-y-3 border-l-2 border-line pl-5">
      {items.map((x, i) => (
        <li key={i} className="relative">
          <span className="absolute -left-[1.62rem] top-1.5 size-3 rounded-full border-2 border-surface bg-indigo" />
          <p className="break-words font-bold">{x.text}</p>
          <p className="text-[0.9rem] text-ink-soft">{fmtDay(x.date)}{x.hospital ? ` · ${x.hospital}` : ''}</p>
        </li>
      ))}
    </ol>
  )
}
function TypePill({ t }: { t: RecordType }) {
  return <span className={cx('flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-[0.82rem] font-bold', RECORD_TYPE[t].cls)}>{RECORD_TYPE[t].icon}{RECORD_TYPE[t].label}</span>
}

// ---------------- records timeline with search + filters ----------------

function Records({ canEdit, hospitals, onEdit, onView, onAdd }: { canEdit: boolean; hospitals: string[]; onEdit: (r: MedRecord) => void; onView: (r: MedRecord, f: RecordFile) => void; onAdd: () => void }) {
  const [f, setF] = useState<RecordFilters>({})
  const [more, setMore] = useState(false)
  const q = useRecords(f)
  const set = (k: keyof RecordFilters) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF((x) => ({ ...x, [k]: e.target.value }))
  const active = Object.values(f).filter(Boolean).length
  const byYear = useMemo(() => {
    const m = new Map<string, MedRecord[]>()
    for (const r of q.data?.records || []) { const y = r.visitDate.slice(0, 4); m.set(y, [...(m.get(y) || []), r]) }
    return [...m.entries()]
  }, [q.data])
  const types = q.data?.facets.types

  return (
    <div className="space-y-4">
      <div className="space-y-3 rounded-3xl border-2 border-line bg-surface p-4">
        <div className="flex flex-wrap gap-2">
          <label className="relative min-w-56 flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 size-5 -translate-y-1/2 text-ink-soft" />
            <Input value={f.q || ''} onChange={set('q')} placeholder="Search hospital, doctor, diagnosis, medicine…" className="pl-11" aria-label="Search records" />
          </label>
          <div className="w-full sm:w-60"><Select value={f.type || ''} onChange={set('type')} aria-label="Record type">
            <option value="">All types</option>
            {RECORD_TYPES.map((t) => <option key={t} value={t}>{RECORD_TYPE[t].label}{types ? ` (${types[t]})` : ''}</option>)}
          </Select></div>
          <Button variant="quiet" onClick={() => setMore((m) => !m)} aria-expanded={more}><Filter className="size-5" />More filters{active > 0 && <span className="grid min-w-6 place-items-center rounded-full bg-indigo px-1.5 text-[0.8rem] leading-6 text-paper">{active}</span>}</Button>
        </div>
        {more && (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="block"><span className="mb-1 block text-[0.9rem] font-bold">Hospital or clinic</span>
              <Select value={f.hospital || ''} onChange={set('hospital')}><option value="">Any</option>{hospitals.map((h) => <option key={h}>{h}</option>)}</Select></label>
            <label className="block"><span className="mb-1 block text-[0.9rem] font-bold">Diagnosis</span><Input value={f.diagnosis || ''} onChange={set('diagnosis')} placeholder="diabetes" /></label>
            <label className="block"><span className="mb-1 block text-[0.9rem] font-bold">Medicine</span><Input value={f.medicine || ''} onChange={set('medicine')} placeholder="metformin" /></label>
            <div className="grid grid-cols-2 gap-2">
              <label className="block"><span className="mb-1 block text-[0.9rem] font-bold">From</span><Input type="date" value={f.from || ''} onChange={set('from')} /></label>
              <label className="block"><span className="mb-1 block text-[0.9rem] font-bold">To</span><Input type="date" value={f.to || ''} onChange={set('to')} /></label>
            </div>
          </div>
        )}
        {active > 0 && (
          <div className="flex flex-wrap items-center gap-2 text-[0.95rem]">
            <span className="text-ink-soft">Showing {q.data?.records.length ?? '…'} of {q.data?.total ?? '…'}</span>
            <button onClick={() => setF({})} className="flex items-center gap-1 font-bold text-indigo"><RotateCcw className="size-4" />Clear filters</button>
          </div>
        )}
      </div>

      {q.isLoading ? <Spinner /> : q.isError ? <ErrorNote error={q.error} /> : !q.data?.records.length ? (
        <Empty title={q.data?.total ? 'No records match these filters' : 'No medical records yet'} action={!q.data?.total && canEdit ? <Button onClick={onAdd}><Plus className="size-5" />Add the first record</Button> : undefined}>
          {q.data?.total ? 'Try a different word or clear the filters.' : 'Add past hospital visits, prescriptions, lab reports and discharge summaries. Upload a photo or PDF, or type the details.'}
        </Empty>
      ) : (
        <div className="space-y-6">
          {byYear.map(([year, list]) => (
            <section key={year}>
              <h3 className="mb-3 flex items-center gap-2 text-[1.1rem] font-bold text-ink-soft"><CalendarRange className="size-5" />{year}</h3>
              <ol className="relative space-y-3 border-l-2 border-line pl-5 sm:space-y-4 sm:pl-6">
                {list.map((r) => <RecordCard key={r.id} r={r} canEdit={canEdit} onEdit={() => onEdit(r)} onView={(file) => onView(r, file)} />)}
              </ol>
            </section>
          ))}
        </div>
      )}
    </div>
  )
}

function RecordCard({ r, canEdit, onEdit, onView }: { r: MedRecord; canEdit: boolean; onEdit: () => void; onView: (f: RecordFile) => void }) {
  const { elderId } = useSession()
  const toast = useToast()
  const refresh = useRefreshHistory()
  const [busy, setBusy] = useState(false)
  async function remove() {
    if (!confirm('Delete this record and its documents? This cannot be undone.')) return
    setBusy(true)
    try { await api(`/records/${r.id}`, { method: 'DELETE', elderId, lockReason: 'Delete this medical record' }); toast('Record deleted'); refresh() }
    catch (e) { if ((e as Error).message !== 'Cancelled') toast((e as Error).message, 'error') } finally { setBusy(false) }
  }
  const row = (label: string, v: string) => v ? <div><dt className="text-[0.88rem] font-bold text-ink-soft">{label}</dt><dd className="whitespace-pre-line">{v}</dd></div> : null
  return (
    <li className="rise relative">
      <span className="absolute -left-[1.8rem] top-5 grid size-4 place-items-center rounded-full border-2 border-surface bg-indigo sm:-left-[2.05rem]" />
      <article className="min-w-0 rounded-2xl border-2 border-line bg-surface p-4 hover:shadow-sm sm:rounded-3xl sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2"><TypePill t={r.type} /><span className="font-bold text-ink-soft">{fmtDay(r.visitDate)}</span></div>
            <h4 className="mt-1.5 text-[1.2rem] font-bold leading-snug">{r.title || r.diagnosis || r.reason || RECORD_TYPE[r.type].label}</h4>
            <p className="text-ink-soft">{[r.hospital, r.doctorName].filter(Boolean).join(' · ') || 'Hospital not recorded'}</p>
          </div>
          {canEdit && (
            <div className="flex gap-1">
              <button onClick={onEdit} aria-label="Edit record" className="rounded-xl p-2 text-ink-soft hover:bg-line/50 hover:text-ink"><Pencil className="size-5" /></button>
              <button onClick={remove} disabled={busy} aria-label="Delete record" className="rounded-xl p-2 text-ink-soft hover:bg-missed-soft hover:text-missed"><Trash2 className="size-5" /></button>
            </div>
          )}
        </div>
        <dl className="mt-3 grid gap-3 sm:grid-cols-2">
          {row('Reason for visit', r.reason)}
          {row('Diagnosis', r.diagnosis)}
          {row('Treatment or procedure', r.treatment)}
          {row("Doctor's notes", r.notes)}
        </dl>
        {r.medicines.length > 0 && (
          <div className="mt-3"><p className="text-[0.88rem] font-bold text-ink-soft">Medicines prescribed</p>
            <div className="mt-1 flex flex-wrap gap-1.5">{r.medicines.map((m) => <span key={m} className="flex items-center gap-1 rounded-full bg-taken-soft px-2.5 py-0.5 text-[0.92rem] font-bold text-taken"><Pill className="size-3.5" />{m}</span>)}</div>
          </div>
        )}
        {r.files.length > 0 && <div className="mt-4 grid gap-2 sm:grid-cols-2">{r.files.map((x) => <FileChip key={x.id} file={x} onOpen={() => onView(x)} />)}</div>}
        {r.createdBy && <p className="mt-3 text-[0.85rem] text-ink-soft">Added by {r.createdBy.name}{r.createdBy.role === 'doctor' ? ' (doctor)' : ''}</p>}
      </article>
    </li>
  )
}

// ---------------- allergies ----------------

function Allergies({ list, canEdit, onAdd, onEdit }: { list: Allergy[]; canEdit: boolean; onAdd: () => void; onEdit: (a: Allergy) => void }) {
  const { elderId } = useSession()
  const toast = useToast()
  const refresh = useRefreshHistory()
  async function setStatus(a: Allergy, status: 'active' | 'resolved') {
    try {
      await api(`/allergies/${a.id}`, { method: 'PUT', body: { status }, elderId, lockReason: status === 'resolved' ? `Mark the ${a.medicine} allergy as resolved` : `Mark the ${a.medicine} allergy as active again` })
      toast(status === 'resolved' ? 'Marked as resolved. It stays in the record.' : 'Allergy is active again'); refresh()
    } catch (e) { if ((e as Error).message !== 'Cancelled') toast((e as Error).message, 'error') }
  }
  const active = list.filter((a) => a.status === 'active')
  const resolved = list.filter((a) => a.status === 'resolved')
  const card = (a: Allergy) => (
    <li key={a.id} className={cx('rounded-2xl border-2 p-4 sm:rounded-3xl sm:p-5', a.status === 'active' ? 'border-missed bg-surface' : 'border-line bg-paper opacity-80')}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className={cx('flex flex-wrap items-center gap-2 text-[1.35rem] font-bold', a.status === 'active' && 'text-missed')}>{a.medicine}<SeverityPill s={a.severity} />{a.status === 'resolved' && <span className="rounded-full bg-line px-2.5 py-0.5 text-[0.8rem] font-bold text-ink-soft">Resolved</span>}</p>
          {a.ingredient && <p className="text-ink-soft">Active ingredient: <b className="text-ink">{a.ingredient}</b></p>}
        </div>
        {canEdit && (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="quiet" onClick={() => onEdit(a)}><Pencil className="size-4" />Edit</Button>
            {a.status === 'active'
              ? <Button size="sm" variant="quiet" onClick={() => setStatus(a, 'resolved')}>Mark resolved</Button>
              : <Button size="sm" variant="quiet" onClick={() => setStatus(a, 'active')}>Make active</Button>}
          </div>
        )}
      </div>
      <dl className="mt-3 grid gap-3 sm:grid-cols-3">
        <div><dt className="text-[0.88rem] font-bold text-ink-soft">Reaction</dt><dd>{a.reaction || '—'}</dd></div>
        <div><dt className="text-[0.88rem] font-bold text-ink-soft">Found on</dt><dd>{fmtDay(a.identifiedOn) || '—'}</dd></div>
        <div><dt className="text-[0.88rem] font-bold text-ink-soft">Recorded by</dt><dd>{a.createdBy?.name || '—'}{a.createdBy?.role === 'doctor' ? ' (doctor)' : ''}</dd></div>
        {a.notes && <div className="sm:col-span-3"><dt className="text-[0.88rem] font-bold text-ink-soft">Notes</dt><dd className="whitespace-pre-line">{a.notes}</dd></div>}
      </dl>
    </li>
  )
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-paper p-4">
        <p className="max-w-2xl text-ink-soft">Allergies are never deleted. Before any matching medicine is added or recorded, the app shows a warning that must be read and explained. Every override is saved in the activity log and the family is told.</p>
        {canEdit && <Button variant="danger" onClick={onAdd}><Plus className="size-5" />Add allergy</Button>}
      </div>
      {active.length === 0 && resolved.length === 0 ? (
        <Empty title="No allergies recorded">If a medicine ever caused a rash, swelling, breathing trouble or another reaction, add it here so every doctor sees it.</Empty>
      ) : (
        <>
          {active.length > 0 && <ul className="space-y-3">{active.map(card)}</ul>}
          {resolved.length > 0 && (
            <section><h3 className="mb-2 font-bold text-ink-soft">Resolved (kept for the record)</h3><ul className="space-y-3">{resolved.map(card)}</ul></section>
          )}
        </>
      )}
      <ul className="flex flex-wrap gap-2 text-[0.85rem] text-ink-soft" aria-label="Severity levels">
        {(Object.keys(SEVERITY) as (keyof typeof SEVERITY)[]).map((s) => <li key={s} className="flex items-center gap-1.5"><span className={cx('size-2.5 rounded-full', SEVERITY[s].dot)} />{SEVERITY[s].label}</li>)}
      </ul>
    </div>
  )
}

// ---------------- documents ----------------

function Documents({ canEdit, onView, onUpload }: { canEdit: boolean; onView: (r: MedRecord, f: RecordFile) => void; onUpload: () => void }) {
  const [type, setType] = useState<RecordType | ''>('')
  const [q, setQ] = useState('')
  const recs = useRecords({ type, q })
  const docs = (recs.data?.records || []).flatMap((r) => r.files.map((file) => ({ r, file })))
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2 rounded-3xl border-2 border-line bg-surface p-4">
        <label className="relative min-w-56 flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-5 -translate-y-1/2 text-ink-soft" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search documents" className="pl-11" aria-label="Search documents" />
          {q && <button onClick={() => setQ('')} aria-label="Clear search" className="absolute right-3 top-1/2 -translate-y-1/2 rounded p-1 hover:bg-line/50"><X className="size-4" /></button>}
        </label>
        <div className="w-full sm:w-60"><Select value={type} onChange={(e) => setType(e.target.value as RecordType | '')} aria-label="Document type">
          <option value="">All types</option>{RECORD_TYPES.map((t) => <option key={t} value={t}>{RECORD_TYPE[t].label}</option>)}
        </Select></div>
        {canEdit && <Button onClick={onUpload}><Plus className="size-5" />Upload document</Button>}
      </div>
      {recs.isLoading ? <Spinner /> : docs.length === 0 ? (
        <Empty title="No documents yet">Upload prescriptions, lab reports, hospital bills and discharge summaries as PDF or photos. They are stored encrypted, and only you and the people you linked can open them.</Empty>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {docs.map(({ r, file }) => (
            <li key={file.id}>
              <button onClick={() => onView(r, file)} className="flex h-full w-full flex-col gap-3 rounded-3xl border-2 border-line bg-surface p-4 text-left hover:border-indigo hover:shadow-sm">
                <div className="flex items-center gap-3">
                  <span className={cx('grid size-12 shrink-0 place-items-center rounded-2xl', file.mime === 'application/pdf' ? 'bg-missed-soft text-missed' : 'bg-dusk text-dusk-ink')}><FileText className="size-6" /></span>
                  <span className="min-w-0"><span className="block truncate font-bold">{file.name}</span><span className="block text-[0.88rem] text-ink-soft">{file.mime === 'application/pdf' ? 'PDF' : 'Image'} · {fmtSize(file.size)}</span></span>
                </div>
                <div className="mt-auto flex flex-wrap items-center gap-2 text-[0.9rem]"><TypePill t={r.type} /><span className="text-ink-soft">{fmtDay(r.visitDate)}{r.hospital ? ` · ${r.hospital}` : ''}</span></div>
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="flex items-center gap-2 text-[0.9rem] text-ink-soft"><Phone className="size-4" />On the phone, choose “Camera” in the file picker to photograph a paper prescription.</p>
    </div>
  )
}
