import { useState } from 'react'
import { ShieldCheck, ShieldAlert } from 'lucide-react'
import { useAudit } from '../lib/hooks'
import { api } from '../lib/api'
import { Button, Empty, PageTitle, Spinner } from '../components/ui'

const ACTION: Record<string, string> = {
  'dose.taken': 'Dose taken', 'dose.taken_late': 'Dose taken late (corrected)', 'dose.missed': 'Dose marked missed', 'dose.snoozed': 'Reminder snoozed',
  'medication.added': 'Medicine added', 'medication.updated': 'Medicine changed', 'medication.stopped': 'Medicine stopped', 'medication.refilled': 'Stock added',
  'agent.proposed': 'Helper made a plan', 'agent.approved': 'Plan approved', 'agent.rejected': 'Plan rejected', 'agent.refused': 'Helper refused (safety)', 'agent.answered': 'Helper answered',
  'ladder.caregiver_alert': 'Caregiver alerted', 'care.linked': 'Joined the care circle', 'care.removed': 'Removed from the care circle', 'profile.updated': 'Profile changed', 'user.registered': 'Account created',
  'history.viewed': 'Medical history opened', 'record.created': 'Medical record added', 'record.updated': 'Medical record changed', 'record.deleted': 'Medical record deleted', 'record.viewed': 'Medical record opened',
  'file.uploaded': 'Document uploaded', 'file.viewed': 'Document opened', 'file.downloaded': 'Document downloaded', 'file.deleted': 'Document deleted',
  'allergy.added': 'Allergy recorded', 'allergy.updated': 'Allergy changed', 'allergy.resolved': 'Allergy marked resolved', 'allergy.warning_overridden': 'ALLERGY WARNING OVERRIDDEN',
}

function detail(d: Record<string, unknown>) {
  const parts: string[] = []
  if (d.medicine) parts.push(String(d.medicine))
  if (d.medicines) parts.push(String(d.medicines))
  if (d.moment) parts.push(String(d.moment))
  if (d.reason) parts.push(String(d.reason).replace('_', ' '))
  if (d.intent) parts.push(String(d.intent).replace('_', ' '))
  if (d.caregiver) parts.push(String(d.caregiver))
  if (d.person) parts.push(String(d.person))
  if (d.hospital) parts.push(String(d.hospital))
  if (d.file) parts.push(String(d.file))
  if (d.allergies) parts.push(`allergy: ${String(d.allergies)}`)
  if (d.severity && d.severity !== 'unknown') parts.push(String(d.severity))
  if (d.source && d.source !== 'app') parts.push(`via ${d.source}`)
  if (Array.isArray(d.fields)) parts.push((d.fields as string[]).join(', '))
  return parts.join(' · ')
}

export default function Log() {
  const q = useAudit()
  const [verify, setVerify] = useState<{ ok: boolean; total: number; brokenAt?: number } | null>(null)
  if (q.isLoading) return <Spinner />
  const rows = q.data?.rows || []
  return (
    <div className="space-y-6">
      <PageTitle title="Activity log" sub="Every dose, change and helper decision. Rows can be added but never edited."
        action={<Button variant="quiet" onClick={() => api<typeof verify>('/audit/verify').then(setVerify)}>Check the log</Button>} />
      {verify && (
        <p className={`flex items-center gap-2 rounded-2xl px-4 py-3 font-bold ${verify.ok ? 'bg-taken-soft text-taken' : 'bg-missed-soft text-missed'}`}>
          {verify.ok ? <ShieldCheck className="size-6" /> : <ShieldAlert className="size-6" />}
          {verify.ok ? `All ${verify.total} entries are linked and unchanged.` : `Entry ${verify.brokenAt} was changed. The log is not intact.`}
        </p>
      )}
      {rows.length === 0 ? <Empty title="Nothing yet" /> : (
        <ol className="overflow-hidden rounded-3xl border-2 border-line bg-surface">
          {rows.map((r) => (
            <li key={r.seq} className="grid gap-1 border-b-2 border-line px-5 py-3 last:border-0 sm:grid-cols-[150px_1fr_auto] sm:items-baseline sm:gap-4">
              <time className="text-[0.9rem] text-ink-soft">{new Date(r.at).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</time>
              <p><b>{ACTION[r.action] || r.action}</b> <span className="text-ink-soft">{detail(r.data)}</span></p>
              <p className="text-[0.85rem] text-ink-soft">{r.actorName} · #{r.seq} · {r.hash.slice(0, 8)}</p>
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}
