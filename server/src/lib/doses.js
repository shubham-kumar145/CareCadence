import { Medication, DoseEvent, User } from '../models/index.js';
import { buildSchedule } from '../engine/schedule.js';
import { refillStatus } from '../engine/metrics.js';
import { localDate, localToUtc, addDays, pretty, localTime } from './time.js';
import { audit, notify, caregiversOf } from './core.js';

export const medForEngine = (m) => ({
  _id: String(m._id), name: m.name, strength: m.strength, frequency: m.frequency, foodRule: m.foodRule,
  critical: m.critical, active: m.active, times: m.times instanceof Map ? Object.fromEntries(m.times) : (m.times || {}),
});

export async function scheduleFor(elder) {
  const meds = await Medication.find({ elderId: elder._id, active: true });
  return { meds, ...buildSchedule(meds.map(medForEngine), elder.routine?.toObject?.() || elder.routine) };
}

/**
 * Create dose events for today + next days from the current schedule.
 * Never duplicates (unique medicationId + dueAt). Removes future "due" doses that are no longer in the plan.
 */
export async function regenerateDoses(elder, days = 3) {
  const tz = elder.timezone || 'Asia/Kolkata';
  const { moments } = await scheduleFor(elder);
  const today = localDate(new Date(), tz);
  const now = new Date();
  const wanted = [];
  for (let i = 0; i < days; i++) {
    const day = addDays(today, i);
    for (const mo of moments) {
      const dueAt = localToUtc(day, mo.time, tz);
      for (const d of mo.doses) {
        wanted.push({
          elderId: elder._id, medicationId: d.medicationId, medName: d.name, strength: d.strength,
          foodRule: d.foodRule, critical: d.critical, momentKey: mo.key, momentLabel: mo.label,
          localDate: day, localTime: mo.time, dueAt,
        });
      }
    }
  }
  // only future doses get created now (past ones today stay as history)
  const future = wanted.filter((w) => w.dueAt > new Date(now.getTime() - 60 * 60000));
  const keep = new Set(future.map((w) => `${w.medicationId}|${w.dueAt.toISOString()}`));
  const existing = await DoseEvent.find({ elderId: elder._id, status: { $in: ['due', 'snoozed'] }, dueAt: { $gt: now } });
  const stale = existing.filter((e) => !keep.has(`${e.medicationId}|${e.dueAt.toISOString()}`)).map((e) => e._id);
  if (stale.length) await DoseEvent.deleteMany({ _id: { $in: stale } });
  for (const w of future) {
    await DoseEvent.updateOne({ medicationId: w.medicationId, dueAt: w.dueAt }, { $setOnInsert: w }, { upsert: true });
  }
  return { created: future.length, removed: stale.length };
}

/** Group dose events into moments for display. */
export function groupMoments(events) {
  const map = new Map();
  for (const e of events) {
    const k = `${e.localDate}|${e.localTime}`;
    if (!map.has(k)) map.set(k, { key: e.momentKey, label: e.momentLabel, date: e.localDate, time: e.localTime, timeLabel: pretty(e.localTime), dueAt: e.dueAt, doses: [] });
    map.get(k).doses.push({
      id: String(e._id), medicationId: String(e.medicationId), name: e.medName, strength: e.strength, foodRule: e.foodRule,
      critical: e.critical, status: e.status, takenAt: e.takenAt, dueAt: e.dueAt, ladderLevel: e.ladderLevel, lateCorrected: e.lateCorrected,
    });
  }
  return [...map.values()].sort((a, b) => new Date(a.dueAt) - new Date(b.dueAt)).map((m) => {
    const s = m.doses.map((d) => d.status);
    m.status = s.every((x) => x === 'taken') ? 'taken' : s.some((x) => x === 'missed') ? 'missed' : new Date(m.dueAt) < new Date() ? 'late' : 'upcoming';
    return m;
  });
}

export async function todayFor(elder) {
  const tz = elder.timezone || 'Asia/Kolkata';
  const today = localDate(new Date(), tz);
  const events = await DoseEvent.find({ elderId: elder._id, localDate: today }).sort({ dueAt: 1 });
  const moments = groupMoments(events);
  const total = events.length;
  const taken = events.filter((e) => e.status === 'taken').length;
  return { date: today, now: localTime(new Date(), tz), moments, progress: { total, taken, missed: events.filter((e) => e.status === 'missed').length } };
}

/** Mark a dose taken (idempotent). A late "taken" corrects "missed". */
export async function markTaken(doseId, actor, at = new Date(), source = 'app') {
  const dose = await DoseEvent.findById(doseId);
  if (!dose) return null;
  if (dose.status === 'taken') return dose;
  const wasMissed = dose.status === 'missed';
  dose.status = 'taken';
  dose.takenAt = at;
  dose.lateCorrected = wasMissed;
  dose.source = source;
  await dose.save();
  const med = await Medication.findById(dose.medicationId);
  if (med) {
    med.onHand = Math.max(0, (med.onHand || 0) - 1);
    await med.save();
    await maybeRefillAlert(med);
  }
  await audit(dose.elderId, actor, wasMissed ? 'dose.taken_late' : 'dose.taken', { dose: String(dose._id), medicine: dose.medName, dueAt: dose.dueAt, at, source });
  return dose;
}

export async function maybeRefillAlert(med) {
  const elder = await User.findById(med.elderId);
  if (!elder) return;
  const today = localDate(new Date(), elder.timezone);
  const r = refillStatus(med, today);
  if (r.status === 'Reorder now' && med.lastRefillAlert !== today) {
    med.lastRefillAlert = today;
    await med.save();
    await notify([elder._id, ...(await caregiversOf(elder._id))], {
      elderId: elder._id, type: 'refill', title: `Refill ${med.name}`,
      body: `${med.name} ${med.strength} has about ${r.daysLeft} day(s) left. Please reorder by ${r.reorderBy}.`,
    });
  }
}
