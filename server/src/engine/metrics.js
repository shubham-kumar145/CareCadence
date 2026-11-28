// Refill dates and adherence numbers. Plain formulas, easy to explain.
import { dosesPerDay } from './schedule.js';
import { addDays } from '../lib/time.js';

/**
 * days left   = floor(on hand / per day)
 * reorder by  = run-out - (lead days + safety days)
 */
export function refillStatus(med, today) {
  const perDay = dosesPerDay(med.frequency, med.perDayOverride);
  if (!perDay) return { perDay: 0, daysLeft: null, runOut: null, reorderBy: null, status: 'As needed' };
  const onHand = Math.max(0, med.onHand ?? 0);
  const daysLeft = Math.floor(onHand / perDay);
  const lead = med.leadDays ?? 2;
  const safety = med.safetyDays ?? 3;
  const runOut = addDays(today, daysLeft);
  const reorderBy = addDays(today, daysLeft - lead - safety);
  const status = reorderBy <= today ? 'Reorder now' : reorderBy <= addDays(today, 3) ? 'Soon' : 'OK';
  return { perDay, onHand, daysLeft, runOut, reorderBy, reorderPoint: perDay * (lead + safety), status };
}

const ON_TIME = (critical) => (critical ? 20 : 30); // minutes

/**
 * DAR = taken / due, OTR = taken on time / due,
 * ARS = 0.5(1-OTR) + 0.3 min(1, misses in a row / 3) + 0.2 min(1, delay spread / 60)
 * @param events dose events that are already due (status taken|missed|due|snoozed), sorted by dueAt
 */
export function adherence(events) {
  const due = events.length;
  if (!due) return { due: 0, taken: 0, onTime: 0, dar: 1, otr: 1, missesInRow: 0, delaySpread: 0, ars: 0, level: 'Low', components: { lateness: 0, misses: 0, irregular: 0 }, reasons: ['No doses due yet.'] };
  const taken = events.filter((e) => e.status === 'taken' && e.takenAt);
  const delays = taken.map((e) => (new Date(e.takenAt) - new Date(e.dueAt)) / 60000);
  const onTime = taken.filter((e, i) => Math.abs(delays[i]) <= ON_TIME(e.critical)).length;
  let missesInRow = 0;
  for (let i = events.length - 1; i >= 0; i--) {
    if (events[i].status === 'missed') missesInRow++;
    else if (events[i].status === 'taken') break;
  }
  const mean = delays.length ? delays.reduce((a, b) => a + b, 0) / delays.length : 0;
  const sd = delays.length > 1 ? Math.sqrt(delays.reduce((a, b) => a + (b - mean) ** 2, 0) / delays.length) : 0;
  const dar = taken.length / due;
  const otr = onTime / due;
  const components = {
    lateness: +(0.5 * (1 - otr)).toFixed(3),
    misses: +(0.3 * Math.min(1, missesInRow / 3)).toFixed(3),
    irregular: +(0.2 * Math.min(1, sd / 60)).toFixed(3),
  };
  const ars = +(components.lateness + components.misses + components.irregular).toFixed(2);
  const level = ars >= 0.5 ? 'High' : ars >= 0.25 ? 'Watch' : 'Low';
  const reasons = [];
  if (components.lateness >= 0.1) reasons.push(`${Math.round((1 - otr) * 100)}% of doses were late or missed`);
  if (missesInRow) reasons.push(`${missesInRow} missed in a row`);
  if (components.irregular >= 0.05) reasons.push(`taking time varies by about ${Math.round(sd)} min`);
  if (!reasons.length) reasons.push('Doses are taken on time');
  return {
    due, taken: taken.length, onTime, dar: +dar.toFixed(2), otr: +otr.toFixed(2),
    missesInRow, delaySpread: +sd.toFixed(1), ars, level, components, reasons,
  };
}
