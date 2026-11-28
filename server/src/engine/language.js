// Small rule-based language helpers. They work with no AI key at all.
import { lookup } from '../data/rulebook.js';

/** Which agent tool set fits this request? */
export function detectIntent(text = '') {
  const t = text.toLowerCase();
  if (/\b(i (have )?(took|taken|had)|i've taken|taken|done|le li|kha li|li hai|le liya|kha liya)\b/.test(t) && /\b(tablet|tablets|medicine|medicines|meds|dose|doses|goli|dawai|pill|pills|morning|night|breakfast|dinner|bedtime|all)\b/.test(t)) return 'took';
  if (/^\s*(add|new medicine|naya|nayi)\b/.test(t) || /\badd\b[^.]*\b(\d+\s*(mg|mcg|units?|ml)|tablet|capsule|od|bd|tds|hs|\d-\d-\d)\b/.test(t)) return 'add_medicine';
  if (/\b(move|shift|reschedule|change (the )?time)\b/.test(t)) return 'change_time';
  if (/\b(refill|buy|stock|run(ning)? out|reorder|khatam)\b/.test(t)) return 'refill';
  if (/\b(schedule|timetable|time table|plan|routine|precaution|precautions|reminder|reminders|organi[sz]e|kab lena|samay)\b/.test(t)) return 'schedule';
  // Only a request for the whole day is a "summary"; any other question gets a direct answer.
  if (/\b(summary|summarise|summarize|aaj kya)\b/.test(t) || (/\btoday\b|\baaj\b/.test(t) && /\b(take|took|taken|left|due|pending|remaining|plan|medicines|tablets|lena)\b/.test(t) && !/\b(why|when|how|kyun|kab)\b/.test(t))) return 'summary';
  return 'question';
}

/** "Can you hear me?", "is my voice audible", "mic test" */
export const isVoiceCheck = (text = '') => /\b(audible|hear me|hearing me|can you hear|mic|microphone|testing|test)\b/i.test(text);

const FOOD_WORDS = [
  [/\b(empty stomach|khali pet)\b/, 'empty'],
  [/\b(before (food|meal|breakfast|lunch|dinner)|khane se pehle|ac)\b/, 'before'],
  [/\b(after (food|meal|breakfast|lunch|dinner)|khane ke baad|pc)\b/, 'after'],
  [/\b(with (food|meal|breakfast|lunch|dinner)|khane ke saath)\b/, 'with'],
  [/\b(bed ?time|before sleep|at night before bed|sone se pehle|hs)\b/, 'bedtime'],
];

const FREQ_WORDS = [
  [/\b(\d)\s*[-–]\s*(\d)\s*[-–]\s*(\d)\b/, (m) => `${m[1]}-${m[2]}-${m[3]}`],
  [/\b(twice|two times|2 times|bd|bid|do baar)\b/, () => 'BD'],
  [/\b(thrice|three times|3 times|tds|tid|teen baar)\b/, () => 'TDS'],
  [/\b(four times|4 times|qid)\b/, () => 'QID'],
  [/\b(sos|when needed|as needed|prn|zarurat)\b/, () => 'SOS'],
  [/\b(hs|at bed ?time|before sleep)\b/, () => 'HS'],
  [/\b(every night|at night|night only|raat)\b/, () => '0-0-1'],
  [/\b(every morning|in the morning|morning only|subah)\b/, () => '1-0-0'],
  [/\b(once|one time|od|daily|ek baar)\b/, () => 'OD'],
];

/** "Add Metformin 500 mg 1-0-1 after food, 26 tablets" -> form fields */
export function parseMedicineText(text = '') {
  const raw = text.replace(/^\s*(please\s+)?(add|new medicine|naya|nayi)\s*/i, '').trim();
  const t = raw.toLowerCase();
  const strength = raw.match(/(\d+(?:\.\d+)?\s*(mg|mcg|g|units?|iu|ml))\b/i)?.[1]?.replace(/\s+/g, ' ') || '';
  let frequency = 'OD';
  for (const [re, fn] of FREQ_WORDS) { const m = t.match(re); if (m) { frequency = fn(m); break; } }
  let foodRule = 'any';
  for (const [re, v] of FOOD_WORDS) if (re.test(t)) { foodRule = v; break; }
  const count = t.match(/(\d+)\s*(tablets?|tabs?|pills?|capsules?|goli)\b(?!\s*(a|per|every|each))/);
  // name = words before the strength / frequency
  const nameMatch = raw.split(/\s(\d|once|twice|thrice|every|in the|at |before|after|with|empty|od\b|bd\b|tds\b|hs\b|sos\b)/i)[0];
  let name = (nameMatch || raw).replace(/[,.]+$/, '').trim();
  const info = lookup(name);
  if (name) name = name.replace(/\b\w/g, (c) => c.toUpperCase());
  return {
    name, strength, frequency, foodRule,
    onHand: count ? Number(count[1]) : undefined,
    critical: Boolean(info?.critical),
    known: Boolean(info),
    ingredient: info?.ingredient,
  };
}

/** "I took my morning tablets" -> which part of the day */
export function parseTookTarget(text = '') {
  const t = text.toLowerCase();
  if (/\b(all|sab|everything)\b/.test(t)) return 'all_due';
  if (/\b(before breakfast|empty stomach)\b/.test(t)) return 'before_breakfast';
  if (/\b(morning|breakfast|subah|nashta)\b/.test(t)) return 'morning';
  if (/\b(afternoon|lunch|noon|dopahar)\b/.test(t)) return 'afternoon';
  if (/\b(bed ?time|sleep|sone)\b/.test(t)) return 'bedtime';
  if (/\b(evening|dinner|night|raat|shaam)\b/.test(t)) return 'evening';
  return 'all_due';
}

/** "move my 8 pm metformin to 9 pm" -> { medicineWord, toTime } */
export function parseTimeChange(text = '') {
  const t = text.toLowerCase();
  const m = t.match(/to\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/);
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2] || 0);
  if (m[3] === 'pm' && h < 12) h += 12;
  if (m[3] === 'am' && h === 12) h = 0;
  const words = t.replace(/[^a-z0-9 ]/g, ' ').split(/\s+/);
  const medicineWord = words.find((w) => w.length > 3 && lookup(w));
  return { medicineWord, toTime: `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}` };
}
