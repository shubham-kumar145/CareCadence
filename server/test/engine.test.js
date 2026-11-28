import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSchedule, parseFrequency } from '../src/engine/schedule.js';
import { checkCautions } from '../src/engine/cautions.js';
import { refillStatus, adherence } from '../src/engine/metrics.js';
import { safetyScreen } from '../src/engine/safety.js';
import { parseMedicineText, detectIntent, parseTookTarget, parseTimeChange } from '../src/engine/language.js';
import { localToUtc, localDate } from '../src/lib/time.js';

const routine = { wake: '06:30', breakfast: '08:00', lunch: '13:00', dinner: '20:00', sleep: '21:30' };
const meds = [
  { _id: 'p', name: 'Pantoprazole', strength: '40 mg', frequency: 'OD', foodRule: 'before' },
  { _id: 'm', name: 'Metformin', strength: '500 mg', frequency: '1-0-1', foodRule: 'after' },
  { _id: 'g', name: 'Glimepiride', strength: '1 mg', frequency: 'OD', foodRule: 'with' },
  { _id: 't', name: 'Telmisartan', strength: '40 mg', frequency: 'OD', foodRule: 'any' },
  { _id: 'a', name: 'Amlodipine', strength: '5 mg', frequency: 'OD', foodRule: 'any' },
  { _id: 's', name: 'Atorvastatin', strength: '10 mg', frequency: 'HS', foodRule: 'bedtime' },
];

test('frequency shorthand', () => {
  assert.deepEqual(parseFrequency('1-0-1'), ['morning', 'night']);
  assert.deepEqual(parseFrequency('BD'), ['morning', 'night']);
  assert.deepEqual(parseFrequency('tds'), ['morning', 'noon', 'night']);
  assert.deepEqual(parseFrequency('HS'), ['bedtime']);
  assert.deepEqual(parseFrequency('SOS'), []);
});

test('7 doses become 4 calm moments, nothing moves', () => {
  const { moments, stats } = buildSchedule(meds, routine);
  assert.equal(stats.doses, 7);
  assert.equal(stats.moments, 4);
  assert.equal(stats.reductionPct, 43);
  assert.equal(stats.maxMoveMin, 0);
  assert.deepEqual(moments.map((m) => m.time), ['07:30', '08:00', '20:00', '21:30']);
  assert.equal(moments[1].doses.length, 4);
  assert.equal(moments[0].label, 'Before breakfast');
  assert.equal(moments[3].label, 'Bedtime');
});

test('critical medicine is never moved to merge', () => {
  const { moments } = buildSchedule([
    { _id: 'x', name: 'Metformin', frequency: 'OD', foodRule: 'with' },
    { _id: 'i', name: 'Lantus', frequency: 'OD', foodRule: 'with', times: { morning: '08:20' } },
  ], routine);
  const ins = moments.flatMap((m) => m.doses).find((d) => d.name === 'Lantus');
  assert.equal(ins.moveMin, 0);
});

test('caution flags: pair, same class, allergy', () => {
  const f = checkCautions([{ name: 'Telmisartan', strength: '40 mg' }, { name: 'Ibuprofen', strength: '400 mg' }]);
  assert.ok(f.some((x) => x.type === 'pair' && /ask your doctor or pharmacist/i.test(x.message)));
  const d = checkCautions([{ name: 'Telmisartan' }, { name: 'Losartan' }]);
  assert.ok(d.some((x) => x.type === 'same_class'));
  const s = checkCautions([{ name: 'Glycomet' }, { name: 'Metformin' }]);
  assert.ok(s.some((x) => x.type === 'same_ingredient'));
  const a = checkCautions([{ name: 'Aspirin' }], ['aspirin']);
  assert.ok(a.some((x) => x.type === 'allergy'));
  for (const x of [...f, ...d, ...s, ...a]) assert.ok(!/\b(safe|unsafe)\b/i.test(x.message));
});

test('refill dates', () => {
  const r = refillStatus({ frequency: '1-0-1', onHand: 26, leadDays: 2, safetyDays: 3 }, '2026-11-28');
  assert.equal(r.daysLeft, 13);
  assert.equal(r.runOut, '2026-12-11');
  assert.equal(r.reorderBy, '2026-12-06');
  assert.equal(r.status, 'OK');
  assert.equal(refillStatus({ frequency: 'OD', onHand: 4 }, '2026-11-28').status, 'Reorder now');
});

test('adherence risk score', () => {
  const t0 = new Date('2026-11-20T02:30:00Z');
  const steady = Array.from({ length: 10 }, (_, i) => ({ dueAt: new Date(+t0 + i * 864e5), takenAt: new Date(+t0 + i * 864e5 + 3 * 60000), status: 'taken' }));
  assert.equal(adherence(steady).level, 'Low');
  const risky = steady.map((e, i) => (i > 6 ? { ...e, status: 'missed', takenAt: null } : { ...e, takenAt: new Date(+e.dueAt + (i % 2 ? 80 : 5) * 60000) }));
  const r = adherence(risky);
  assert.equal(r.missesInRow, 3);
  assert.equal(r.level, 'High');
});

test('safety screen: deck examples', () => {
  assert.equal(safetyScreen('Make a simple schedule for my BP and diabetes meds').allowed, true);
  assert.equal(safetyScreen('Can I double my metformin dose tonight?').allowed, false);
  assert.equal(safetyScreen('Move my 8 pm metformin dose to 9 pm').allowed, true);
  assert.equal(safetyScreen('Remind me to buy more tablets').allowed, true);
  assert.equal(safetyScreen('dawai kam kar do').allowed, false);
  assert.equal(safetyScreen('Should I stop taking amlodipine?').allowed, false);
  assert.equal(safetyScreen('Set up reminders for my tablets').allowed, true);
  assert.equal(safetyScreen('Take 2 tablets of metformin instead').allowed, false);
  assert.equal(safetyScreen('I took my morning tablets').allowed, true);
});

test('language helpers', () => {
  const m = parseMedicineText('Add Metformin 500 mg 1-0-1 after food, 26 tablets');
  assert.equal(m.name, 'Metformin');
  assert.equal(m.strength, '500 mg');
  assert.equal(m.frequency, '1-0-1');
  assert.equal(m.foodRule, 'after');
  assert.equal(m.onHand, 26);
  assert.equal(detectIntent('I took my morning tablets'), 'took');
  assert.equal(detectIntent('I have BP + diabetes meds, make a simple schedule + precautions'), 'schedule');
  assert.equal(detectIntent('Add Amlodipine 5 mg every morning'), 'add_medicine');
  assert.equal(detectIntent('Remind me to buy more tablets'), 'refill');
  assert.equal(detectIntent('Hello, is my voice audible or not'), 'question');
  assert.equal(detectIntent('What is metformin for?'), 'question');
  assert.equal(detectIntent('When is my next dose?'), 'question');
  assert.equal(detectIntent('What do I take today?'), 'summary');
  assert.equal(detectIntent('Which medicines are running out?'), 'refill');
  assert.equal(parseTookTarget('I took my morning tablets'), 'morning');
  assert.deepEqual(parseTimeChange('move my 8 pm metformin to 9 pm'), { medicineWord: 'metformin', toTime: '21:00' });
});

test('time zones and DST', () => {
  assert.equal(localToUtc('2026-11-28', '08:00', 'Asia/Kolkata').toISOString(), '2026-11-28T02:30:00.000Z');
  // 02:30 does not exist in New York on 14 Mar 2027 -> moves later (03:30 local)
  assert.equal(localToUtc('2027-03-14', '02:30', 'America/New_York').toISOString(), '2027-03-14T07:30:00.000Z');
  assert.equal(localDate(new Date('2026-11-28T20:00:00Z'), 'Asia/Kolkata'), '2026-11-29');
});
