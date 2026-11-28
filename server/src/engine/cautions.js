// Caution engine: flags, never verdicts. Every flag says who to ask.
import { lookup, PAIRS, DUP_CLASSES, CLASS_NAMES, RULEBOOK_VERSION } from '../data/rulebook.js';

const label = (m) => `${m.name}${m.strength ? ' ' + m.strength : ''}`;

function matches(sel, info) {
  if (!info) return false;
  const [kind, val] = sel.split(':');
  return kind === 'class' ? info.cls === val : info.ingredient === val;
}

/**
 * @param meds active medicines [{name, strength}]
 * @param allergies list of strings from the profile
 * @returns flags [{ type, level, who, title, message, medicines, rulebook }]
 */
export function checkCautions(meds, allergies = []) {
  const list = meds.filter((m) => m.active !== false).map((m) => ({ m, info: lookup(m.name) }));
  const flags = [];
  const push = (f) => flags.push({ level: 'review', rulebook: RULEBOOK_VERSION, ...f });

  // 1. Same ingredient twice (e.g. a brand and a generic)
  const byIng = {};
  for (const x of list) if (x.info) (byIng[x.info.ingredient] ||= []).push(x.m);
  for (const [ing, ms] of Object.entries(byIng)) {
    if (ms.length > 1) push({
      type: 'same_ingredient', who: 'pharmacist', medicines: ms.map(label),
      title: 'Same ingredient twice',
      message: `${ms.map(label).join(' and ')} both contain ${ing}. Please ask your pharmacist.`,
    });
  }

  // 2. Same medicine group twice
  const byCls = {};
  for (const x of list) if (x.info && DUP_CLASSES.includes(x.info.cls)) (byCls[x.info.cls] ||= new Map()).set(x.info.ingredient, x.m);
  for (const [cls, map] of Object.entries(byCls)) {
    if (map.size > 1) {
      const ms = [...map.values()];
      push({
        type: 'same_class', who: 'doctor', medicines: ms.map(label),
        title: 'Same medicine group twice',
        message: `${ms.map(label).join(' and ')} are both ${CLASS_NAMES[cls] || cls}. Please ask your doctor.`,
      });
    }
  }

  // 3. Known pairings from the rulebook
  const seen = new Set();
  for (const p of PAIRS) {
    for (const a of list) for (const b of list) {
      if (a === b) continue;
      if (matches(p.a, a.info) && matches(p.b, b.info)) {
        const key = [label(a.m), label(b.m)].sort().join('|');
        if (seen.has(key)) continue;
        seen.add(key);
        const who = p.who === 'doctor' ? 'doctor' : 'pharmacist';
        push({
          type: 'pair', who, medicines: [label(a.m), label(b.m)],
          title: 'Known pairing to review',
          message: `Ask your ${who === 'doctor' ? 'doctor or pharmacist' : 'pharmacist'} about taking ${label(a.m)} with ${label(b.m)}. ${p.note}`,
        });
      }
    }
  }

  // 4. Allergy words in the profile
  for (const al of allergies.map((s) => s.toLowerCase().trim()).filter(Boolean)) {
    for (const x of list) {
      const hay = [x.m.name.toLowerCase(), x.info?.ingredient, x.info?.cls, x.info?.group?.toLowerCase()].filter(Boolean);
      if (hay.some((h) => h.includes(al) || al.includes(h))) {
        push({
          type: 'allergy', level: 'important', who: 'doctor', medicines: [label(x.m)],
          title: 'Matches an allergy in your profile',
          message: `${label(x.m)} may match your listed allergy "${al}". Please ask your doctor before taking it.`,
        });
      }
    }
  }

  return flags;
}

/** Simple precautions from common label advice. */
export function precautions(meds) {
  const tips = [];
  for (const m of meds.filter((x) => x.active !== false)) {
    const info = lookup(m.name);
    if (info?.tip) tips.push({ medicine: label(m), tip: info.tip });
  }
  tips.push({ medicine: 'All medicines', tip: 'Follow the dose on your prescription. Never change a dose without asking your doctor.' });
  return tips;
}
