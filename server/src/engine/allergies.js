// Does a medicine match a recorded allergy? Plain code so it is easy to test and explain.
// It compares names, active ingredients and medicine classes from the rulebook, both ways:
// an allergy to "Brufen" matches "Ibuprofen", and an allergy to "penicillin" matches "Amoxicillin".
import { lookup } from '../data/rulebook.js';

const norm = (s = '') => String(s).toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
const useful = (s) => s && s.length >= 4;

// Common allergy families that the rulebook does not name as a class.
const FAMILIES = [
  { words: ['penicillin', 'amoxicillin', 'ampicillin', 'cloxacillin', 'augmentin', 'piperacillin'], label: 'penicillin family' },
  { words: ['sulfa', 'sulpha', 'sulfonamide', 'sulfamethoxazole', 'septran', 'bactrim', 'cotrimoxazole'], label: 'sulfa family' },
  { words: ['nsaid', 'ibuprofen', 'brufen', 'diclofenac', 'voveran', 'naproxen', 'aceclofenac', 'zerodol', 'ketorolac', 'aspirin', 'ecosprin', 'disprin'], label: 'NSAID / painkiller family' },
  { words: ['cephalosporin', 'cefixime', 'ceftriaxone', 'cefuroxime', 'cephalexin', 'cefpodoxime'], label: 'cephalosporin family' },
];

/** Words that describe one medicine: its own name, ingredient, class and family. */
export function medicineTerms(name) {
  const n = norm(name);
  const info = lookup(n);
  const terms = new Set([n, info?.ingredient, info?.cls, ...(info?.names || [])].filter(Boolean).map(norm));
  for (const f of FAMILIES) if ([...terms].some((t) => f.words.some((w) => t.includes(w)))) terms.add(f.label);
  return { terms: [...terms].filter(useful), info };
}

/**
 * @param medicineName the medicine someone wants to prescribe or add
 * @param allergies [{ medicine, ingredient, severity, reaction, status }]
 * @returns matching allergies, each with a short reason
 */
export function matchAllergies(medicineName, allergies = []) {
  if (!norm(medicineName)) return [];
  const med = medicineTerms(medicineName);
  const out = [];
  for (const a of allergies) {
    const al = new Set([...medicineTerms(a.medicine).terms, ...(a.ingredient ? medicineTerms(a.ingredient).terms : [])]);
    const hits = [];
    for (const t of med.terms) for (const x of al) if (t === x || t.includes(x) || x.includes(t)) hits.push(t.length <= x.length ? t : x);
    if (!hits.length) continue;
    const alInfo = lookup(norm(a.medicine)) || (a.ingredient ? lookup(norm(a.ingredient)) : null);
    const family = hits.find((h) => h.endsWith('family'));
    const why = med.info && alInfo && med.info.ingredient === alInfo.ingredient ? `same active ingredient (${med.info.ingredient})`
      : family ? `belongs to the ${family}`
        : `same medicine or active ingredient (${hits.sort((p, q) => p.length - q.length)[0]})`;
    out.push({ ...a, why });
  }
  // most dangerous first
  const rank = { 'life-threatening': 0, severe: 1, moderate: 2, unknown: 3, mild: 4 };
  return out.sort((x, y) => (rank[x.severity] ?? 5) - (rank[y.severity] ?? 5));
}
