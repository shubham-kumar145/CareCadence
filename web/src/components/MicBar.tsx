import { useState } from 'react'
import { useNavigate } from 'react-router'
import { Mic, Send } from 'lucide-react'
import { api } from '../lib/api'
import { useSession } from '../lib/session'
import { useRefreshAll } from '../lib/hooks'
import { canListen, listenOnce, speak } from '../lib/voice'
import type { AgentRun } from '../lib/types'
import { cx, useToast } from './ui'

/** Speak or type: "I took my morning tablets", "make a simple schedule", "add Metformin 500 mg 1-0-1". */
export function MicBar({ placeholder = 'Say “I took my tablets”' }: { placeholder?: string }) {
  const { elderId } = useSession()
  const [text, setText] = useState('')
  const [listening, setListening] = useState(false)
  const [busy, setBusy] = useState(false)
  const [reply, setReply] = useState<string | null>(null)
  const toast = useToast()
  const refresh = useRefreshAll()
  const nav = useNavigate()

  async function send(words: string) {
    if (!words.trim()) return
    setBusy(true); setReply(null)
    try {
      const r = await api<{ kind: 'took' | 'agent'; reply: string; run?: AgentRun }>('/assist/voice', { body: { text: words }, elderId })
      setReply(r.reply)
      speak(r.reply)
      refresh()
      if (r.kind === 'agent' && r.run && (r.run.status === 'pending' || r.run.proposal?.kind === 'add_medicine')) nav(`/assistant?run=${r.run._id}`)
      setText('')
    } catch (e) { toast((e as Error).message, 'error') } finally { setBusy(false) }
  }

  async function listen() {
    setListening(true)
    try { const words = await listenOnce(); setText(words); await send(words) }
    catch (e) { toast((e as Error).message, 'error') }
    finally { setListening(false) }
  }

  return (
    <div>
      <form onSubmit={(e) => { e.preventDefault(); send(text) }} className="flex items-center gap-2 rounded-2xl border-2 border-line bg-surface p-2 focus-within:border-indigo">
        {canListen() && (
          <button type="button" onClick={listen} disabled={busy || listening} aria-label="Speak"
            className={cx('grid size-12 shrink-0 place-items-center rounded-xl text-paper', listening ? 'listening bg-missed' : 'bg-indigo hover:bg-indigo-hover')}>
            <Mic className="size-6" />
          </button>
        )}
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder={listening ? 'Listening…' : placeholder} aria-label="Ask the helper"
          className="h-12 min-w-0 flex-1 bg-transparent px-2 outline-none placeholder:text-ink-soft/80" />
        <button type="submit" disabled={busy || !text.trim()} aria-label="Send" className="grid size-12 shrink-0 place-items-center rounded-xl text-indigo hover:bg-line/50 disabled:opacity-40"><Send className="size-6" /></button>
      </form>
      {reply && <p className="pop mt-3 rounded-2xl bg-taken-soft px-4 py-3 font-bold text-taken" role="status">{reply}</p>}
    </div>
  )
}
