import { Router } from 'express';
import { z } from 'zod';
import rateLimit from 'express-rate-limit';
import { User, CareLink, Medication, DoseEvent, AgentRun, Audit, Notification, ProcessedAction } from '../models/index.js';
import { wrap, validate, HttpError, auth, resolveElder, consumeLockProof, audit, randomToken, verifyAudit, notify, caregiversOf } from '../lib/core.js';
import { regenerateDoses, todayFor, markTaken, scheduleFor, groupMoments } from '../lib/doses.js';
import { runAgent, decideRun, transcribe } from '../lib/agent.js';
import { refillStatus, adherence } from '../engine/metrics.js';
import { checkCautions } from '../engine/cautions.js';
import { parseMedicineText, detectIntent, parseTookTarget } from '../engine/language.js';
import { safetyScreen } from '../engine/safety.js';
import { lookup, MEDICINES, RULEBOOK_VERSION, RULEBOOK_NOTE } from '../data/rulebook.js';
import { localDate, addDays, toMin } from '../lib/time.js';
import { guardPrescription, OverrideZ, allergiesOf, allergyMatchesFor } from './history.js';
import { aiVision, parseJsonReply, hasAI } from '../lib/ai.js';
import { parseFrequency } from '../engine/schedule.js';
import { medForEngine } from '../lib/doses.js';

const r = Router();
r.use(auth);
const aiLimiter = rateLimit({ windowMs: 60_000, limit: 20, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many requests to the assistant. Please wait a minute.' } });

// ---------------- care circle ----------------
r.get('/care/code', wrap(async (req, res) => {
  if (req.user.role !== 'elder') throw new HttpError(403, 'Only the elder\'s account shows a link code');
  const code = randomToken(4).replace(/[^A-Za-z0-9]/g, '').slice(0, 6).toUpperCase().padEnd(6, '7');
  req.user.linkCode = code;
  req.user.linkCodeExpires = new Date(Date.now() + 15 * 60000);
  await req.user.save();
  res.json({ code, expiresAt: req.user.linkCodeExpires, qr: JSON.stringify({ t: 'carecadence-link', code }) });
}));

r.post('/care/link', wrap(async (req, res) => {
  const b = validate(z.object({ code: z.string().min(4).max(12), role: z.enum(['caregiver', 'viewer']).default('caregiver') }), req.body);
  if (req.user.role === 'elder') throw new HttpError(403, 'Log in with a caregiver or doctor account to join');
  if (req.user.role === 'doctor') b.role = 'doctor'; // doctors get their own kind of link: medical history, not dose alarms
  const elder = await User.findOne({ linkCode: b.code.trim().toUpperCase(), linkCodeExpires: { $gt: new Date() } });
  if (!elder) throw new HttpError(404, 'Code not found or expired. Ask for a new QR code.');
  const count = await CareLink.countDocuments({ elderId: elder._id });
  await CareLink.updateOne({ elderId: elder._id, caregiverId: req.user._id },
    { $setOnInsert: { role: b.role, canEdit: b.role !== 'viewer', alertOrder: count + 1 } }, { upsert: true });
  elder.linkCode = undefined; elder.linkCodeExpires = undefined;
  await elder.save();
  await audit(elder._id, req.user, 'care.linked', { caregiver: req.user.name, role: b.role });
  await notify([elder._id], { elderId: elder._id, type: 'info', title: b.role === 'doctor' ? 'Doctor added' : 'Caregiver added', body: b.role === 'doctor' ? `Dr. ${req.user.name.replace(/^dr.?s*/i, '')} can now see your medical history.` : `${req.user.name} joined your care circle.` });
  res.json({ ok: true, elderId: String(elder._id), elderName: elder.name });
}));

/** Remove someone from the circle. The patient can remove anyone; a caregiver or doctor can leave. */
r.delete('/care/links/:userId', wrap(async (req, res) => {
  const me = req.user;
  const filter = me.role === 'elder' ? { elderId: me._id, caregiverId: req.params.userId } : { elderId: req.params.userId, caregiverId: me._id };
  const link = await CareLink.findOneAndDelete(filter).populate('elderId caregiverId', 'name');
  if (!link) throw new HttpError(404, 'This person is not in the care circle');
  await audit(link.elderId._id, me, 'care.removed', { person: link.caregiverId.name, role: link.role, by: me.role === 'elder' ? 'patient' : 'self' });
  const other = me.role === 'elder' ? link.caregiverId._id : link.elderId._id;
  await notify([other], { elderId: link.elderId._id, type: 'info', title: 'Access removed', body: me.role === 'elder' ? `${me.name} removed your access to their records.` : `${me.name} left your care circle.` });
  res.json({ ok: true });
}));

/** Caregiver home: every linked elder with today's progress and risk level. */
r.get('/care/elders', wrap(async (req, res) => {
  const links = await CareLink.find({ caregiverId: req.user._id }).sort({ alertOrder: 1 });
  const out = [];
  for (const l of links) {
    const elder = await User.findById(l.elderId);
    if (!elder) continue;
    const today = await todayFor(elder);
    const ins = await insightsFor(elder, 7);
    const unread = await Notification.countDocuments({ userId: req.user._id, elderId: elder._id, read: false });
    const next = today.moments.find((m) => m.status === 'upcoming' || m.status === 'late');
    const allergies = (await allergiesOf(elder)).filter((a) => a.status === 'active').map((a) => ({ medicine: a.medicine, severity: a.severity, reaction: a.reaction }));
    out.push({ elderId: String(elder._id), name: elder.name, age: elder.age, role: l.role, canEdit: l.canEdit, allergies, progress: today.progress, next: next ? { label: next.label, timeLabel: next.timeLabel, status: next.status } : null, risk: { ars: ins.adherence.ars, level: ins.adherence.level, reasons: ins.adherence.reasons }, lowStock: ins.refills.filter((x) => x.status !== 'OK' && x.status !== 'As needed').length, unread });
  }
  res.json({ elders: out });
}));

// ---------------- medicines ----------------
const MedZ = z.object({
  name: z.string().min(2).max(80), strength: z.string().max(30).optional().default(''),
  frequency: z.string().max(12).default('OD'), foodRule: z.enum(['before', 'with', 'after', 'empty', 'bedtime', 'any']).default('any'),
  critical: z.boolean().optional(), onHand: z.coerce.number().int().min(0).max(10000).default(30),
  leadDays: z.coerce.number().int().min(0).max(30).default(2), safetyDays: z.coerce.number().int().min(0).max(30).default(3),
  condition: z.string().max(80).optional().default(''), notes: z.string().max(300).optional().default(''),
  elderId: z.string().optional(), allergyOverride: OverrideZ.optional(),
});

async function medsView(elder) {
  const meds = await Medication.find({ elderId: elder._id, active: true }).sort({ createdAt: 1 });
  const today = localDate(new Date(), elder.timezone);
  return meds.map((m) => {
    const info = lookup(m.name);
    return { id: String(m._id), name: m.name, strength: m.strength, frequency: m.frequency, foodRule: m.foodRule, critical: m.critical, onHand: m.onHand, leadDays: m.leadDays, safetyDays: m.safetyDays, condition: m.condition || info?.group || '', notes: m.notes, times: Object.fromEntries(m.times || []), group: info?.group || 'Other', ingredient: info?.ingredient || null, refill: refillStatus(m, today) };
  });
}

r.get('/medications', wrap(async (req, res) => {
  const elder = await resolveElder(req);
  res.json({ medications: await medsView(elder) });
}));

r.get('/medications/catalog', wrap(async (_req, res) => {
  res.json({ medicines: MEDICINES.map((m) => ({ name: m.names[0][0].toUpperCase() + m.names[0].slice(1), brands: m.names.slice(1), group: m.group, critical: Boolean(m.critical) })) });
}));

r.post('/medications', wrap(async (req, res) => {
  const elder = await resolveElder(req, { edit: true });
  const b = validate(MedZ, req.body);
  // Allergy check first (no side effects), so a warning never costs a second lock prompt.
  await guardPrescription({ req, elder, names: [b.name], override: b.allergyOverride, dryRun: true });
  await consumeLockProof(req);
  // Lock passed: now record any override in the audit log and alert the family.
  await guardPrescription({ req, elder, names: [b.name], override: b.allergyOverride, context: 'medicine added' });
  delete b.allergyOverride;
  const info = lookup(b.name);
  const med = await Medication.create({ ...b, elderId: elder._id, critical: b.critical ?? Boolean(info?.critical) });
  await regenerateDoses(elder);
  const flags = checkCautions((await Medication.find({ elderId: elder._id, active: true })).map(medForEngine), elder.allergies)
    .filter((f) => f.medicines.some((x) => x.startsWith(med.name)));
  await audit(elder._id, req.user, 'medication.added', { medicine: `${med.name} ${med.strength}`.trim(), frequency: med.frequency, foodRule: med.foodRule });
  await notify((await caregiversOf(elder._id)).filter((id) => String(id) !== String(req.user._id)), { elderId: elder._id, type: 'info', title: 'Medicine added', body: `${req.user.name} added ${med.name} ${med.strength}.` });
  res.status(201).json({ id: String(med._id), flags });
}));

// ---------- add medicines from a photo of a prescription or strip ----------
// Step 1 (scan) only READS the photo and returns suggestions. Nothing is saved until a person checks
// every line and confirms in step 2 (bulk), which needs the caregiver lock and runs the allergy check.
const SCAN_PROMPT = [
  'This is a photo of a doctor\'s prescription or a medicine strip/box for an elderly patient in India.',
  'List every medicine you can read. Reply with JSON only, in this shape:',
  '{"medicines":[{"name":"","strength":"","frequency":"","food":"","days":null,"quantity":null,"note":""}],"readable":true}',
  'name: the medicine or brand name without Tab./Cap./Syp. prefixes. strength: like "500 mg" or "10 units".',
  'frequency: write it exactly as the doctor did when it is a pattern like 1-0-1, 0-0-1 or 1-1-1; otherwise one of OD, BD, TDS, QID, HS, SOS.',
  'food: one of "before food", "after food", "with food", "empty stomach", "at bedtime", or "" if not written.',
  'days: number of days if written. quantity: number of tablets if written.',
  'Do not guess a dose or frequency that is not written: leave it "". If the photo is not readable, set readable to false.',
].join(' ');
const PREFIX = /^\s*(tab|tabs|tablet|cap|caps|capsule|syp|syrup|inj|injection|oint)\b\.?\s*/i;

function suggestionFrom(m) {
  const name = String(m.name || '').replace(PREFIX, '').trim().slice(0, 80);
  if (name.length < 2) return null;
  const line = [name, m.strength, m.frequency, m.food].filter(Boolean).join(' ');
  const p = parseMedicineText(line);
  const freq = /^[0-9½]-[0-9½]-[0-9½]$/.test(String(m.frequency || '').trim()) ? String(m.frequency).trim() : p.frequency;
  const perDay = parseFrequency(freq).length || (freq === 'SOS' ? 0 : 1);
  const qty = Number(m.quantity) || (Number(m.days) && perDay ? Number(m.days) * perDay : null);
  return {
    name: name.replace(/\b\w/g, (c) => c.toUpperCase()), strength: String(m.strength || p.strength || '').slice(0, 30), frequency: freq || 'OD',
    foodRule: p.foodRule || 'any', onHand: qty && qty < 10000 ? qty : 30, critical: Boolean(lookup(name)?.critical), known: Boolean(lookup(name)),
    frequencyRead: Boolean(m.frequency), note: String(m.note || '').slice(0, 120),
  };
}

r.post('/medications/scan', aiLimiter, wrap(async (req, res) => {
  const elder = await resolveElder(req, { edit: true });
  const b = validate(z.object({ image: z.string().min(100).max(8_000_000), mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']), elderId: z.string().optional() }), req.body);
  const buf = Buffer.from(b.image, 'base64');
  if (buf.length > 5 * 1024 * 1024) throw new HttpError(413, 'The photo is too large. Please try again.');
  const head = buf.subarray(0, 12);
  const isImage = (head[0] === 0xff && head[1] === 0xd8) || head.subarray(1, 4).toString('latin1') === 'PNG' || head.subarray(8, 12).toString('latin1') === 'WEBP';
  if (!isImage) throw new HttpError(415, 'Please send a photo (JPG, PNG or WebP).');
  if (!hasAI()) throw new HttpError(503, 'Reading photos needs the AI key on the server. Please add medicines by typing.');
  const out = await aiVision({ label: 'prescription scan', prompt: SCAN_PROMPT, imageBase64: b.image, mimeType: b.mimeType });
  if (!out) throw new HttpError(503, 'The photo reader is busy. Please try again in a minute.');
  const parsed = parseJsonReply(out.text);
  const list = Array.isArray(parsed) ? parsed : parsed?.medicines;
  const suggestions = (Array.isArray(list) ? list : []).map(suggestionFrom).filter(Boolean).slice(0, 15);
  for (const s of suggestions) s.allergies = await allergyMatchesFor(elder, s.name);
  const existing = (await Medication.find({ elderId: elder._id, active: true })).map((m) => m.name.toLowerCase());
  for (const s of suggestions) s.alreadyTaking = existing.includes(s.name.toLowerCase());
  await audit(elder._id, req.user, 'medication.photo_read', { found: suggestions.length, by: out.by });
  res.json({ suggestions, readable: parsed?.readable !== false && suggestions.length > 0, by: out.by });
}));

/** Add several medicines at once (from a photo), with ONE lock check. Same rules as adding one. */
r.post('/medications/bulk', wrap(async (req, res) => {
  const elder = await resolveElder(req, { edit: true });
  const b = validate(z.object({ items: z.array(MedZ.omit({ allergyOverride: true, elderId: true })).min(1).max(15), allergyOverride: OverrideZ.optional(), source: z.enum(['photo', 'manual']).default('photo'), elderId: z.string().optional() }), req.body);
  const names = b.items.map((i) => i.name);
  await guardPrescription({ req, elder, names, override: b.allergyOverride, dryRun: true });
  await consumeLockProof(req);
  await guardPrescription({ req, elder, names, override: b.allergyOverride, context: `medicines added from a ${b.source}` });
  const added = [];
  for (const it of b.items) {
    const info = lookup(it.name);
    const med = await Medication.create({ ...it, elderId: elder._id, critical: it.critical ?? Boolean(info?.critical) });
    added.push(med);
    await audit(elder._id, req.user, 'medication.added', { medicine: `${med.name} ${med.strength}`.trim(), frequency: med.frequency, foodRule: med.foodRule, source: b.source });
  }
  await regenerateDoses(elder);
  const all = (await Medication.find({ elderId: elder._id, active: true })).map(medForEngine);
  const flags = checkCautions(all, elder.allergies).filter((f) => f.medicines.some((x) => added.some((m) => x.startsWith(m.name))));
  await notify((await caregiversOf(elder._id)).filter((id) => String(id) !== String(req.user._id)), { elderId: elder._id, type: 'info', title: 'Medicines added', body: `${req.user.name} added ${added.map((m) => m.name).join(', ')} from a ${b.source}.` });
  res.status(201).json({ added: added.map((m) => ({ id: String(m._id), name: m.name })), flags });
}));

r.put('/medications/:id', wrap(async (req, res) => {
  const elder = await resolveElder(req, { edit: true });
  const med = await Medication.findOne({ _id: req.params.id, elderId: elder._id });
  if (!med) throw new HttpError(404, 'Medicine not found');
  const b = validate(MedZ.partial(), req.body);
  const renamed = b.name && b.name.toLowerCase() !== med.name.toLowerCase();
  if (renamed) await guardPrescription({ req, elder, names: [b.name], override: b.allergyOverride, dryRun: true });
  await consumeLockProof(req);
  if (renamed) await guardPrescription({ req, elder, names: [b.name], override: b.allergyOverride, context: 'medicine renamed' });
  delete b.allergyOverride;
  const before = { frequency: med.frequency, foodRule: med.foodRule, onHand: med.onHand };
  delete b.elderId;
  if (b.frequency && b.frequency !== med.frequency) med.times = new Map();
  Object.assign(med, b);
  await med.save();
  await regenerateDoses(elder);
  await audit(elder._id, req.user, 'medication.updated', { medicine: med.name, before, after: { frequency: med.frequency, foodRule: med.foodRule, onHand: med.onHand } });
  res.json({ ok: true });
}));

r.delete('/medications/:id', wrap(async (req, res) => {
  const elder = await resolveElder(req, { edit: true });
  await consumeLockProof(req);
  const med = await Medication.findOne({ _id: req.params.id, elderId: elder._id });
  if (!med) throw new HttpError(404, 'Medicine not found');
  med.active = false;
  await med.save();
  await regenerateDoses(elder);
  await audit(elder._id, req.user, 'medication.stopped', { medicine: `${med.name} ${med.strength}`.trim() });
  res.json({ ok: true });
}));

/** Refill: add tablets bought. Not a schedule change, so no lock needed. */
r.post('/medications/:id/refill', wrap(async (req, res) => {
  const elder = await resolveElder(req);
  const { count } = validate(z.object({ count: z.coerce.number().int().min(1).max(1000) }), req.body);
  const med = await Medication.findOne({ _id: req.params.id, elderId: elder._id });
  if (!med) throw new HttpError(404, 'Medicine not found');
  med.onHand += count;
  med.lastRefillAlert = undefined;
  await med.save();
  await audit(elder._id, req.user, 'medication.refilled', { medicine: med.name, added: count, onHand: med.onHand });
  res.json({ onHand: med.onHand });
}));

// ---------------- schedule + doses ----------------
r.get('/schedule', wrap(async (req, res) => {
  const elder = await resolveElder(req);
  const { meds, moments, stats } = await scheduleFor(elder);
  res.json({ routine: elder.routine, moments, stats, flags: checkCautions(meds.map(medForEngine), elder.allergies), rulebook: { version: RULEBOOK_VERSION, note: RULEBOOK_NOTE } });
}));

r.get('/doses/today', wrap(async (req, res) => {
  const elder = await resolveElder(req);
  res.json({ elder: { id: String(elder._id), name: elder.name }, ...(await todayFor(elder)) });
}));

/** For the phone: everything due in the next N hours, so reminders can be scheduled locally (offline). */
r.get('/doses/upcoming', wrap(async (req, res) => {
  const elder = await resolveElder(req);
  const hours = Math.min(96, Number(req.query.hours) || 48);
  const now = new Date();
  const events = await DoseEvent.find({ elderId: elder._id, dueAt: { $gte: new Date(now - 12 * 3600e3), $lte: new Date(+now + hours * 3600e3) } }).sort({ dueAt: 1 });
  res.json({ timezone: elder.timezone, generatedAt: now, moments: groupMoments(events) });
}));

r.post('/doses/:id/taken', wrap(async (req, res) => {
  const elder = await resolveElder(req);
  const dose = await DoseEvent.findOne({ _id: req.params.id, elderId: elder._id });
  if (!dose) throw new HttpError(404, 'Dose not found');
  const at = req.body?.at ? new Date(req.body.at) : new Date();
  await markTaken(dose._id, req.user, at > new Date() ? new Date() : at, req.body?.source || 'app');
  res.json({ ok: true });
}));

r.post('/doses/:id/snooze', wrap(async (req, res) => {
  const elder = await resolveElder(req);
  const dose = await DoseEvent.findOne({ _id: req.params.id, elderId: elder._id });
  if (!dose) throw new HttpError(404, 'Dose not found');
  if (dose.status === 'due') { dose.status = 'snoozed'; dose.snoozedUntil = new Date(Date.now() + 10 * 60000); await dose.save(); }
  await audit(elder._id, req.user, 'dose.snoozed', { medicine: dose.medName });
  res.json({ ok: true });
}));

/** Mark a whole moment taken (one big button). */
r.post('/doses/moment-taken', wrap(async (req, res) => {
  const elder = await resolveElder(req);
  const b = validate(z.object({ date: z.string(), time: z.string(), at: z.string().optional() }), req.body);
  const events = await DoseEvent.find({ elderId: elder._id, localDate: b.date, localTime: b.time, status: { $ne: 'taken' } });
  for (const e of events) await markTaken(e._id, req.user, b.at ? new Date(b.at) : new Date(), 'moment');
  res.json({ ok: true, count: events.length });
}));

/** Offline outbox sync from the phone. Idempotent by clientId. */
r.post('/sync', wrap(async (req, res) => {
  const elder = await resolveElder(req);
  const b = validate(z.object({ actions: z.array(z.object({ clientId: z.string().min(6), type: z.enum(['taken', 'snooze', 'moment_taken']), doseId: z.string().optional(), date: z.string().optional(), time: z.string().optional(), at: z.string() })).max(200) }), req.body);
  const results = [];
  for (const a of b.actions) {
    const seen = await ProcessedAction.findOne({ clientId: a.clientId });
    if (seen) { results.push({ clientId: a.clientId, ok: true, duplicate: true }); continue; }
    const at = new Date(Math.min(Date.parse(a.at) || Date.now(), Date.now()));
    let ok = true;
    if (a.type === 'taken' && a.doseId) {
      const d = await DoseEvent.findOne({ _id: a.doseId, elderId: elder._id }).catch(() => null);
      if (d) await markTaken(d._id, req.user, at, 'offline-sync'); else ok = false;
    } else if (a.type === 'moment_taken') {
      const events = await DoseEvent.find({ elderId: elder._id, localDate: a.date, localTime: a.time, status: { $ne: 'taken' } });
      for (const e of events) await markTaken(e._id, req.user, at, 'offline-sync');
    } else if (a.type === 'snooze' && a.doseId) {
      await DoseEvent.updateOne({ _id: a.doseId, elderId: elder._id, status: 'due' }, { status: 'snoozed', snoozedUntil: new Date(+at + 10 * 60000) }).catch(() => null);
    }
    await ProcessedAction.create({ clientId: a.clientId, result: { ok } }).catch(() => null);
    results.push({ clientId: a.clientId, ok });
  }
  res.json({ results, today: await todayFor(elder) });
}));

// ---------------- insights ----------------
async function insightsFor(elder, days) {
  const tz = elder.timezone || 'Asia/Kolkata';
  const today = localDate(new Date(), tz);
  const from = addDays(today, -(days - 1));
  const events = await DoseEvent.find({ elderId: elder._id, localDate: { $gte: from, $lte: today }, dueAt: { $lte: new Date(Date.now() - 30 * 60000) }, status: { $ne: 'skipped' } }).sort({ dueAt: 1 }).lean();
  const series = [];
  for (let i = 0; i < days; i++) {
    const d = addDays(from, i);
    const ev = events.filter((e) => e.localDate === d);
    const a = adherence(ev);
    series.push({ date: d, due: ev.length, taken: a.taken, onTime: a.onTime, missed: ev.filter((e) => e.status === 'missed').length });
  }
  const meds = await Medication.find({ elderId: elder._id, active: true });
  const refills = meds.map((m) => ({ id: String(m._id), name: m.name, strength: m.strength, ...refillStatus(m, today) })).sort((a, b) => (a.daysLeft ?? 999) - (b.daysLeft ?? 999));
  // per-moment on-time rate (helps the caregiver see which time of day slips)
  const byMoment = {};
  for (const e of events) { const k = e.momentLabel || e.localTime; (byMoment[k] ||= []).push(e); }
  const moments = Object.entries(byMoment).map(([label, ev]) => ({ label, ...adherence(ev) })).map(({ label, otr, dar, due }) => ({ label, otr, dar, due }));
  return { days, from, to: today, adherence: adherence(events), series, refills, moments };
}

r.get('/insights', wrap(async (req, res) => {
  const elder = await resolveElder(req);
  res.json(await insightsFor(elder, Math.min(30, Number(req.query.days) || 7)));
}));

// ---------------- agent ----------------
r.post('/agent/run', aiLimiter, wrap(async (req, res) => {
  const elder = await resolveElder(req);
  const b = validate(z.object({ text: z.string().min(1).max(600), channel: z.enum(['text', 'voice']).default('text') }), req.body);
  const run = await runAgent({ elder, actor: req.user, text: b.text, channel: b.channel });
  res.json({ run });
}));

r.get('/agent/runs', wrap(async (req, res) => {
  const elder = await resolveElder(req);
  // Tabs on the Helper page: approved | pending | rejected | other (answers + safety refusals) | all
  const GROUPS = { approved: ['approved'], pending: ['pending'], rejected: ['rejected'], other: ['answered', 'refused'] };
  const { status = 'all' } = validate(z.object({ status: z.enum(['all', 'approved', 'pending', 'rejected', 'other']).optional() }), req.query);
  const filter = { elderId: elder._id, ...(status !== 'all' && { status: { $in: GROUPS[status] } }) };
  const [runs, byStatus] = await Promise.all([
    AgentRun.find(filter).sort({ createdAt: -1 }).limit(30).populate('createdBy decidedBy', 'name'),
    AgentRun.aggregate([{ $match: { elderId: elder._id } }, { $group: { _id: '$status', n: { $sum: 1 } } }]),
  ]);
  const n = Object.fromEntries(byStatus.map((s) => [s._id, s.n]));
  const counts = { approved: n.approved || 0, pending: n.pending || 0, rejected: n.rejected || 0, other: (n.answered || 0) + (n.refused || 0) };
  res.json({ runs, counts });
}));

r.get('/agent/runs/:id', wrap(async (req, res) => {
  const elder = await resolveElder(req);
  const run = await AgentRun.findOne({ _id: req.params.id, elderId: elder._id }).populate('createdBy decidedBy', 'name');
  if (!run) throw new HttpError(404, 'Not found');
  res.json({ run });
}));

r.post('/agent/runs/:id/approve', wrap(async (req, res) => {
  const elder = await resolveElder(req, { edit: true });
  await consumeLockProof(req);
  const run = await AgentRun.findOne({ _id: req.params.id, elderId: elder._id });
  if (!run) throw new HttpError(404, 'Not found');
  res.json({ run: await decideRun({ run, elder, actor: req.user, approve: true }) });
}));

r.post('/agent/runs/:id/reject', wrap(async (req, res) => {
  const elder = await resolveElder(req);
  const run = await AgentRun.findOne({ _id: req.params.id, elderId: elder._id });
  if (!run) throw new HttpError(404, 'Not found');
  res.json({ run: await decideRun({ run, elder, actor: req.user, approve: false }) });
}));

/** One endpoint for the mic button. */
r.post('/assist/voice', aiLimiter, wrap(async (req, res) => {
  const elder = await resolveElder(req);
  const { text } = validate(z.object({ text: z.string().min(1).max(600) }), req.body);
  const screen = safetyScreen(text);
  if (screen.allowed && detectIntent(text) === 'took') {
    const target = parseTookTarget(text);
    const today = await todayFor(elder);
    const nowMin = toMin(today.now);
    const fits = (m) => {
      const t = toMin(m.time);
      if (target === 'before_breakfast') return /before breakfast/i.test(m.label);
      if (target === 'morning') return t < 12 * 60;
      if (target === 'afternoon') return t >= 12 * 60 && t < 17 * 60;
      if (target === 'evening') return t >= 17 * 60 && !/bedtime/i.test(m.label);
      if (target === 'bedtime') return /bedtime/i.test(m.label) || t >= 21 * 60;
      return t <= nowMin + 60; // "all due"
    };
    const hits = today.moments.filter((m) => m.status !== 'taken' && fits(m));
    let n = 0;
    for (const m of hits) for (const d of m.doses) if (d.status !== 'taken') { await markTaken(d.id, req.user, new Date(), 'voice'); n++; }
    const reply = n ? `Done. I marked ${n} medicine${n > 1 ? 's' : ''} as taken${hits.length === 1 ? ` for ${hits[0].label.toLowerCase()}` : ''}. Well done!` : 'I did not find any pending medicines for that time.';
    return res.json({ kind: 'took', reply, count: n, today: await todayFor(elder) });
  }
  const run = await runAgent({ elder, actor: req.user, text, channel: 'voice' });
  res.json({ kind: 'agent', reply: run.summary, run });
}));

// Audio (base64 WAV, at most ~12 s) -> words. Used by the web app when the browser has no speech recognition.
r.post('/assist/transcribe', aiLimiter, wrap(async (req, res) => {
  const b = validate(z.object({ audio: z.string().min(100).max(1_500_000), mimeType: z.enum(['audio/wav']) }), req.body);
  res.json({ text: await transcribe(b.audio, b.mimeType) });
}));

r.post('/assist/parse-medicine', wrap(async (req, res) => {
  const { text } = validate(z.object({ text: z.string().min(2).max(300) }), req.body);
  res.json({ form: parseMedicineText(text) });
}));

// ---------------- notifications + audit ----------------
r.get('/notifications', wrap(async (req, res) => {
  const list = await Notification.find({ userId: req.user._id }).sort({ createdAt: -1 }).limit(50).populate('elderId', 'name');
  res.json({ notifications: list, unread: list.filter((n) => !n.read).length });
}));
r.post('/notifications/read', wrap(async (req, res) => {
  await Notification.updateMany({ userId: req.user._id, read: false }, { read: true });
  res.json({ ok: true });
}));

r.get('/audit', wrap(async (req, res) => {
  const elder = await resolveElder(req);
  const rows = await Audit.find({ elderId: elder._id }).sort({ seq: -1 }).limit(100).lean();
  res.json({ rows });
}));
r.get('/audit/verify', wrap(async (_req, res) => res.json(await verifyAudit())));

export default r;
