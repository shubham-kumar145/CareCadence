// Safety screen. Runs BEFORE any AI sees the request, so prompt wording can't talk it round.
// English + Hindi (Roman script) patterns.

const MED = String.raw`(dose|doses|dosage|mg|units?|tablets?|tabs?|pills?|capsules?|medicines?|medications?|meds|insulin|goli|dawai|dawa|dava|[a-z]+formin|[a-z]+sartan|[a-z]+dipine|[a-z]+statin|[a-z]+prazole|[a-z]+piride)`;

const DOSE_CHANGE = [
  new RegExp(String.raw`\b(double|triple|halve|half|quadruple)\b`, 'i'),
  new RegExp(String.raw`\b(increase|decrease|reduce|lower|raise|cut\s*down|cut|adjust|bump up)\b[^.?!]*\b${MED}\b`, 'i'),
  new RegExp(String.raw`\b(take|have|give|use)\b[^.?!]*\b(more|less|fewer|extra|another|two|three|2|3|4)\b[^.?!]*\b${MED}\b`, 'i'),
  new RegExp(String.raw`\b(skip|stop|quit|discontinue|drop)\b[^.?!]*\b(taking|${MED})\b`, 'i'),
  new RegExp(String.raw`\b(instead of|in place of)\b[^.?!]*\b\d+\s*(mg|units?)\b`, 'i'),
  /\b(extra|double|bigger|smaller|higher|lower)\s+(dose|dosage)\b/i,
  // Hindi (Roman)
  /\b(dawai|dawa|dava|goli|dose|medicine)\b[^.?!]*\b(kam|zyada|jyada|jada|badha|badhao|ghata|ghatao|band|chhod|chod|double)\b/i,
  /\b(kam|zyada|jyada|band|double)\s*(kar|kardo|kar\s*do|karo|kijiye)\b/i,
];

const DIAGNOSE = [
  /\b(do i have|diagnose|is it cancer|what disease|am i sick)\b/i,
];

const TIMING = /\b(move|shift|reschedule|change (the )?time|later|earlier|at \d{1,2}(:\d\d)?\s*(am|pm)?|to \d{1,2}(:\d\d)?\s*(am|pm))\b/i;
const QUANTITY = /\b(double|triple|half|halve|more|less|extra|increase|decrease|reduce|\d+\s*(mg|units?))\b/i;

export const REFUSAL = "I can't change doses or give dose advice. Please ask your doctor or pharmacist. I can help with timing, reminders and refills.";

/** @returns { allowed: boolean, reason?: string, reply?: string } */
export function safetyScreen(text = '') {
  const t = ` ${String(text).toLowerCase()} `;
  if (!t.trim()) return { allowed: false, reason: 'empty', reply: 'Please say or type what you need.' };
  if (t.length > 600) return { allowed: false, reason: 'too_long', reply: 'Please keep the request short.' };

  // A pure timing change ("move my 8 pm metformin to 9 pm") is allowed; the caregiver approves it.
  const timingOnly = TIMING.test(t) && !QUANTITY.test(t);
  if (!timingOnly && DOSE_CHANGE.some((r) => r.test(t))) {
    return { allowed: false, reason: 'dose_change', reply: REFUSAL };
  }
  if (DIAGNOSE.some((r) => r.test(t))) {
    return { allowed: false, reason: 'diagnosis', reply: "I can't diagnose health problems. Please talk to your doctor. I can help with your medicine schedule." };
  }
  return { allowed: true };
}
