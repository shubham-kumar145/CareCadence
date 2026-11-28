// Demo data: 2 elders, 1 caregiver, 1 doctor, 7 days of history, medical history and allergies.
// Run: npm run seed   (this WIPES the database named in MONGODB_URI)
import 'dotenv/config';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { config, encrypt, audit } from './lib/core.js';
import { User, CareLink, Medication, DoseEvent, Allergy, MedicalRecord } from './models/index.js';
import { scheduleFor, regenerateDoses } from './lib/doses.js';
import { localDate, addDays, localToUtc } from './lib/time.js';

await mongoose.connect(config.mongoUrl);
await mongoose.connection.db.dropDatabase();
for (const m of Object.values(mongoose.models)) await m.syncIndexes();

const hash = await bcrypt.hash('demo1234', 11);
const routine = { wake: '06:30', breakfast: '08:00', lunch: '13:00', dinner: '20:00', sleep: '21:30' };

const kamla = await User.create({ name: 'Kamla Devi', email: 'elder@demo.in', passwordHash: hash, role: 'elder', age: 72, phone: '98xxxxxx01', routine, conditions: encrypt('High blood pressure, type 2 diabetes'), allergies: ['sulfa'], doctor: { name: 'Dr. A. Mehta', phone: '98xxxxxx10' }, emergencyContact: { name: 'Rahul Sharma', phone: '98xxxxxx02' } });
const ramesh = await User.create({ name: 'Ramesh Kumar', email: 'elder2@demo.in', passwordHash: hash, role: 'elder', age: 78, routine: { ...routine, breakfast: '08:30', dinner: '20:30', sleep: '22:00' }, conditions: encrypt('Heart condition, diabetes') });
const rahul = await User.create({ name: 'Rahul Sharma', email: 'caregiver@demo.in', passwordHash: hash, role: 'caregiver', phone: '98xxxxxx02' });
await CareLink.create({ elderId: kamla._id, caregiverId: rahul._id, role: 'caregiver', canEdit: true, alertOrder: 1 });
await CareLink.create({ elderId: ramesh._id, caregiverId: rahul._id, role: 'caregiver', canEdit: true, alertOrder: 2 });
const mehta = await User.create({ name: 'Dr. Anita Mehta', email: 'doctor@demo.in', passwordHash: hash, role: 'doctor', phone: '98xxxxxx10' });
await CareLink.create({ elderId: kamla._id, caregiverId: mehta._id, role: 'doctor', canEdit: true, alertOrder: 9 });
await CareLink.create({ elderId: ramesh._id, caregiverId: mehta._id, role: 'doctor', canEdit: true, alertOrder: 9 });

// Allergies (the profile word list mirrors the active ones, for the caution checks)
await Allergy.create({ elderId: kamla._id, medicine: 'Sulfa drugs', ingredient: 'sulfamethoxazole', reaction: 'Skin rash and itching all over the body', severity: 'severe', identifiedOn: '2019-03-12', notes: encrypt('Reacted to Septran given for a urine infection. Rash settled in 4 days.'), createdBy: kamla._id });
kamla.allergies = ['sulfa drugs', 'sulfamethoxazole']; await kamla.save();
await Allergy.create({ elderId: ramesh._id, medicine: 'Penicillin', ingredient: 'amoxicillin', reaction: 'Swelling of face and difficulty breathing (anaphylaxis)', severity: 'life-threatening', identifiedOn: '2011-07-02', notes: encrypt('Needed emergency treatment. Carries an allergy card.'), createdBy: ramesh._id });
ramesh.allergies = ['penicillin', 'amoxicillin']; await ramesh.save();

// Hospital visits and records (text fields are encrypted, like the real ones)
const rec = (elder, r) => MedicalRecord.create({ ...r, reason: encrypt(r.reason || ''), diagnosis: encrypt(r.diagnosis || ''), treatment: encrypt(r.treatment || ''), notes: encrypt(r.notes || ''), elderId: elder._id, createdBy: elder._id });
await rec(kamla, { type: 'visit', hospital: 'City Care Hospital', doctorName: 'Dr. A. Mehta', visitDate: '2025-09-18', reason: 'Routine diabetes and BP review', diagnosis: 'Type 2 diabetes, controlled. Hypertension.', treatment: 'Continued current medicines. Diet advice.', medicines: ['Metformin 500 mg', 'Telmisartan 40 mg'], notes: 'HbA1c 6.9%. Review in 3 months.' });
await rec(kamla, { type: 'lab_report', hospital: 'Sunrise Diagnostics', visitDate: '2025-09-15', reason: 'Quarterly blood tests', diagnosis: 'HbA1c 6.9%, LDL 118 mg/dL', notes: 'Fasting sample.' });
await rec(kamla, { type: 'discharge_summary', hospital: 'City Care Hospital', doctorName: 'Dr. R. Iyer', visitDate: '2024-02-06', reason: 'Severe acidity and vomiting', diagnosis: 'Acute gastritis', treatment: 'IV fluids for 2 days, started Pantoprazole', medicines: ['Pantoprazole 40 mg'], notes: 'Admitted 2 days.' });
await rec(ramesh, { type: 'visit', hospital: 'Heart Care Institute', doctorName: 'Dr. S. Rao', visitDate: '2025-06-10', reason: 'Chest discomfort on walking', diagnosis: 'Stable angina', treatment: 'Started Metoprolol and Ecosprin. Advised stress test.', medicines: ['Metoprolol 25 mg', 'Ecosprin 75 mg'] });
await rec(ramesh, { type: 'diagnostic_report', hospital: 'Heart Care Institute', visitDate: '2025-06-14', reason: 'Treadmill stress test', diagnosis: 'Mildly positive for exercise-induced ischaemia' });

const kamlaMeds = [
  { name: 'Pantoprazole', strength: '40 mg', frequency: 'OD', foodRule: 'before', onHand: 9, condition: 'Stomach' },
  { name: 'Metformin', strength: '500 mg', frequency: '1-0-1', foodRule: 'after', onHand: 26, condition: 'Diabetes' },
  { name: 'Glimepiride', strength: '1 mg', frequency: 'OD', foodRule: 'with', onHand: 6, condition: 'Diabetes' },
  { name: 'Telmisartan', strength: '40 mg', frequency: 'OD', foodRule: 'any', onHand: 21, condition: 'Blood pressure' },
  { name: 'Amlodipine', strength: '5 mg', frequency: 'OD', foodRule: 'any', onHand: 30, condition: 'Blood pressure' },
  { name: 'Atorvastatin', strength: '10 mg', frequency: 'HS', foodRule: 'bedtime', onHand: 45, condition: 'Cholesterol' },
];
const rameshMeds = [
  { name: 'Lantus', strength: '10 units', frequency: 'OD', foodRule: 'with', onHand: 20, critical: true, condition: 'Diabetes' },
  { name: 'Metoprolol', strength: '25 mg', frequency: 'BD', foodRule: 'after', onHand: 12, condition: 'Heart' },
  { name: 'Ecosprin', strength: '75 mg', frequency: 'OD', foodRule: 'after', onHand: 40, condition: 'Heart' },
  { name: 'Brufen', strength: '400 mg', frequency: 'SOS', foodRule: 'after', onHand: 10, condition: 'Pain' },
];
for (const m of kamlaMeds) await Medication.create({ ...m, elderId: kamla._id });
for (const m of rameshMeds) await Medication.create({ ...m, elderId: ramesh._id });

// deterministic "random"
let seed = 42;
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2 ** 31; return seed / 2 ** 31; };

async function history(elder, persona) {
  const tz = elder.timezone;
  const { moments } = await scheduleFor(elder);
  const today = localDate(new Date(), tz);
  const now = Date.now();
  for (let back = 7; back >= 0; back--) {
    const day = addDays(today, -back);
    for (const mo of moments) {
      const dueAt = localToUtc(day, mo.time, tz);
      if (+dueAt > now - 5 * 60000) continue; // future handled by regenerateDoses
      // persona decides how this moment went
      let delay; let missed = false;
      if (persona === 'steady') { delay = Math.round((rnd() - 0.4) * 10); missed = rnd() < 0.03; }
      else { delay = Math.round(rnd() * 70) - 5; missed = rnd() < 0.18 || (back <= 1 && rnd() < 0.6); }
      for (const d of mo.doses) {
        await DoseEvent.create({
          elderId: elder._id, medicationId: d.medicationId, medName: d.name, strength: d.strength, foodRule: d.foodRule,
          critical: d.critical, momentKey: mo.key, momentLabel: mo.label, localDate: day, localTime: mo.time, dueAt,
          status: missed ? 'missed' : 'taken', takenAt: missed ? undefined : new Date(+dueAt + delay * 60000),
          ladderLevel: missed ? 3 : 0, source: 'seed',
        });
      }
    }
  }
  await regenerateDoses(elder, 3);
}
await history(kamla, 'steady');
await history(ramesh, 'risky');
await audit(kamla._id, rahul, 'care.linked', { caregiver: rahul.name, role: 'caregiver' });
await audit(ramesh._id, rahul, 'care.linked', { caregiver: rahul.name, role: 'caregiver' });
await audit(kamla._id, mehta, 'care.linked', { caregiver: mehta.name, role: 'doctor' });
await audit(ramesh._id, mehta, 'care.linked', { caregiver: mehta.name, role: 'doctor' });

console.log(`Seeded.
  Elder:     elder@demo.in / demo1234   (Kamla Devi, 6 medicines, 7 doses -> 4 moments)
  Elder 2:   elder2@demo.in / demo1234  (Ramesh Kumar, at-risk history, insulin = critical)
  Caregiver: caregiver@demo.in / demo1234 (Rahul Sharma, linked to both)
  Doctor:    doctor@demo.in / demo1234    (Dr. Anita Mehta, can see both medical histories)`);
await mongoose.disconnect();
