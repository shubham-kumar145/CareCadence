// Bounded agent: plan -> explain -> approve -> act. At most 2 tool calls.
// The schedule, flags and refills are plain code. The AI model (Gemini) only writes the words.
import { AgentRun, Medication } from '../models/index.js';
import { safetyScreen, REFUSAL } from '../engine/safety.js';
import { detectIntent, parseMedicineText, parseTimeChange, isVoiceCheck } from '../engine/language.js';
import { checkCautions, precautions } from '../engine/cautions.js';
import { refillStatus } from '../engine/metrics.js';
import { parseFrequency } from '../engine/schedule.js';
import { RULEBOOK_VERSION, RULEBOOK_NOTE, lookup } from '../data/rulebook.js';
import { config, audit, notify, caregiversOf, HttpError } from './core.js';
import { aiText, aiTranscribe, hasAI } from './ai.js';
import { scheduleFor, regenerateDoses, todayFor, medForEngine } from './doses.js';
import { localDate, toMin, pretty } from './time.js';

const MAX_TOOL_CALLS = 2;

// ---------- tools (only these can ever run) ----------
const TOOLS = {
  async build_schedule_and_cautions({ elder }) {
    const { meds, moments, stats } = await scheduleFor(elder);
    const today = localDate(new Date(), elder.timezone);
    return {
      moments, stats,
      flags: checkCautions(meds.map(medForEngine), elder.allergies),
      tips: precautions(meds.map(medForEngine)),
      refills: meds.map((m) => ({ medicationId: String(m._id), name: `${m.name} ${m.strength}`.trim(), ...refillStatus(m, today) })),
      medCount: meds.length,
    };
  },
  async check_refills({ elder }) {
    const meds = await Medication.find({ elderId: elder._id, active: true });
    const today = localDate(new Date(), elder.timezone);
    const refills = meds.map((m) => ({ medicationId: String(m._id), name: `${m.name} ${m.strength}`.trim(), ...refillStatus(m, today) }))
      .sort((a, b) => (a.daysLeft ?? 999) - (b.daysLeft ?? 999));
    return { refills };
  },
  async summarize_day({ elder }) {
    return { today: await todayFor(elder) };
  },
  async propose_time_change({ elder, text }) {
    const parsed = parseTimeChange(text);
    if (!parsed) return { error: 'Please say the new time, like "move my metformin to 9 pm".' };
    const meds = await Medication.find({ elderId: elder._id, active: true });
    const target = parsed.medicineWord
      ? meds.find((m) => lookup(m.name)?.ingredient === lookup(parsed.medicineWord)?.ingredient || m.name.toLowerCase().includes(parsed.medicineWord))
      : null;
    if (!target) return { error: 'I could not find that medicine in your list. Please say its name.' };
    const slots = parseFrequency(target.frequency);
    // choose the slot closest to the new time
    const slotTimes = { morning: elder.routine.breakfast, noon: elder.routine.lunch, evening: '17:00', night: elder.routine.dinner, bedtime: elder.routine.sleep };
    const slot = slots.sort((a, b) => Math.abs(toMin(slotTimes[a]) - toMin(parsed.toTime)) - Math.abs(toMin(slotTimes[b]) - toMin(parsed.toTime)))[0];
    if (!slot) return { error: `${target.name} is taken only when needed, so it has no fixed time.` };
    const from = target.times?.get?.(slot) || slotTimes[slot];
    return { change: { medicationId: String(target._id), name: `${target.name} ${target.strength}`.trim(), slot, from, to: parsed.toTime, critical: target.critical } };
  },
  async explain_plan({ elder, intent, facts }) {
    return writeWords(elder, intent, facts);
  },
  // For a free question: everything the answer may use, all from the person's own records.
  async gather_facts({ elder }) {
    const [today, meds] = await Promise.all([todayFor(elder), Medication.find({ elderId: elder._id, active: true })]);
    const day = localDate(new Date(), elder.timezone);
    return {
      today,
      meds: meds.map((m) => ({ name: m.name, strength: m.strength, frequency: m.frequency, foodRule: m.foodRule, critical: m.critical, condition: m.condition, notes: m.notes, ...refillStatus(m, day) })),
      cautions: checkCautions(meds.map(medForEngine), elder.allergies).map((f) => f.message),
      tips: precautions(meds.map(medForEngine)).map((t) => `${t.medicine}: ${t.tip}`),
    };
  },
  async answer_question({ elder, facts, text, channel }) {
    return answerQuestion(elder, text, facts, channel);
  },
};

const PLANS = {
  question: ['gather_facts', 'answer_question'],
  schedule: ['build_schedule_and_cautions', 'explain_plan'],
  refill: ['check_refills', 'explain_plan'],
  summary: ['summarize_day', 'explain_plan'],
  change_time: ['propose_time_change', 'explain_plan'],
};

function validatePlan(plan) {
  if (!Array.isArray(plan) || plan.length > MAX_TOOL_CALLS) throw new HttpError(400, 'Plan has too many steps');
  for (const t of plan) if (!TOOLS[t]) throw new HttpError(400, `Unknown tool: ${t}`);
  return plan;
}

// ---------- wording: Gemini if available, templates otherwise ----------
function templateWords(intent, f) {
  if (intent === 'schedule') {
    if (!f.medCount) return 'You have no medicines saved yet. Add your medicines first, then ask me again.';
    const lines = f.moments.map((m) => `${m.timeLabel} – ${m.label}: ${m.doses.map((d) => `${d.name} ${d.strength}`.trim()).join(', ')}.`);
    const head = f.stats.doses > f.stats.moments
      ? `Here is a simple plan: ${f.stats.moments} reminders a day instead of ${f.stats.doses}.`
      : `Here is a simple plan with ${f.stats.moments} reminders a day.`;
    const flag = f.flags.length ? ` ${f.flags.length} thing${f.flags.length > 1 ? 's' : ''} to check with your doctor or pharmacist.` : '';
    return `${head} ${lines.join(' ')}${flag} Nothing is set until you approve.`;
  }
  if (intent === 'refill') {
    const low = f.refills.filter((r) => r.status !== 'OK' && r.status !== 'As needed');
    if (!low.length) return 'All your medicines have enough stock for now. I can remind you when it is time to reorder.';
    return `${low.map((r) => `${r.name}: about ${r.daysLeft} day(s) left, reorder by ${r.reorderBy}`).join('. ')}. Approve and I will remind you and your caregiver.`;
  }
  if (intent === 'summary') {
    const ms = f.today.moments;
    if (!ms.length) return 'You have no reminders today.';
    return `Today you have ${ms.length} medicine times. ` + ms.map((m) => `${m.timeLabel} ${m.label}: ${m.doses.map((d) => d.name).join(', ')} (${m.status}).`).join(' ');
  }
  if (intent === 'change_time') {
    if (f.error) return f.error;
    const c = f.change;
    return `I can move ${c.name} (${c.slot} dose) from ${pretty(c.from)} to ${pretty(c.to)}. The dose stays the same. ${c.critical ? 'This is an important medicine, so please check the new time with your doctor. ' : ''}Approve to update your reminders.`;
  }
  return '';
}

const UNSAFE_WORDS = /\b(increase|decrease|double|halve|stop taking|skip|safe to|is safe|unsafe|no risk|diagnos)/i;

async function writeWords(elder, intent, facts) {
  const fallback = templateWords(intent, facts);
  if (!hasAI() || intent === 'change_time') return { text: fallback, by: 'rules' };
  const sys = [
    'You write short, warm, very simple English for an elderly person about their medicine schedule.',
    'Use only the facts given. Never suggest changing, adding, skipping or stopping a dose.',
    'Never say a medicine or combination is safe or unsafe. For any flag, say "please ask your doctor or pharmacist".',
    'Use plain words, short sentences, under 110 words. No markdown, no lists with symbols.',
    'End with: "Nothing is set until you approve." when the facts contain a plan to approve.',
  ].join(' ');
  const slim = intent === 'schedule'
    ? { moments: facts.moments.map((m) => ({ time: m.timeLabel, label: m.label, medicines: m.doses.map((d) => `${d.name} ${d.strength}`.trim()) })), before: facts.stats.doses, after: facts.stats.moments, flags: facts.flags.map((x) => x.message), tips: facts.tips.slice(0, 4).map((t) => `${t.medicine}: ${t.tip}`) }
    : intent === 'refill' ? { refills: facts.refills.map((r) => ({ name: r.name, daysLeft: r.daysLeft, reorderBy: r.reorderBy, status: r.status })) }
      : { today: facts.today.moments.map((m) => ({ time: m.timeLabel, label: m.label, medicines: m.doses.map((d) => d.name), status: m.status })) };
  const out = await aiText({
    label: 'AI wording', system: sys, maxTokens: 400,
    prompt: `Name: ${elder.name.split(' ')[0]}. Task: ${intent}. Facts: ${JSON.stringify(slim)}`,
    accept: (t) => !UNSAFE_WORDS.test(t), // never let wording suggest a dose change or call anything safe
  });
  return out || { text: fallback, by: 'rules' };
}

// ---------- free questions: answer what was asked, from the person's own facts ----------
const FOOD_WORDS = { before: 'before food', with: 'with food', after: 'after food', empty: 'on an empty stomach', bedtime: 'at bedtime', any: 'at any time' };
const HELP = 'I can help with your medicines: what to take and when, why a dose is at its time, which medicines are running low, or moving a dose to another time.';

/** Rule-based answer (no AI key, or AI unavailable): about the medicines named, the next dose, or what the helper can do. */
function ruleAnswer(text, f, channel) {
  const t = text.toLowerCase();
  const doses = f.today.moments.flatMap((m) => m.doses.map((d) => ({ ...d, timeLabel: m.timeLabel })));
  const named = f.meds.filter((m) => t.includes(m.name.toLowerCase()) || (lookup(m.name)?.ingredient && t.includes(lookup(m.name).ingredient.toLowerCase())));
  if (named.length) {
    return {
      text: named.map((m) => {
        const todays = doses.filter((d) => d.name === m.name).map((d) => `${d.timeLabel} ${d.status === 'taken' ? 'taken' : d.status === 'missed' ? 'missed' : 'still to take'}`);
        return `${m.name} ${m.strength}`.trim() + ` is taken ${m.frequency}, ${FOOD_WORDS[m.foodRule] || 'as told'}.` + (todays.length ? ` Today: ${todays.join(', ')}.` : '') + (m.daysLeft != null ? ` About ${m.daysLeft} days of tablets left.` : '');
      }).join(' ') + ' For any other question about this medicine, please ask your doctor or pharmacist.',
    };
  }
  if (/\b(next|when|kab|due|now|abhi)\b/.test(t)) {
    const next = f.today.moments.find((m) => m.doses.some((d) => d.status !== 'taken'));
    return { text: next ? `Your next medicines are at ${next.timeLabel} (${next.label.toLowerCase()}): ${next.doses.filter((d) => d.status !== 'taken').map((d) => d.name).join(', ')}.` : 'You have taken all your medicines for today. Well done!' };
  }
  const heard = channel === 'voice' && isVoiceCheck(text) ? 'Yes, I can hear you clearly. ' : '';
  return { text: heard + HELP, help: true };
}

async function answerQuestion(elder, text, f, channel) {
  const fallback = ruleAnswer(text, f, channel);
  if (!hasAI()) return { ...fallback, by: 'rules' };
  const sys = [
    'You are CareCadence, a gentle medicine companion for an elderly person in India.',
    'Answer exactly the question asked, directly and specifically, in very simple warm English (use simple Hinglish if they wrote in Hindi or Hinglish).',
    'Use only the facts given about their medicines and today. Do not repeat the whole schedule unless they ask for it.',
    'If they ask something general about a medicine that is not in the facts (what it is for, side effects), give only common, well-known information in one short sentence and add "please ask your doctor or pharmacist".',
    'Never suggest changing, adding, skipping, stopping or doubling a dose. Never say anything is safe or unsafe.',
    'If the question is not about medicines or their health routine (chit-chat, "can you hear me", weather), reply briefly and kindly, then say you can help with their medicines.',
    'Plain text only, no markdown, under 70 words.',
  ].join(' ');
  const next = f.today.moments.find((m) => m.doses.some((d) => d.status !== 'taken'));
  const facts = {
    now: f.today.now,
    // Worked out in code so the model never guesses it.
    nextDoseToday: next ? `${next.timeLabel} (${next.label}): ${next.doses.filter((d) => d.status !== 'taken').map((d) => d.name).join(', ')}` : 'none – every medicine for today is already taken',
    takenToday: `${f.today.progress.taken} of ${f.today.progress.total}`,
    today: f.today.moments.map((m) => ({ time: m.timeLabel, label: m.label, medicines: m.doses.map((d) => ({ name: `${d.name} ${d.strength || ''}`.trim(), status: d.status })) })),
    medicines: f.meds.map((m) => ({ name: `${m.name} ${m.strength}`.trim(), howOften: m.frequency, food: FOOD_WORDS[m.foodRule], important: m.critical || undefined, for: m.condition || undefined, notes: m.notes || undefined, tabletsLeftDays: m.daysLeft ?? undefined })),
    checkWithDoctor: f.cautions,
    tips: f.tips.slice(0, 8),
  };
  const out = await aiText({
    label: 'AI answer', system: sys, maxTokens: 300,
    prompt: `Name: ${elder.name.split(' ')[0]}. Spoken: ${channel === 'voice' ? 'yes' : 'no'}.
Facts: ${JSON.stringify(facts)}
Question: ${text}`,
    accept: (t) => !UNSAFE_WORDS.test(t),
  });
  return out || { ...fallback, by: 'rules' };
}

// ---------- speech to text (for browsers without built-in speech recognition, e.g. Brave) ----------
export async function transcribe(audioBase64, mimeType) {
  if (!hasAI()) throw new HttpError(503, 'Voice needs the AI key on the server. Please type instead.');
  const out = await aiTranscribe({
    audioBase64, mimeType,
    prompt: 'Transcribe this short voice note from an elderly person about their medicines. They may speak English, Hindi or Hinglish; write it in Latin letters. Reply with only the spoken words, no quotes or notes. If there is no clear speech, reply with nothing.',
  });
  if (!out) throw new HttpError(503, 'The voice service is busy. Please try again or type.');
  return out.text.replace(/^["']|["']$/g, '');
}

// ---------- run ----------
export async function runAgent({ elder, actor, text, channel = 'text' }) {
  const steps = [];
  const step = (name, detail) => steps.push({ name, detail, at: new Date() });
  step('request', { text, channel });

  const screen = safetyScreen(text);
  step('safety_screen', screen.allowed ? { result: 'allowed' } : { result: 'refused', reason: screen.reason });
  if (!screen.allowed) {
    const run = await AgentRun.create({ elderId: elder._id, createdBy: actor._id, request: text, channel, intent: 'refused', status: 'refused', steps, summary: screen.reply || REFUSAL, wordingBy: 'rules' });
    await audit(elder._id, actor, 'agent.refused', { run: String(run._id), reason: screen.reason });
    return run;
  }

  const intent = detectIntent(text);
  step('intent', { intent });

  if (intent === 'add_medicine') {
    const form = parseMedicineText(text);
    const run = await AgentRun.create({ elderId: elder._id, createdBy: actor._id, request: text, channel, intent, status: 'answered', steps, proposal: { kind: 'add_medicine', form }, summary: `I filled the form for ${form.name || 'the medicine'}. Please check it and save. Saving needs the caregiver lock.`, wordingBy: 'rules' });
    await audit(elder._id, actor, 'agent.answered', { run: String(run._id), intent });
    return run;
  }
  if (intent === 'took') {
    const run = await AgentRun.create({ elderId: elder._id, createdBy: actor._id, request: text, channel, intent, status: 'answered', steps, summary: 'Use the Taken button or say it on the Today screen to mark doses taken.', wordingBy: 'rules' });
    return run;
  }

  const plan = validatePlan(PLANS[intent] || PLANS.schedule);
  step('plan', { tools: plan, by: 'rules' });

  const toolCalls = [];
  const t1 = Date.now();
  const facts = await TOOLS[plan[0]]({ elder, text });
  toolCalls.push({ tool: plan[0], ms: Date.now() - t1 });
  step('tool', { tool: plan[0] });

  const t2 = Date.now();
  const words = await TOOLS[plan[1]]({ elder, intent, facts, text, channel });
  toolCalls.push({ tool: plan[1], ms: Date.now() - t2 });
  step('tool', { tool: plan[1], by: words.by });

  let proposal; let actions = []; let status = 'pending';
  if (intent === 'schedule') {
    proposal = { kind: 'schedule', moments: facts.moments, stats: facts.stats, flags: facts.flags, tips: facts.tips, refills: facts.refills, rulebook: { version: RULEBOOK_VERSION, note: RULEBOOK_NOTE } };
    actions = facts.medCount ? [{ type: 'set_reminders' }, { type: 'notify_caregivers' }] : [];
    if (!facts.medCount) status = 'answered';
  } else if (intent === 'refill') {
    const low = facts.refills.filter((r) => r.status !== 'OK' && r.status !== 'As needed');
    proposal = { kind: 'refill', refills: facts.refills };
    actions = low.length ? [{ type: 'refill_reminder', data: { medicines: low.map((r) => r.name) } }] : [];
    if (!low.length) status = 'answered';
  } else if (intent === 'summary') {
    proposal = { kind: 'summary', today: facts.today };
    status = 'answered';
  } else if (intent === 'question') {
    proposal = { kind: words.help ? 'help' : 'answer' };
    status = 'answered';
  } else if (intent === 'change_time') {
    if (facts.error) { proposal = { kind: 'error' }; status = 'answered'; } else {
      proposal = { kind: 'change_time', change: facts.change };
      actions = [{ type: 'change_time', data: facts.change }, { type: 'set_reminders' }, { type: 'notify_caregivers' }];
    }
  }
  step('proposal', { actions: actions.map((a) => a.type), status });

  const run = await AgentRun.create({
    elderId: elder._id, createdBy: actor._id, request: text, channel, intent, status, steps, toolCalls,
    proposal, actions, summary: words.text, wordingBy: words.by,
  });
  await audit(elder._id, actor, status === 'pending' ? 'agent.proposed' : 'agent.answered', { run: String(run._id), intent, tools: plan });
  return run;
}

export async function decideRun({ run, elder, actor, approve }) {
  if (run.status !== 'pending') throw new HttpError(409, `This plan is already ${run.status}`);
  if (!approve) {
    run.status = 'rejected'; run.decidedBy = actor._id; run.decidedAt = new Date();
    run.steps.push({ name: 'rejected', at: new Date() });
    await run.save();
    await audit(elder._id, actor, 'agent.rejected', { run: String(run._id) });
    return run;
  }
  const done = [];
  for (const a of run.actions) {
    if (a.type === 'change_time') {
      const med = await Medication.findById(a.data.medicationId);
      if (med && String(med.elderId) === String(elder._id)) {
        med.times.set(a.data.slot, a.data.to);
        await med.save();
        done.push('change_time');
      }
    } else if (a.type === 'set_reminders') {
      const r = await regenerateDoses(elder);
      done.push(`set_reminders:${r.created}`);
    } else if (a.type === 'notify_caregivers') {
      await notify(await caregiversOf(elder._id), {
        elderId: elder._id, type: 'plan_approved', title: `New medicine plan for ${elder.name.split(' ')[0]}`,
        body: run.proposal?.stats ? `${run.proposal.stats.moments} reminders a day (was ${run.proposal.stats.doses}). Approved by ${actor.name}.` : `Plan approved by ${actor.name}.`,
      });
      done.push('notify_caregivers');
    } else if (a.type === 'refill_reminder') {
      await notify([elder._id, ...(await caregiversOf(elder._id))], {
        elderId: elder._id, type: 'refill', title: 'Refill reminder', body: `Please reorder: ${a.data.medicines.join(', ')}.`,
      });
      done.push('refill_reminder');
    }
  }
  run.status = 'approved'; run.decidedBy = actor._id; run.decidedAt = new Date();
  run.steps.push({ name: 'executed', detail: { done }, at: new Date() });
  await run.save();
  await audit(elder._id, actor, 'agent.approved', { run: String(run._id), done });
  return run;
}

