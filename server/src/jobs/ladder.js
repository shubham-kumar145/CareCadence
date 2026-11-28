// Background jobs: missed-dose ladder, daily dose generation, refill checks.
// The reminder (+0) and spoken re-nudge (+15) run ON THE PHONE, so they work offline.
// The server only does the caregiver alert (+45) and marks the dose missed (+120).
import cron from 'node-cron';
import { DoseEvent, User, Medication } from '../models/index.js';
import { config, notify, caregiversOf, audit } from '../lib/core.js';
import { regenerateDoses, maybeRefillAlert } from '../lib/doses.js';
import { pretty } from '../lib/time.js';

export const ladder = (critical) => {
  if (config.demoFast) return critical ? { nudge: 1, alert: 2, missed: 3 } : { nudge: 1, alert: 2, missed: 3 };
  return critical ? { nudge: 10, alert: 30, missed: 90 } : { nudge: 15, alert: 45, missed: 120 };
};

export async function runLadder(now = new Date()) {
  const open = await DoseEvent.find({ status: { $in: ['due', 'snoozed'] }, dueAt: { $lte: now } }).limit(2000);
  const alerts = new Map(); // elder -> doses (group one alert per moment)
  for (const d of open) {
    const L = ladder(d.critical);
    const late = (now - d.dueAt) / 60000;
    if (late >= L.missed && d.ladderLevel < 3) {
      d.status = 'missed'; d.ladderLevel = 3; await d.save();
      await audit(d.elderId, null, 'dose.missed', { medicine: d.medName, dueAt: d.dueAt });
    } else if (late >= L.alert && d.ladderLevel < 2) {
      d.ladderLevel = 2; await d.save();
      const k = `${d.elderId}|${d.localTime}`;
      if (!alerts.has(k)) alerts.set(k, []);
      alerts.get(k).push(d);
    } else if (late >= L.nudge && d.ladderLevel < 1) {
      d.ladderLevel = 1; await d.save();
    }
  }
  for (const [, doses] of alerts) {
    const elder = await User.findById(doses[0].elderId);
    if (!elder) continue;
    const names = doses.map((d) => d.medName).join(', ');
    await notify(await caregiversOf(elder._id), {
      elderId: elder._id, type: 'caregiver_alert',
      title: `${elder.name.split(' ')[0]} has not taken medicines`,
      body: `${doses[0].momentLabel} (${pretty(doses[0].localTime)}): ${names}. Please check in.`,
    });
    await audit(elder._id, null, 'ladder.caregiver_alert', { moment: doses[0].momentLabel, medicines: names });
  }
  return { checked: open.length, alerts: alerts.size };
}

export async function dailyTopUp() {
  const elders = await User.find({ role: 'elder' });
  for (const e of elders) await regenerateDoses(e, 3);
  const meds = await Medication.find({ active: true });
  for (const m of meds) await maybeRefillAlert(m);
}

export function startJobs() {
  let busy = false;
  cron.schedule('*/1 * * * *', async () => {
    if (busy) return; busy = true;
    try { await runLadder(); } catch (e) { console.error('ladder job', e.message); } finally { busy = false; }
  });
  cron.schedule('5 0,6,12,18 * * *', () => dailyTopUp().catch((e) => console.error('daily job', e.message)));
  dailyTopUp().catch((e) => console.error('startup top-up', e.message));
  console.log(`jobs started (ladder ${config.demoFast ? 'DEMO 1/2/3 min' : '15/45/120 min'})`);
}
