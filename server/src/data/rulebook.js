// SAMPLE rulebook for the hackathon demo. It is illustrative only and needs review
// by a pharmacist before any real use. The app never says "safe" or "unsafe":
// every flag only tells the person who to ask.

export const RULEBOOK_VERSION = '2026.11-demo';
export const RULEBOOK_NOTE = 'Sample rulebook for demo. Pharmacist review needed.';

// ingredient -> info. `names` includes common Indian brand names (lower case).
export const MEDICINES = [
  { ingredient: 'metformin', names: ['metformin', 'glycomet', 'glyciphage', 'obimet'], cls: 'biguanide', group: 'Diabetes', tip: 'Usually taken with or after food to avoid stomach upset.' },
  { ingredient: 'glimepiride', names: ['glimepiride', 'amaryl', 'glimisave'], cls: 'sulfonylurea', group: 'Diabetes', tip: 'Usually taken with breakfast. Do not skip meals after taking it.' },
  { ingredient: 'gliclazide', names: ['gliclazide', 'diamicron', 'reclide'], cls: 'sulfonylurea', group: 'Diabetes', tip: 'Usually taken with a meal. Do not skip meals after taking it.' },
  { ingredient: 'sitagliptin', names: ['sitagliptin', 'januvia', 'istavel'], cls: 'dpp4', group: 'Diabetes', tip: 'Take at the same time each day.' },
  { ingredient: 'vildagliptin', names: ['vildagliptin', 'galvus', 'zomelis'], cls: 'dpp4', group: 'Diabetes', tip: 'Take at the same time each day.' },
  { ingredient: 'empagliflozin', names: ['empagliflozin', 'jardiance', 'gibtulio'], cls: 'sglt2', group: 'Diabetes', tip: 'Drink enough water through the day.' },
  { ingredient: 'dapagliflozin', names: ['dapagliflozin', 'forxiga', 'dapa'], cls: 'sglt2', group: 'Diabetes', tip: 'Drink enough water through the day.' },
  { ingredient: 'insulin glargine', names: ['insulin glargine', 'glargine', 'lantus', 'basalog', 'toujeo'], cls: 'insulin', group: 'Diabetes', critical: true, tip: 'Take at the same time every day.' },
  { ingredient: 'insulin', names: ['insulin', 'actrapid', 'mixtard', 'humulin', 'novorapid'], cls: 'insulin', group: 'Diabetes', critical: true, tip: 'Follow the exact timing your doctor gave around meals.' },
  { ingredient: 'telmisartan', names: ['telmisartan', 'telma', 'telmikind', 'telsartan'], cls: 'arb', group: 'Blood pressure', tip: 'Take at the same time each day.' },
  { ingredient: 'losartan', names: ['losartan', 'losar', 'repace', 'losacar'], cls: 'arb', group: 'Blood pressure', tip: 'Take at the same time each day.' },
  { ingredient: 'olmesartan', names: ['olmesartan', 'olmezest', 'olmy'], cls: 'arb', group: 'Blood pressure', tip: 'Take at the same time each day.' },
  { ingredient: 'amlodipine', names: ['amlodipine', 'amlong', 'stamlo', 'amlopres'], cls: 'ccb', group: 'Blood pressure', tip: 'Take at the same time each day. Stand up slowly if you feel dizzy.' },
  { ingredient: 'ramipril', names: ['ramipril', 'cardace', 'ramistar'], cls: 'acei', group: 'Blood pressure', tip: 'Take at the same time each day.' },
  { ingredient: 'enalapril', names: ['enalapril', 'envas', 'enam'], cls: 'acei', group: 'Blood pressure', tip: 'Take at the same time each day.' },
  { ingredient: 'metoprolol', names: ['metoprolol', 'metolar', 'met xl', 'betaloc', 'starpress'], cls: 'betablocker', group: 'Heart / BP', tip: 'Do not stop suddenly. Talk to your doctor first.' },
  { ingredient: 'atenolol', names: ['atenolol', 'aten', 'tenormin'], cls: 'betablocker', group: 'Heart / BP', tip: 'Do not stop suddenly. Talk to your doctor first.' },
  { ingredient: 'hydrochlorothiazide', names: ['hydrochlorothiazide', 'hctz', 'aquazide'], cls: 'thiazide', group: 'Blood pressure', tip: 'Usually taken in the morning.' },
  { ingredient: 'spironolactone', names: ['spironolactone', 'aldactone'], cls: 'kspare', group: 'Heart / BP', tip: 'Usually taken in the morning.' },
  { ingredient: 'atorvastatin', names: ['atorvastatin', 'atorva', 'lipitor', 'storvas', 'tonact'], cls: 'statin', group: 'Cholesterol', tip: 'Take at the same time each day, often at night.' },
  { ingredient: 'rosuvastatin', names: ['rosuvastatin', 'rosuvas', 'crestor', 'rozavel'], cls: 'statin', group: 'Cholesterol', tip: 'Take at the same time each day.' },
  { ingredient: 'simvastatin', names: ['simvastatin', 'simvotin', 'zocor'], cls: 'statin', group: 'Cholesterol', tip: 'Usually taken in the evening.' },
  { ingredient: 'pantoprazole', names: ['pantoprazole', 'pan', 'pan 40', 'pantocid', 'pantop'], cls: 'ppi', group: 'Stomach', tip: 'Usually taken 30 minutes before breakfast.' },
  { ingredient: 'omeprazole', names: ['omeprazole', 'omez', 'ocid'], cls: 'ppi', group: 'Stomach', tip: 'Usually taken 30 minutes before a meal.' },
  { ingredient: 'aspirin', names: ['aspirin', 'ecosprin', 'disprin'], cls: 'antiplatelet', group: 'Heart', tip: 'Usually taken after food.' },
  { ingredient: 'clopidogrel', names: ['clopidogrel', 'clopilet', 'plavix', 'deplatt'], cls: 'antiplatelet', group: 'Heart', tip: 'Take at the same time each day.' },
  { ingredient: 'warfarin', names: ['warfarin', 'warf', 'uniwarfin'], cls: 'anticoagulant', group: 'Blood thinner', critical: true, tip: 'Take at the same time each day. Keep your blood test appointments.' },
  { ingredient: 'ibuprofen', names: ['ibuprofen', 'brufen', 'combiflam', 'ibugesic'], cls: 'nsaid', group: 'Pain', tip: 'Usually taken after food.' },
  { ingredient: 'diclofenac', names: ['diclofenac', 'voveran', 'voltaren', 'dynapar'], cls: 'nsaid', group: 'Pain', tip: 'Usually taken after food.' },
  { ingredient: 'paracetamol', names: ['paracetamol', 'dolo', 'calpol', 'crocin', 'pcm'], cls: 'analgesic', group: 'Pain / fever', tip: 'Do not take more than the label says in a day.' },
  { ingredient: 'levothyroxine', names: ['levothyroxine', 'thyronorm', 'eltroxin', 'thyrox'], cls: 'thyroid', group: 'Thyroid', tip: 'Usually taken on an empty stomach, 30 to 60 minutes before breakfast.' },
  { ingredient: 'calcium carbonate', names: ['calcium', 'shelcal', 'calcimax', 'cipcal'], cls: 'calcium', group: 'Supplement', tip: 'Usually taken after food.' },
  { ingredient: 'clarithromycin', names: ['clarithromycin', 'claribid'], cls: 'macrolide', group: 'Antibiotic', tip: 'Finish the full course your doctor gave.' },
  { ingredient: 'amiodarone', names: ['amiodarone', 'cordarone', 'tachyra'], cls: 'antiarrhythmic', group: 'Heart', tip: 'Take at the same time each day.' },
  { ingredient: 'digoxin', names: ['digoxin', 'lanoxin'], cls: 'cardiac glycoside', group: 'Heart', tip: 'Take at the same time each day.' },
];

export const CLASS_NAMES = {
  arb: 'angiotensin receptor blockers (ARBs)', acei: 'ACE inhibitors', ccb: 'calcium channel blockers',
  betablocker: 'beta blockers', statin: 'statins', ppi: 'stomach acid (PPI) medicines', sulfonylurea: 'sulfonylureas',
  nsaid: 'pain killers (NSAIDs)', antiplatelet: 'blood thinners (antiplatelets)', dpp4: 'DPP-4 diabetes medicines',
  sglt2: 'SGLT2 diabetes medicines', insulin: 'insulins',
};

// Classes where two medicines from the same class is worth a review.
export const DUP_CLASSES = ['arb', 'acei', 'ccb', 'betablocker', 'statin', 'ppi', 'sulfonylurea', 'nsaid', 'dpp4', 'sglt2'];

// Pairs that are commonly reviewed. a/b are "class:x" or "ing:x".
export const PAIRS = [
  { a: 'class:arb', b: 'class:nsaid', who: 'doctor', note: 'This pairing is commonly reviewed for its effect on blood pressure control and the kidneys.' },
  { a: 'class:acei', b: 'class:nsaid', who: 'doctor', note: 'This pairing is commonly reviewed for its effect on blood pressure control and the kidneys.' },
  { a: 'class:acei', b: 'class:arb', who: 'doctor', note: 'Using both of these groups together is usually reviewed by a doctor.' },
  { a: 'class:arb', b: 'class:kspare', who: 'doctor', note: 'This pairing is commonly reviewed for potassium levels.' },
  { a: 'class:acei', b: 'class:kspare', who: 'doctor', note: 'This pairing is commonly reviewed for potassium levels.' },
  { a: 'class:insulin', b: 'class:sulfonylurea', who: 'doctor', note: 'This pairing is commonly reviewed for the chance of low blood sugar.' },
  { a: 'class:betablocker', b: 'class:insulin', who: 'doctor', note: 'This pairing is commonly reviewed because it can hide signs of low sugar.' },
  { a: 'class:anticoagulant', b: 'class:nsaid', who: 'doctor', note: 'This pairing is commonly reviewed for bleeding risk.' },
  { a: 'class:anticoagulant', b: 'class:antiplatelet', who: 'doctor', note: 'This pairing is commonly reviewed for bleeding risk.' },
  { a: 'class:antiplatelet', b: 'class:nsaid', who: 'pharmacist', note: 'This pairing is commonly reviewed for stomach and bleeding risk.' },
  { a: 'ing:clopidogrel', b: 'ing:omeprazole', who: 'pharmacist', note: 'This pairing is commonly reviewed; another stomach medicine may be preferred.' },
  { a: 'class:statin', b: 'class:macrolide', who: 'pharmacist', note: 'This pairing is commonly reviewed for muscle side effects.' },
  { a: 'ing:simvastatin', b: 'ing:amlodipine', who: 'pharmacist', note: 'This pairing is commonly reviewed for the statin strength used.' },
  { a: 'ing:digoxin', b: 'ing:amiodarone', who: 'doctor', note: 'This pairing is commonly reviewed for digoxin levels.' },
  { a: 'ing:levothyroxine', b: 'class:calcium', who: 'pharmacist', note: 'These are usually taken a few hours apart. Ask how to space them.' },
  { a: 'ing:levothyroxine', b: 'class:ppi', who: 'pharmacist', note: 'Ask your pharmacist whether these need spacing apart.' },
];

export function lookup(name = '') {
  const n = name.toLowerCase().trim();
  if (!n) return null;
  // exact brand/ingredient match first, then "starts with"
  for (const m of MEDICINES) if (m.names.includes(n)) return m;
  for (const m of MEDICINES) if (m.names.some((x) => n.startsWith(x + ' ') || n.startsWith(x))) return m;
  for (const m of MEDICINES) if (m.names.some((x) => x.length > 4 && n.includes(x))) return m;
  return null;
}
