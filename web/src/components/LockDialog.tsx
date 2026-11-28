import { useState } from 'react'
import { Lock } from 'lucide-react'
import { api } from '../lib/api'
import { Button, Field, Input, Modal, ErrorNote } from './ui'

/** Caregiver lock on the web: confirm with password to get a one-time proof. In the app, the phone uses fingerprint/face instead. */
export function LockDialog({ reason, onProof, onCancel }: { reason: string; onProof: (p: string) => void; onCancel: () => void }) {
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<unknown>(null)
  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true); setErr(null)
    try {
      const r = await api<{ proof: string }>('/auth/lock-proof', { body: { method: 'password', password } })
      onProof(r.proof)
    } catch (e2) { setErr(e2) } finally { setBusy(false) }
  }
  return (
    <Modal title="Caregiver lock" onClose={onCancel}>
      <form onSubmit={submit} className="space-y-4">
        <div className="flex gap-3 rounded-2xl bg-dusk p-4 text-dusk-ink">
          <Lock className="mt-0.5 size-6 shrink-0" aria-hidden />
          <p><b>{reason}.</b> Changes to medicines need a check, so nothing is changed by mistake. On the phone app this is your fingerprint or face.</p>
        </div>
        <Field label="Your password">
          <Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </Field>
        <ErrorNote error={err} />
        <div className="flex gap-3">
          <Button type="button" variant="quiet" onClick={onCancel} className="flex-1">Cancel</Button>
          <Button type="submit" busy={busy} className="flex-1">Confirm</Button>
        </div>
      </form>
    </Modal>
  )
}
