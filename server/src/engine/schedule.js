// Schedule engine: turns medicines + daily routine into a few calm "moments".
// Plain code (no AI), so results are explainable and repeatable.
import { toMin, toHHMM, pretty } from '../lib/time.js';
import { lookup } from '../data/rulebook.js';

export const DEFAULT_ROUTINE = { wake: '06:30', breakfast: '08:00', lunch: '13:00', dinner: '20:00', sleep: '21:30' };
const MERGE_WINDOW = 30; // minutes

/** Read prescription shorthand. Returns the slots a medicine is taken in. */
export function parseFrequency(freq = '') {
  const f = String(freq).trim().toUpperCase().replace(/\s+/g, '');
  if (!f) return ['morning'];
  const dash = f.match(/^(\d)[-–](\d)[-–](\d)(?:[-–](\d))?$/);
  if (dash) {
    const [, a, b, c, d] = dash;
    const out = [];
    if (+a) out.push('morning');
    if (+b) out.push('noon');
    if (+c) out.push('night');
    if (d && +d) out.push('bedtime');
    return out;
  }
  const map = {
    OD: ['morning'], QD: ['morning'], ONCE: ['morning'], DAILY: ['morning'], MORNING: ['morning'],
    BD: ['morning', 'night'], BID: ['morning', 'night'], TWICE: ['morning', 'night'],
    TDS: ['morning', 'noon', 'night'], TID: ['morning', 'noon', 'night'], THRICE: ['morning', 'noon', 'night'],
    QID: ['morning', 'noon', 'evening', 'night'],
    HS: ['bedtime'], BEDTIME: ['bedtime'], NIGHT: ['night'], ON: ['night'], NOON: ['noon'],
    SOS: [], PRN: [], 'AS-NEEDED': [],
  };
  return map[f] ?? ['morning'];
}

export const dosesPerDay = (freq, override) => (override && override > 0 ? override : parseFrequency(freq).length);

export const FOOD_RULES = {
  before: 'Before food',
  with: 'With food',
  after: 'After food',
  empty: 'Empty stomach',
  bedtime: 'At bedtime',
  any: 'Any time',
};

const SLOT_MEAL = { morning: 'breakfast', noon: 'lunch', evening: null, night: 'dinner', bedtime: null };

function idealFor(slot, foodRule, routine) {
  if (slot === 'bedtime' || foodRule === 'bedtime') {
    return { min: toMin(routine.sleep), group: 'bedtime', label: 'Bedtime', why: `your bedtime is ${pretty(routine.sleep)}` };
  }
  if (slot === 'evening') {
    return { min: 17 * 60, group: 'meal', label: 'Evening', why: 'it is the evening dose' };
  }
  const meal = SLOT_MEAL[slot];
  const mealTime = toMin(routine[meal]);
  const Meal = meal[0].toUpperCase() + meal.slice(1);
  if (foodRule === 'before' || foodRule === 'empty') {
    return { min: mealTime - 30, group: 'before', label: `Before ${meal}`, why: `it is best ${foodRule === 'empty' ? 'on an empty stomach' : 'before food'} and your ${meal} is at ${pretty(routine[meal])}` };
  }
  const how = foodRule === 'after' ? 'after food' : foodRule === 'with' ? 'with food' : 'at a fixed time';
  return { min: mealTime, group: 'meal', label: `With ${meal}`, why: `it is taken ${how} and your ${meal} is at ${pretty(routine[meal])}`, Meal };
}

const partOfDay = (min) => (min < 12 * 60 ? 'morning' : min < 17 * 60 ? 'afternoon' : 'evening');

/**
 * @param meds [{ _id, name, strength, frequency, foodRule, critical, times? {slot: "HH:MM"} }]
 * @param routine { wake, breakfast, lunch, dinner, sleep }
 * @returns { moments, stats }
 */
export function buildSchedule(meds, routine = DEFAULT_ROUTINE) {
  routine = { ...DEFAULT_ROUTINE, ...routine };
  const doses = [];
  for (const m of meds) {
    if (m.active === false) continue;
    const info = lookup(m.name);
    const critical = Boolean(m.critical ?? info?.critical);
    for (const slot of parseFrequency(m.frequency)) {
      const base = idealFor(slot, m.foodRule || 'any', routine);
      const fixed = m.times?.[slot]; // a time the user/caregiver approved for this slot
      const min = fixed ? toMin(fixed) : base.min;
      doses.push({
        medicationId: String(m._id ?? m.id ?? m.name),
        name: m.name, strength: m.strength || '', foodRule: m.foodRule || 'any', slot, critical,
        idealMin: min, group: fixed ? `fixed-${slot}` : base.group, label: fixed ? `${pretty(fixed)} dose` : base.label,
        why: fixed ? `this time was approved for you (${pretty(fixed)})` : base.why,
      });
    }
  }

  // Critical medicines anchor first so they never move.
  doses.sort((a, b) => a.idealMin - b.idealMin || Number(b.critical) - Number(a.critical));

  const moments = [];
  for (const d of doses) {
    const target = moments.find((mo) =>
      mo.group === d.group &&
      partOfDay(mo.min) === partOfDay(d.idealMin) &&
      d.idealMin - mo.min >= 0 && d.idealMin - mo.min <= MERGE_WINDOW &&
      (!d.critical || d.idealMin === mo.min));
    const moveMin = target ? d.idealMin - target.min : 0;
    const dose = {
      medicationId: d.medicationId, name: d.name, strength: d.strength, foodRule: d.foodRule,
      critical: d.critical, idealTime: toHHMM(d.idealMin), moveMin,
      why: `Placed here because ${d.why}${moveMin ? `; moved ${moveMin} min to share a reminder` : ''}.`,
    };
    if (target) target.doses.push(dose);
    else moments.push({ min: d.idealMin, group: d.group, label: d.label, doses: [dose] });
  }

  const out = moments
    .sort((a, b) => a.min - b.min)
    .map((mo) => ({
      key: `m-${toHHMM(mo.min).replace(':', '')}`,
      label: mo.label,
      time: toHHMM(mo.min),
      timeLabel: pretty(toHHMM(mo.min)),
      critical: mo.doses.some((x) => x.critical),
      doses: mo.doses,
    }));

  const n = doses.length;
  const maxMove = Math.max(0, ...out.flatMap((m) => m.doses.map((x) => x.moveMin)));
  return {
    moments: out,
    stats: {
      doses: n,
      moments: out.length,
      reductionPct: n ? Math.round(((n - out.length) / n) * 100) : 0,
      maxMoveMin: maxMove,
    },
  };
}
