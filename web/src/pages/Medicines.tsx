import { useMemo, useState } from 'react'
import { Camera, Pencil, Plus, Search, Trash2, PackagePlus } from 'lucide-react'
import { useMeds, useRefreshAll } from '../lib/hooks'
import { useSession } from '../lib/session'
import { api } from '../lib/api'
import type { Flag, Medication } from '../lib/types'
import { FOOD_LABEL, freqText } from '../lib/format'
import { MedForm } from '../components/MedForm'
import { ScanPrescription } from '../components/ScanPrescription'
import { FlagCard } from '../components/FlagCard'
import { Button, Empty, Field, Input, Modal, PageTitle, Spinner, cx, useToast } from '../components/ui'

const FILTERS = ['All', 'Morning', 'Night', 'Running low', 'Important'] as const
const STOCK_CLS = { OK: 'text-taken', Soon: 'text-late', 'Reorder now': 'text-missed', 'As needed': 'text-ink-soft' }

export default function Medicines() {
  const { elderId, user, circle } = useSession()
  const q = useMeds()
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>('All')
  const [editing, setEditing] = useState<Partial<Medication> | null>(null)
  const [refilling, setRefilling] = useState<Medication | null>(null)
  const [scanning, setScanning] = useState(false)
  const [flags, setFlags] = useState<Flag[]>([])
  const refresh = useRefreshAll()
  const toast = useToast()
  const canEdit = user?.role === 'elder' || circle.find((c) => c.elderId === elderId)?.canEdit

  const list = useMemo(() => {
    const meds = q.data?.medications || []
    const s = query.trim().toLowerCase()
    return meds.filter((m) => {
      if (s && ![m.name, m.ingredient, m.group, m.condition].some((x) => x?.toLowerCase().includes(s))) return false
      if (filter === 'Morning') return /^1|OD|BD|TDS|QID/.test(m.frequency.toUpperCase())
      if (filter === 'Night') return /1$|BD|TDS|QID|HS/.test(m.frequency.toUpperCase())
      if (filter === 'Running low') return m.refill.status === 'Soon' || m.refill.status === 'Reorder now'
      if (filter === 'Important') return m.critical
      return true
    })
  }, [q.data, query, filter])

  async function stop(m: Medication) {
    if (!confirm(`Stop ${m.name}? Only do this if your doctor told you to.`)) return
    try {
      await api(`/medications/${m.id}`, { method: 'DELETE', elderId, lockReason: `Confirm stopping ${m.name}` })
      toast(`${m.name} stopped`); refresh()
    } catch (e) { if ((e as Error).message !== 'Cancelled') toast((e as Error).message, 'error') }
  }

  return (
    <div className="space-y-6">
      <PageTitle title="Medicines" sub={q.data ? `${q.data.medications.length} active` : undefined}
        action={canEdit && (
          <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto">
            <Button variant="quiet" onClick={() => setScanning(true)}><Camera className="size-5 text-indigo" />Scan photo</Button>
            <Button onClick={() => setEditing({})}><Plus className="size-5" /><span className="sm:hidden">Add</span><span className="hidden sm:inline">Add medicine</span></Button>
          </div>
        )} />

      {flags.length > 0 && <section className="space-y-3" aria-label="Things to check">{flags.map((f, i) => <FlagCard key={i} flag={f} />)}</section>}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-5 -translate-y-1/2 text-ink-soft" aria-hidden />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search by name, brand or condition" className="pl-11" aria-label="Search medicines" />
        </div>
        <div className="flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Filter">
          {FILTERS.map((f) => (
            <button key={f} onClick={() => setFilter(f)} aria-pressed={filter === f}
              className={cx('h-11 shrink-0 rounded-full border-2 px-4 font-bold', filter === f ? 'border-indigo bg-indigo text-paper' : 'border-line bg-surface text-ink-soft')}>{f}</button>
          ))}
        </div>
      </div>

      {q.isLoading ? <Spinner /> : list.length === 0 ? (
        <Empty title={query || filter !== 'All' ? 'Nothing matches' : 'No medicines yet'} action={canEdit && !query && filter === 'All' ? <Button onClick={() => setEditing({})}>Add the first medicine</Button> : undefined}>
          {query || filter !== 'All' ? 'Try another search or filter.' : 'Add each medicine from the prescription. Then ask the helper to make a schedule.'}
        </Empty>
      ) : (
        <ul className="divide-y-2 divide-line overflow-hidden rounded-2xl border-2 border-line bg-surface sm:rounded-3xl">
          {list.map((m) => {
            const r = m.refill
            const pct = r.daysLeft == null ? 100 : Math.min(100, (r.daysLeft / 30) * 100)
            return (
              <li key={m.id} className="grid gap-3 p-4 sm:grid-cols-[1fr_220px_auto] sm:items-center sm:gap-4 sm:p-5">
                <div className="min-w-0">
                  <p className="text-[1.2rem] font-bold leading-snug sm:text-[1.25rem]">{m.name} <span className="font-normal text-ink-soft">{m.strength}</span>{m.critical && <span className="ml-2 rounded-full bg-missed-soft px-2.5 py-0.5 align-middle text-[0.8rem] font-bold text-missed">Important</span>}</p>
                  <p className="text-ink-soft"><b className="text-ink">{m.frequency}</b> · {freqText(m.frequency)}{FOOD_LABEL[m.foodRule] !== freqText(m.frequency) && ` · ${FOOD_LABEL[m.foodRule]}`}</p>
                  <p className="text-[0.9rem] text-ink-soft">{m.condition || m.group}{Object.keys(m.times).length > 0 && ` · fixed time ${Object.values(m.times).join(', ')}`}</p>
                </div>
                <div>
                  <div className="flex items-baseline justify-between gap-2 text-[0.95rem]">
                    <span>{r.daysLeft == null ? `${m.onHand} in hand` : `${r.daysLeft} days left`}{r.reorderBy && <span className="text-ink-soft sm:hidden"> · reorder by {new Date(r.reorderBy).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</span>}</span>
                    <b className={STOCK_CLS[r.status]}>{r.status}</b>
                  </div>
                  <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-line"><div className={cx('h-full rounded-full', r.status === 'OK' ? 'bg-taken' : r.status === 'Soon' ? 'bg-[#E0A21B]' : r.status === 'Reorder now' ? 'bg-missed' : 'bg-ink-soft')} style={{ width: `${pct}%` }} /></div>
                  {r.reorderBy && <p className="mt-1 hidden text-[0.85rem] text-ink-soft sm:block">Reorder by {new Date(r.reorderBy).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</p>}
                </div>
                <div className="flex gap-1.5">
                  <Button variant="quiet" size="sm" onClick={() => setRefilling(m)} aria-label={`Add stock for ${m.name}`}><PackagePlus className="size-5" /><span className="sm:hidden lg:inline">Refill</span></Button>
                  {canEdit && <Button variant="ghost" size="sm" onClick={() => setEditing(m)} aria-label={`Edit ${m.name}`}><Pencil className="size-5" /></Button>}
                  {canEdit && <Button variant="ghost" size="sm" onClick={() => stop(m)} aria-label={`Stop ${m.name}`}><Trash2 className="size-5" /></Button>}
                </div>
              </li>
            )
          })}
        </ul>
      )}

      {editing && <MedForm initial={editing} onClose={() => setEditing(null)} onSaved={setFlags} />}
      {refilling && <RefillDialog med={refilling} onClose={() => setRefilling(null)} />}
      {scanning && <ScanPrescription onClose={() => setScanning(false)} onSaved={setFlags} />}
    </div>
  )
}

function RefillDialog({ med, onClose }: { med: Medication; onClose: () => void }) {
  const { elderId } = useSession()
  const [count, setCount] = useState(30)
  const [busy, setBusy] = useState(false)
  const refresh = useRefreshAll()
  const toast = useToast()
  return (
    <Modal title={`Refill ${med.name}`} onClose={onClose}>
      <form className="space-y-4" onSubmit={async (e) => {
        e.preventDefault(); setBusy(true)
        try { const r = await api<{ onHand: number }>(`/medications/${med.id}/refill`, { body: { count }, elderId }); toast(`${med.name}: ${r.onHand} tablets in hand`); refresh(); onClose() }
        catch (e2) { toast((e2 as Error).message, 'error') } finally { setBusy(false) }
      }}>
        <p>You have <b>{med.onHand}</b> now.</p>
        <Field label="Tablets bought"><Input type="number" min={1} value={count} onChange={(e) => setCount(Number(e.target.value))} /></Field>
        <Button type="submit" busy={busy} className="w-full">Add {count} tablets</Button>
      </form>
    </Modal>
  )
}
