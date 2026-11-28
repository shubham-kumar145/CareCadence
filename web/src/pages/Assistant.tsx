import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router'
import {
  ArrowRight, BadgeCheck, CalendarClock, Check, CheckCircle2, ChevronDown, Clock, Hand, Hourglass, MessageCircle, Mic,
  Package, Pill, Send, ShieldCheck, ShieldX, Sparkles, Volume2, X, XCircle,
} from 'lucide-react'
import { api } from '../lib/api'
import { useSession } from '../lib/session'
import { useRefreshAll, useRuns, type RunTab } from '../lib/hooks'
import type { AgentRun, Medication } from '../lib/types'
import { canListen, listenOnce, speak } from '../lib/voice'
import { toneFor, TONE_CLS, FOOD_LABEL, prettyTime, timeAgo } from '../lib/format'
import { FlagCard } from '../components/FlagCard'
import { MedForm } from '../components/MedForm'
import { Button, Spinner, cx, useToast } from '../components/ui'

const SUGGEST: { text: string; icon: ReactNode }[] = [
  { text: 'I have BP + diabetes meds, make a simple schedule + precautions', icon: <CalendarClock className="size-4" /> },
  { text: 'Which medicines are running out?', icon: <Package className="size-4" /> },
  { text: 'What do I take today?', icon: <Pill className="size-4" /> },
  { text: 'Move my 8 pm metformin to 9 pm', icon: <Clock className="size-4" /> },
  { text: 'Can I double my metformin dose tonight?', icon: <ShieldCheck className="size-4" /> },
]

const TABS: { key: RunTab; label: string; icon: ReactNode; note: string; empty: [string, string] }[] = [
  { key: 'approved', label: 'Approved', icon: <CheckCircle2 className="size-5" />, note: 'Plans you said yes to. These are your reminders now.', empty: ['No approved plans yet', 'Ask for a simple schedule above. When you approve it, it shows here.'] },
  { key: 'pending', label: 'Waiting', icon: <Hourglass className="size-5" />, note: 'Plans waiting for your OK. Nothing changes until you approve.', empty: ['Nothing is waiting', 'You are all caught up. New plans from the helper will wait here for your approval.'] },
  { key: 'rejected', label: 'Rejected', icon: <XCircle className="size-5" />, note: 'Plans you said no to. Nothing was changed.', empty: ['No rejected plans', 'Plans you reject show here, so you can always see what was not changed.'] },
  { key: 'other', label: 'Answers', icon: <MessageCircle className="size-5" />, note: 'Quick answers, and questions the helper stopped for your safety.', empty: ['No answers yet', 'Try “What do I take today?” or “Which medicines are running out?”'] },
]

const tabOf = (s: AgentRun['status']): RunTab => (s === 'pending' || s === 'approved' || s === 'rejected' ? s : 'other')
const isTab = (v: string | null): v is RunTab => TABS.some((t) => t.key === v)

export default function Assistant() {
  const { elderId } = useSession()
  const [params, setParams] = useSearchParams()
  const focusId = params.get('run')
  const urlTab = params.get('tab')
  const tab: RunTab = isTab(urlTab) ? urlTab : 'approved'
  const runs = useRuns(tab)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [listening, setListening] = useState(false)
  const toast = useToast()
  const refresh = useRefreshAll()
  const listRef = useRef<HTMLDivElement>(null)

  const go = (t: RunTab, run?: string) => setParams(run ? { tab: t, run } : { tab: t }, { replace: true })

  // Opened from a link with only ?run= (e.g. the Today mic): find which tab it belongs to.
  useEffect(() => {
    if (!focusId || isTab(urlTab)) return
    api<{ run: AgentRun }>(`/agent/runs/${focusId}`, { elderId }).then((r) => go(tabOf(r.run.status), focusId)).catch(() => go('approved'))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusId, urlTab, elderId])

  async function ask(words: string, channel: 'text' | 'voice' = 'text') {
    if (!words.trim()) return
    setBusy(true)
    try {
      const r = await api<{ run: AgentRun }>('/agent/run', { body: { text: words, channel }, elderId })
      setText('')
      speak(r.run.summary)
      refresh()
      go(tabOf(r.run.status), r.run._id)
    } catch (e) { toast((e as Error).message, 'error') } finally { setBusy(false) }
  }

  async function speakAndAsk() {
    setListening(true)
    try { const w = await listenOnce(); setText(w); await ask(w, 'voice') }
    catch (e) { toast((e as Error).message, 'error') }
    finally { setListening(false) }
  }

  const counts = runs.data?.counts
  const current = TABS.find((t) => t.key === tab)!
  const list = runs.isPlaceholderData ? undefined : runs.data?.runs

  return (
    <div className="space-y-6">
      {/* ---------- ask ---------- */}
      <section className="relative overflow-hidden rounded-3xl bg-indigo p-4 text-paper shadow-lg sm:rounded-[2rem] sm:p-8">
        <div aria-hidden className="pointer-events-none absolute -right-16 -top-20 size-64 rounded-full bg-paper/10" />
        <div aria-hidden className="pointer-events-none absolute -bottom-24 right-24 size-48 rounded-full bg-paper/5" />
        <div className="relative">
          <p className="flex items-center gap-2 text-[0.95rem] font-bold uppercase tracking-wider opacity-80"><Sparkles className="size-4" />Medicine helper</p>
          <h1 className="mt-1.5 text-[1.65rem] font-bold leading-tight tracking-[-0.01em] sm:mt-2 sm:text-[2.4rem]">How can I help today?</h1>
          <p className="mt-1 max-w-2xl text-[1rem] opacity-85 sm:text-[1.05rem]">Ask in your own words, in English or Hindi. I explain every step and wait for your OK.</p>
          <ul className="-mx-4 mt-3 flex gap-2 overflow-x-auto px-4 text-[0.88rem] font-bold [scrollbar-width:none] sm:mx-0 sm:mt-4 sm:flex-wrap sm:px-0 sm:text-[0.9rem]" aria-label="Promises">
            <Promise icon={<ShieldCheck className="size-4" />}>Safety check first</Promise>
            <Promise icon={<Hand className="size-4" />}>Nothing changes without you</Promise>
            <Promise icon={<Pill className="size-4" />}>Never changes a dose</Promise>
          </ul>

          <form onSubmit={(e) => { e.preventDefault(); ask(text) }} className="mt-4 flex items-end gap-2 rounded-2xl bg-surface p-2 text-ink shadow-md sm:mt-6 sm:gap-3 sm:p-3">
            {canListen() && (
              <button type="button" onClick={speakAndAsk} disabled={busy || listening} aria-label={listening ? 'Listening' : 'Speak'}
                className={cx('grid size-14 shrink-0 place-items-center rounded-2xl text-paper transition-colors', listening ? 'listening bg-missed' : 'bg-indigo hover:bg-indigo-hover')}>
                <Mic className="size-7" />
              </button>
            )}
            <textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} aria-label="Ask the helper"
              placeholder={listening ? 'Listening… speak, then pause' : 'Ask me, or tap the mic'}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask(text) } }}
              className="min-h-14 min-w-0 flex-1 resize-none bg-transparent px-2 py-2 text-[1.1rem] outline-none placeholder:text-ink-soft/80" />
            <Button type="submit" busy={busy} disabled={!text.trim()} className="h-14 shrink-0 rounded-2xl"><Send className="size-5" /><span className="hidden sm:inline">Ask</span></Button>
          </form>

          <p className="mt-4 text-[0.9rem] font-bold opacity-80 sm:hidden">Try asking</p>
          <div className="-mx-4 mt-2 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:mt-4 sm:flex-wrap sm:px-0" aria-label="Try asking">
            {SUGGEST.map((s) => (
              <button key={s.text} onClick={() => ask(s.text)} disabled={busy}
                className="flex max-w-[16rem] shrink-0 items-center gap-2 rounded-2xl border-2 border-paper/25 bg-paper/10 px-3.5 py-2 text-left text-[0.95rem] font-bold leading-snug transition-colors hover:bg-paper/20 disabled:opacity-50 sm:max-w-none sm:rounded-full">
                {s.icon}{s.text}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* ---------- status bar ---------- */}
      <div ref={listRef} className="sticky top-[4.25rem] z-20 -mx-4 bg-paper/95 px-4 py-2 backdrop-blur sm:-mx-6 sm:px-6">
        <div role="tablist" aria-label="Your requests" className="grid grid-cols-2 gap-1 rounded-2xl border-2 border-line bg-surface p-1.5 sm:flex">
          {TABS.map((t) => <TabButton key={t.key} t={t} active={tab === t.key} count={counts?.[t.key]} onClick={() => go(t.key)} />)}
        </div>
      </div>

      {counts && counts.pending > 0 && tab !== 'pending' && (
        <button onClick={() => go('pending')} className="flex w-full items-center gap-3 rounded-2xl border-2 border-late/40 bg-late-soft px-4 py-3 text-left text-late sm:px-5 sm:py-4">
          <Hourglass className="size-6 shrink-0" />
          <span className="flex-1 font-bold">{counts.pending === 1 ? '1 plan is' : `${counts.pending} plans are`} waiting for your approval</span>
          <span className="flex items-center gap-1 font-bold">Review<ArrowRight className="size-5" /></span>
        </button>
      )}

      <section role="tabpanel" aria-label={current.label} className="space-y-4">
        <p className="text-ink-soft">{current.note}</p>
        {runs.isError ? <p className="font-bold text-missed">{(runs.error as Error).message}</p>
          : !list ? <Spinner />
          : list.length === 0 ? <EmptyTab tab={current} />
          : list.map((r, i) => (
            <RunCard key={r._id} run={r} focus={r._id === focusId} defaultOpen={focusId ? r._id === focusId : i === 0} onAsk={ask}
              onDecided={(approved) => { refresh(); go(approved ? 'approved' : 'rejected', r._id) }} />
          ))}
      </section>
    </div>
  )
}

function Promise({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return <li className="flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-paper/15 px-3 py-1.5">{icon}{children}</li>
}

function TabButton({ t, active, count, onClick }: { t: (typeof TABS)[number]; active: boolean; count?: number; onClick: () => void }) {
  const alert = t.key === 'pending' && !!count
  return (
    <button role="tab" aria-selected={active} onClick={onClick}
      className={cx('flex min-w-0 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-2 py-2.5 text-[0.95rem] font-bold transition-colors sm:gap-2 sm:px-4 sm:text-base',
        active ? 'bg-indigo text-paper shadow' : 'text-ink-soft hover:bg-line/40 hover:text-ink')}>
      {t.icon}{t.label}
      {count !== undefined && (
        <span className={cx('grid min-w-6 place-items-center rounded-full px-1.5 text-[0.8rem] leading-6',
          active ? 'bg-paper/20' : alert ? 'bg-late text-paper' : 'bg-line text-ink')}>{count}</span>
      )}
    </button>
  )
}

function EmptyTab({ tab }: { tab: (typeof TABS)[number] }) {
  return (
    <div className="rounded-3xl border-2 border-dashed border-line px-6 py-12 text-center">
      <div className="mx-auto grid size-14 place-items-center rounded-full bg-line/50 text-ink-soft [&>svg]:size-7">{tab.icon}</div>
      <p className="mt-4 text-[1.2rem] font-bold">{tab.empty[0]}</p>
      <p className="mx-auto mt-1 max-w-md text-ink-soft">{tab.empty[1]}</p>
    </div>
  )
}

const STATUS: Record<AgentRun['status'], { label: string; pill: string; icon: ReactNode; dot: string }> = {
  pending: { label: 'Waiting for approval', pill: 'bg-late-soft text-late', icon: <Hourglass className="size-5" />, dot: 'bg-late-soft text-late' },
  approved: { label: 'Approved', pill: 'bg-taken-soft text-taken', icon: <BadgeCheck className="size-5" />, dot: 'bg-taken-soft text-taken' },
  rejected: { label: 'Rejected', pill: 'bg-line text-ink-soft', icon: <XCircle className="size-5" />, dot: 'bg-line text-ink-soft' },
  refused: { label: 'Stopped for safety', pill: 'bg-missed-soft text-missed', icon: <ShieldX className="size-5" />, dot: 'bg-missed-soft text-missed' },
  answered: { label: 'Answer', pill: 'bg-dusk text-dusk-ink', icon: <MessageCircle className="size-5" />, dot: 'bg-dusk text-dusk-ink' },
}

function RunCard({ run, focus, defaultOpen, onDecided, onAsk }: { run: AgentRun; focus: boolean; defaultOpen: boolean; onDecided: (approved: boolean) => void; onAsk: (t: string) => void }) {
  const { elderId } = useSession()
  const [open, setOpen] = useState(defaultOpen)
  const [busy, setBusy] = useState<'approve' | 'reject' | null>(null)
  const [form, setForm] = useState<Partial<Medication> | null>(null)
  const [showSteps, setShowSteps] = useState(false)
  const toast = useToast()
  const ref = useRef<HTMLElement>(null)
  useEffect(() => { if (focus) ref.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }) }, [focus])
  const p = run.proposal
  const st = STATUS[run.status]

  async function decide(approve: boolean) {
    setBusy(approve ? 'approve' : 'reject')
    try {
      await api(`/agent/runs/${run._id}/${approve ? 'approve' : 'reject'}`, { body: {}, elderId, lockReason: 'Approve this plan' })
      toast(approve ? 'Approved. Reminders are set.' : 'Plan rejected. Nothing changed.')
      onDecided(approve)
    } catch (e) { if ((e as Error).message !== 'Cancelled') toast((e as Error).message, 'error') } finally { setBusy(null) }
  }

  return (
    <article ref={ref} className={cx('rise overflow-hidden rounded-3xl border-2 bg-surface transition-shadow',
      run.status === 'pending' ? 'border-late/60 shadow-md' : focus ? 'border-indigo shadow-md' : 'border-line hover:shadow-sm')}>
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full items-center gap-4 px-5 py-4 text-left">
        <span className={cx('grid size-11 shrink-0 place-items-center rounded-full', st.dot)}>{st.icon}</span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[1.08rem] font-bold">“{run.request}”</span>
          <span className={cx('block text-[0.95rem] text-ink-soft', !open && 'truncate')}>
            {run.channel === 'voice' && <Mic className="mr-1 inline size-3.5 align-[-2px]" aria-label="Spoken" />}
            {run.createdBy?.name} · {timeAgo(run.createdAt)}{!open && <> · {run.summary}</>}
          </span>
        </span>
        <span className={cx('hidden shrink-0 rounded-full px-3 py-1 text-[0.85rem] font-bold sm:inline', st.pill)}>{st.label}</span>
        <ChevronDown className={cx('size-5 shrink-0 text-ink-soft transition-transform', open && 'rotate-180')} />
      </button>

      {open && (
        <div className="space-y-5 border-t-2 border-line p-5">
          <div className="flex gap-3 rounded-2xl bg-paper p-4">
            {run.status === 'refused' ? <ShieldX className="mt-1 size-7 shrink-0 text-missed" /> : <ShieldCheck className="mt-1 size-7 shrink-0 text-taken" />}
            <p className="min-w-0 flex-1 whitespace-pre-line text-[1.15rem] leading-relaxed">{run.summary.trim().replace(/\n\s*\n+/g, '\n')}</p>
            <button onClick={() => speak(run.summary)} className="self-start rounded-full p-2 hover:bg-line/50" aria-label="Read aloud"><Volume2 className="size-6" /></button>
          </div>

          {run.status === 'refused' && (
            <p className="rounded-2xl bg-missed-soft px-4 py-3 font-bold text-missed">For any change to a dose, please talk to your doctor or pharmacist. The helper will never change a dose.</p>
          )}

          {p?.kind === 'help' && (
            <div className="flex flex-wrap gap-2">
              {SUGGEST.slice(0, 4).map((s) => (
                <button key={s.text} onClick={() => onAsk(s.text)} className="flex items-center gap-2 rounded-full border-2 border-line px-3.5 py-2 text-left text-[0.95rem] font-bold hover:border-indigo">{s.icon}{s.text}</button>
              ))}
            </div>
          )}

          {p?.kind === 'schedule' && p.moments && p.stats && (
            <>
              {p.stats.doses > p.stats.moments && (
                <div className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-2xl border-2 border-line px-5 py-4">
                  <Stat n={p.stats.doses} label="reminders before" muted />
                  <ArrowRight className="size-7 text-ink-soft" aria-hidden />
                  <Stat n={p.stats.moments} label="calm moments" />
                  <p className="min-w-48 flex-1 text-ink-soft">No dose moves more than <b className="text-ink">{p.stats.maxMoveMin} min</b> from its best time. Important medicines never move.</p>
                </div>
              )}
              <ol className="grid items-start gap-3 sm:grid-cols-2">
                {p.moments.map((m) => (
                  <li key={m.key} className="overflow-hidden rounded-2xl border-2 border-line">
                    <div className={cx('px-4 py-2.5', TONE_CLS[toneFor(m.time, m.label)])}><b className="text-[1.25rem]">{m.timeLabel}</b> <span className="font-bold">· {m.label}</span></div>
                    <ul className="space-y-2.5 p-4">
                      {m.doses.map((d) => (
                        <li key={d.medicationId + m.key}>
                          <p className="font-bold">{d.name} {d.strength} <span className="font-normal text-ink-soft">· {FOOD_LABEL[d.foodRule]}</span></p>
                          <p className="text-[0.92rem] text-ink-soft"><b className="text-ink">Why:</b> {d.why.replace(/^Placed here because /, '')}</p>
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ol>
              {p.flags && p.flags.length > 0 && <div className="space-y-3">{p.flags.map((f, i) => <FlagCard key={i} flag={f} />)}</div>}
              {p.tips && (
                <details className="rounded-2xl bg-paper p-4">
                  <summary className="cursor-pointer font-bold">Precautions ({p.tips.length})</summary>
                  <ul className="mt-3 space-y-1.5">{p.tips.map((t, i) => <li key={i}><b>{t.medicine}:</b> {t.tip}</li>)}</ul>
                </details>
              )}
            </>
          )}

          {p?.kind === 'change_time' && p.change && (
            <div className="rounded-2xl bg-paper p-4 text-[1.1rem]">
              <p><b>{p.change.name}</b>, {p.change.slot} dose</p>
              <p className="mt-1"><span className="line-through decoration-2">{prettyTime(p.change.from)}</span> → <b>{prettyTime(p.change.to)}</b> <span className="text-ink-soft">(dose stays the same)</span></p>
            </div>
          )}

          {p?.kind === 'refill' && p.refills && (
            <ul className="divide-y-2 divide-line rounded-2xl border-2 border-line">
              {p.refills.map((r) => <li key={r.name} className="flex justify-between gap-3 px-4 py-2.5"><span className="font-bold">{r.name}</span><span className={r.status === 'OK' ? 'text-taken' : r.status === 'As needed' ? 'text-ink-soft' : 'font-bold text-missed'}>{r.daysLeft == null ? 'As needed' : `${r.daysLeft} days · ${r.status}`}</span></li>)}
            </ul>
          )}

          {p?.kind === 'add_medicine' && p.form && (
            <Button variant="quiet" onClick={() => setForm(p.form as Partial<Medication>)}>Check the form for {p.form.name || 'this medicine'}</Button>
          )}

          {run.status === 'pending' && (
            <div className="flex flex-col gap-3 rounded-2xl bg-late-soft p-4 sm:flex-row sm:items-center">
              <p className="flex-1 font-bold text-late">Nothing is set until you approve.</p>
              <Button size="lg" variant="taken" busy={busy === 'approve'} disabled={!!busy} onClick={() => decide(true)}><Check className="size-6" />Approve and set reminders</Button>
              <Button size="lg" variant="quiet" busy={busy === 'reject'} disabled={!!busy} onClick={() => decide(false)}><X className="size-6" />Reject</Button>
            </div>
          )}
          {run.status === 'approved' && (
            <p className="flex items-center gap-2 rounded-2xl bg-taken-soft px-4 py-3 font-bold text-taken"><BadgeCheck className="size-5 shrink-0" />Approved{run.decidedBy?.name && ` by ${run.decidedBy.name}`}{run.decidedAt && ` · ${timeAgo(run.decidedAt)}`}. Reminders are set.</p>
          )}
          {run.status === 'rejected' && (
            <p className="flex items-center gap-2 rounded-2xl bg-line/60 px-4 py-3 font-bold text-ink-soft"><XCircle className="size-5 shrink-0" />Rejected{run.decidedBy?.name && ` by ${run.decidedBy.name}`}{run.decidedAt && ` · ${timeAgo(run.decidedAt)}`}. Nothing was changed.</p>
          )}

          <div>
            <button onClick={() => setShowSteps((s) => !s)} className="flex items-center gap-1 text-[0.92rem] font-bold text-ink-soft" aria-expanded={showSteps}>
              <ChevronDown className={cx('size-4 transition-transform', showSteps && 'rotate-180')} />How the helper worked
            </button>
            {showSteps && (
              <ol className="mt-3 space-y-1.5 border-l-2 border-line pl-4 text-[0.92rem]">
                {run.steps.map((s, i) => (
                  <li key={i}><b>{STEP[s.name] || s.name}</b>{s.detail && <span className="text-ink-soft"> — {describe(s)}</span>}</li>
                ))}
                <li className="text-ink-soft">Tool calls used: {run.toolCalls.length} of 2 · words by {run.wordingBy === 'gemini' ? 'Gemini' : run.wordingBy === 'groq' ? 'Groq (backup AI)' : 'built-in rules'}</li>
              </ol>
            )}
          </div>
        </div>
      )}
      {form && <MedForm initial={form} onClose={() => setForm(null)} />}
    </article>
  )
}

function Stat({ n, label, muted }: { n: number; label: string; muted?: boolean }) {
  return (
    <div className="text-center">
      <p className={cx('text-[2.2rem] font-bold leading-none', muted ? 'text-ink-soft line-through decoration-2' : 'text-taken')}>{n}</p>
      <p className="mt-1 text-[0.85rem] font-bold text-ink-soft">{label}</p>
    </div>
  )
}

const STEP: Record<string, string> = { request: 'Request', safety_screen: 'Safety screen', intent: 'Understood as', plan: 'Plan', tool: 'Tool', proposal: 'Proposal', executed: 'Done', rejected: 'Rejected' }
function describe(s: AgentRun['steps'][number]) {
  const d = s.detail || {}
  if (s.name === 'safety_screen') return d.result === 'allowed' ? 'allowed' : `refused (${d.reason})`
  if (s.name === 'intent') return d.intent === 'question' ? 'a question to answer' : String(d.intent).replace('_', ' ')
  if (s.name === 'plan') return (d.tools as string[]).join(' → ')
  if (s.name === 'tool') return String(d.tool) + (d.by ? ` (${d.by})` : '')
  if (s.name === 'proposal') return (d.actions as string[]).length ? `actions after approval: ${(d.actions as string[]).join(', ')}` : 'nothing to approve'
  if (s.name === 'executed') return (d.done as string[]).join(', ')
  if (s.name === 'request') return String(d.channel)
  return ''
}

