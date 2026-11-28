// Medical history: allergies, hospital visits, records and documents.
// Access: the patient, their caregivers, and doctors the patient linked (viewers read only).
// Every view of someone else's history, every upload, edit and delete is written to the audit log.
import express, { Router } from 'express';
import { z } from 'zod';
import { Medication, Allergy, MedicalRecord, RECORD_TYPES } from '../models/index.js';
import { wrap, validate, HttpError, auth, resolveElder, consumeLockProof, audit, encrypt, decrypt, notify, caregiversOf, publicUser } from '../lib/core.js';
import { matchAllergies } from '../engine/allergies.js';
import { sniffType, cleanName, storeFile, readFile, deleteFile, MAX_FILE_BYTES, MAX_FILES_PER_RECORD } from '../lib/files.js';
import { lookup } from '../data/rulebook.js';

const r = Router();
r.use((req, res, next) => (req.user ? next() : auth(req, res, next)));

const isSelf = (req, elder) => String(req.user._id) === String(elder._id);
const SEVERITY_RANK = { 'life-threatening': 0, severe: 1, moderate: 2, unknown: 3, mild: 4 };
const DateZ = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2024-05-31');

// ---------------- allergies ----------------

/** Older accounts kept allergies as plain words on the profile. Turn each into a full allergy record once. */
async function migrateLegacy(elder) {
  if (!elder.allergies?.length) return;
  const existing = await Allergy.find({ elderId: elder._id }).lean();
  const known = new Set(existing.flatMap((a) => [a.medicine, a.ingredient]).filter(Boolean).map((s) => s.toLowerCase()));
  for (const word of elder.allergies) {
    const w = String(word).trim();
    if (!w || known.has(w.toLowerCase())) continue;
    await Allergy.create({ elderId: elder._id, medicine: w[0].toUpperCase() + w.slice(1), severity: 'unknown', notes: encrypt('Moved from the allergy list in the profile.'), createdBy: elder._id });
    known.add(w.toLowerCase());
  }
}

/** Keep the short word list on the profile in step, because the caution checks read it. */
async function syncProfileList(elder) {
  const active = await Allergy.find({ elderId: elder._id, status: 'active' }).lean();
  elder.allergies = [...new Set(active.flatMap((a) => [a.medicine, a.ingredient]).filter(Boolean).map((s) => s.toLowerCase()))].slice(0, 30);
  await elder.save();
}

/** Words typed into the old profile field (and the phone app): add any that are new. Never removes. */
export async function addAllergyWords(elder, words, actor) {
  const before = await Allergy.countDocuments({ elderId: elder._id });
  elder.allergies = [...new Set([...(elder.allergies || []), ...words.map((w) => String(w).trim()).filter(Boolean)])];
  await migrateLegacy(elder);
  const added = (await Allergy.countDocuments({ elderId: elder._id })) - before;
  if (added > 0) await audit(elder._id, actor, 'allergy.added', { from: 'profile list', count: added });
  await syncProfileList(elder);
}

export async function allergiesOf(elder) {
  await migrateLegacy(elder);
  const list = await Allergy.find({ elderId: elder._id }).populate('createdBy updatedBy', 'name role').lean();
  return list.sort((a, b) => (a.status === b.status ? 0 : a.status === 'active' ? -1 : 1) || (SEVERITY_RANK[a.severity] ?? 5) - (SEVERITY_RANK[b.severity] ?? 5));
}

const allergyView = (a) => ({
  id: String(a._id), medicine: a.medicine, ingredient: a.ingredient || lookup(a.medicine)?.ingredient || '', reaction: a.reaction, severity: a.severity,
  identifiedOn: a.identifiedOn || null, notes: decrypt(a.notes), status: a.status, createdAt: a.createdAt, updatedAt: a.updatedAt,
  createdBy: a.createdBy ? { name: a.createdBy.name, role: a.createdBy.role } : null, updatedBy: a.updatedBy ? { name: a.updatedBy.name, role: a.updatedBy.role } : null,
});

/** Every allergy a medicine matches (active and resolved: a resolved allergy is still worth a look). */
export async function allergyMatchesFor(elder, medicineName) {
  const list = await allergiesOf(elder);
  return matchAllergies(medicineName, list).map((a) => ({ id: String(a._id), medicine: a.medicine, severity: a.severity, reaction: a.reaction, status: a.status, why: a.why }));
}

/**
 * Called when anything is prescribed or recorded. Never silent: a match with no written override is a 409.
 * dryRun: only check (no log, no alert) — used before the lock check so a warning never costs a second prompt.
 */
export async function guardPrescription({ req, elder, names, override, context, dryRun = false }) {
  const all = [];
  for (const n of names.filter(Boolean)) for (const m of await allergyMatchesFor(elder, n)) all.push({ ...m, prescribed: n });
  if (!all.length) return [];
  if (!override) {
    throw new HttpError(409, `Allergy alert: ${[...new Set(all.map((m) => m.prescribed))].join(', ')} matches a recorded allergy`, { allergy: true, matches: all });
  }
  if (dryRun) return all;
  await audit(elder._id, req.user, 'allergy.warning_overridden', { context, medicines: [...new Set(all.map((m) => m.prescribed))], allergies: [...new Set(all.map((m) => m.medicine))], reason: override.reason });
  const people = [elder._id, ...(await caregiversOf(elder._id))].filter((id) => String(id) !== String(req.user._id));
  await notify(people, { elderId: elder._id, type: 'caregiver_alert', title: 'Allergy warning was overridden', body: `${req.user.name} recorded ${[...new Set(all.map((m) => m.prescribed))].join(', ')} despite the allergy to ${[...new Set(all.map((m) => m.medicine))].join(', ')}. Reason: ${override.reason}` });
  return all;
}
export const OverrideZ = z.object({ reason: z.string().trim().min(5, 'Please write why (at least 5 letters)').max(300) });

const AllergyZ = z.object({
  medicine: z.string().trim().min(2).max(80), ingredient: z.string().trim().max(80).optional().default(''),
  reaction: z.string().trim().max(200).optional().default(''), severity: z.enum(['mild', 'moderate', 'severe', 'life-threatening', 'unknown']).default('unknown'),
  identifiedOn: DateZ.optional().or(z.literal('')), notes: z.string().max(1000).optional().default(''),
  elderId: z.string().optional(),
});

r.get('/allergies', wrap(async (req, res) => {
  const elder = await resolveElder(req);
  res.json({ allergies: (await allergiesOf(elder)).map(allergyView) });
}));

r.get('/allergies/check', wrap(async (req, res) => {
  const elder = await resolveElder(req);
  const { medicine } = validate(z.object({ medicine: z.string().max(120).default('') }), req.query);
  res.json({ matches: medicine.trim().length >= 3 ? await allergyMatchesFor(elder, medicine) : [] });
}));

/** Adding an allergy only makes things safer, so it needs no lock. */
r.post('/allergies', wrap(async (req, res) => {
  const elder = await resolveElder(req, { edit: true });
  const b = validate(AllergyZ, req.body);
  await migrateLegacy(elder);
  const a = await Allergy.create({ ...b, identifiedOn: b.identifiedOn || undefined, notes: encrypt(b.notes), elderId: elder._id, createdBy: req.user._id, updatedBy: req.user._id });
  await syncProfileList(elder);
  await audit(elder._id, req.user, 'allergy.added', { medicine: a.medicine, severity: a.severity, reaction: a.reaction });
  const people = [elder._id, ...(await caregiversOf(elder._id))].filter((id) => String(id) !== String(req.user._id));
  await notify(people, { elderId: elder._id, type: 'info', title: 'Allergy added', body: `${req.user.name} recorded an allergy to ${a.medicine}${a.severity !== 'unknown' ? ` (${a.severity})` : ''}.` });
  // Already taking a medicine that matches? Say so now.
  const meds = await Medication.find({ elderId: elder._id, active: true });
  const clashes = meds.filter((m) => matchAllergies(m.name, [a.toObject()]).length).map((m) => `${m.name} ${m.strength}`.trim());
  res.status(201).json({ allergy: allergyView(await a.populate('createdBy updatedBy', 'name role')), currentMedicineClashes: clashes });
}));

/** Editing or resolving an allergy can make things less safe, so it needs the lock. It is never deleted. */
r.put('/allergies/:id', wrap(async (req, res) => {
  const elder = await resolveElder(req, { edit: true });
  await consumeLockProof(req);
  const a = await Allergy.findOne({ _id: req.params.id, elderId: elder._id });
  if (!a) throw new HttpError(404, 'Allergy not found');
  const b = validate(AllergyZ.partial().extend({ status: z.enum(['active', 'resolved']).optional() }), req.body);
  const before = { medicine: a.medicine, severity: a.severity, status: a.status };
  for (const k of ['medicine', 'ingredient', 'reaction', 'severity', 'status']) if (b[k] !== undefined) a[k] = b[k];
  if (b.identifiedOn !== undefined) a.identifiedOn = b.identifiedOn || undefined;
  if (b.notes !== undefined) a.notes = encrypt(b.notes);
  a.updatedBy = req.user._id;
  await a.save();
  await syncProfileList(elder);
  await audit(elder._id, req.user, a.status === 'resolved' && before.status === 'active' ? 'allergy.resolved' : 'allergy.updated', { before, after: { medicine: a.medicine, severity: a.severity, status: a.status } });
  res.json({ allergy: allergyView(await a.populate('createdBy updatedBy', 'name role')) });
}));

// ---------------- records ----------------

const RecordZ = z.object({
  type: z.enum(RECORD_TYPES).default('visit'), title: z.string().trim().max(120).optional().default(''),
  hospital: z.string().trim().max(120).optional().default(''), doctorName: z.string().trim().max(80).optional().default(''),
  visitDate: DateZ, reason: z.string().max(1000).optional().default(''), diagnosis: z.string().max(1000).optional().default(''),
  treatment: z.string().max(2000).optional().default(''), notes: z.string().max(3000).optional().default(''),
  medicines: z.array(z.string().trim().min(1).max(120)).max(40).optional().default([]),
  allergyOverride: OverrideZ.optional(), elderId: z.string().optional(),
});
const ENC = ['reason', 'diagnosis', 'treatment', 'notes'];

const recordView = (rec) => ({
  id: String(rec._id), type: rec.type, title: rec.title, hospital: rec.hospital, doctorName: rec.doctorName, visitDate: rec.visitDate,
  reason: decrypt(rec.reason), diagnosis: decrypt(rec.diagnosis), treatment: decrypt(rec.treatment), notes: decrypt(rec.notes),
  medicines: rec.medicines, createdAt: rec.createdAt, updatedAt: rec.updatedAt,
  createdBy: rec.createdBy?.name ? { name: rec.createdBy.name, role: rec.createdBy.role } : null,
  files: (rec.files || []).map((f) => ({ id: String(f._id), name: f.name, mime: f.mime, size: f.size, uploadedAt: f.uploadedAt })),
});

async function findRecord(req, edit = false) {
  const elder = await resolveElder(req, { edit });
  const rec = await MedicalRecord.findOne({ _id: req.params.id, elderId: elder._id }).populate('createdBy', 'name role');
  if (!rec) throw new HttpError(404, 'Record not found');
  return { elder, rec };
}

r.get('/records', wrap(async (req, res) => {
  const elder = await resolveElder(req);
  const f = validate(z.object({
    q: z.string().max(100).optional(), hospital: z.string().max(120).optional(), type: z.enum(RECORD_TYPES).optional().or(z.literal('')),
    from: DateZ.optional().or(z.literal('')), to: DateZ.optional().or(z.literal('')), diagnosis: z.string().max(100).optional(), medicine: z.string().max(100).optional(),
    elderId: z.string().optional(),
  }), req.query);
  const all = (await MedicalRecord.find({ elderId: elder._id }).sort({ visitDate: -1, createdAt: -1 }).populate('createdBy', 'name role')).map(recordView);
  const has = (v, s) => String(v || '').toLowerCase().includes(String(s).trim().toLowerCase());
  const list = all.filter((x) =>
    (!f.type || x.type === f.type)
    && (!f.hospital || x.hospital.toLowerCase() === f.hospital.toLowerCase())
    && (!f.from || x.visitDate >= f.from) && (!f.to || x.visitDate <= f.to)
    && (!f.diagnosis?.trim() || has(x.diagnosis, f.diagnosis))
    && (!f.medicine?.trim() || x.medicines.some((m) => has(m, f.medicine)))
    && (!f.q?.trim() || [x.title, x.hospital, x.doctorName, x.reason, x.diagnosis, x.treatment, x.notes, ...x.medicines, ...x.files.map((y) => y.name)].some((v) => has(v, f.q))));
  const hospitals = [...new Set(all.map((x) => x.hospital).filter(Boolean))].sort();
  const types = Object.fromEntries(RECORD_TYPES.map((t) => [t, all.filter((x) => x.type === t).length]));
  res.json({ records: list, total: all.length, facets: { hospitals, types } });
}));

r.get('/records/:id', wrap(async (req, res) => {
  const { elder, rec } = await findRecord(req);
  if (!isSelf(req, elder)) await audit(elder._id, req.user, 'record.viewed', { record: String(rec._id), type: rec.type, visitDate: rec.visitDate });
  res.json({ record: recordView(rec) });
}));

r.post('/records', wrap(async (req, res) => {
  const elder = await resolveElder(req, { edit: true });
  const b = validate(RecordZ, req.body);
  const overridden = await guardPrescription({ req, elder, names: b.medicines, override: b.allergyOverride, context: 'medical record' });
  const data = { ...b }; delete data.allergyOverride; delete data.elderId;
  for (const k of ENC) data[k] = encrypt(data[k]);
  const rec = await MedicalRecord.create({ ...data, elderId: elder._id, createdBy: req.user._id, updatedBy: req.user._id });
  await audit(elder._id, req.user, 'record.created', { record: String(rec._id), type: rec.type, visitDate: rec.visitDate, hospital: rec.hospital, allergyOverride: overridden.length > 0 });
  res.status(201).json({ record: recordView(await rec.populate('createdBy', 'name role')) });
}));

r.put('/records/:id', wrap(async (req, res) => {
  const { elder, rec } = await findRecord(req, true);
  const b = validate(RecordZ.partial(), req.body);
  if (b.medicines) {
    const added = b.medicines.filter((m) => !rec.medicines.some((x) => x.toLowerCase() === m.toLowerCase()));
    await guardPrescription({ req, elder, names: added, override: b.allergyOverride, context: 'medical record' });
  }
  const changed = [];
  for (const k of ['type', 'title', 'hospital', 'doctorName', 'visitDate', 'medicines']) if (b[k] !== undefined) { rec[k] = b[k]; changed.push(k); }
  for (const k of ENC) if (b[k] !== undefined) { rec[k] = encrypt(b[k]); changed.push(k); }
  rec.updatedBy = req.user._id;
  await rec.save();
  await audit(elder._id, req.user, 'record.updated', { record: String(rec._id), fields: changed });
  res.json({ record: recordView(rec) });
}));

r.delete('/records/:id', wrap(async (req, res) => {
  const { elder, rec } = await findRecord(req, true);
  await consumeLockProof(req);
  for (const f of rec.files) await deleteFile(f.fileId);
  await rec.deleteOne();
  await audit(elder._id, req.user, 'record.deleted', { record: String(rec._id), type: rec.type, visitDate: rec.visitDate, hospital: rec.hospital, files: rec.files.length });
  res.json({ ok: true });
}));

// ---------------- documents ----------------

// Raw upload (no multipart library needed). Size is checked before the body is read.
const sizeGate = (req, _res, next) => {
  const n = Number(req.headers['content-length'] || 0);
  if (n > MAX_FILE_BYTES) return next(new HttpError(413, 'This file is too large. The limit is 10 MB.'));
  if (!n) return next(new HttpError(400, 'The file is empty.'));
  next();
};
r.post('/records/:id/files', sizeGate, express.raw({ type: () => true, limit: MAX_FILE_BYTES }), wrap(async (req, res) => {
  const { elder, rec } = await findRecord(req, true);
  if (rec.files.length >= MAX_FILES_PER_RECORD) throw new HttpError(400, `A record can hold up to ${MAX_FILES_PER_RECORD} files.`);
  const buf = req.body;
  if (!Buffer.isBuffer(buf) || !buf.length) throw new HttpError(400, 'The file is empty.');
  const kind = sniffType(buf);
  if (!kind) throw new HttpError(415, 'Please upload a PDF, JPG, PNG or WebP file.');
  const name = cleanName(req.query.name, kind.ext);
  const fileId = await storeFile(buf, { elderId: String(elder._id), recordId: String(rec._id), mime: kind.mime, name });
  rec.files.push({ fileId, name, mime: kind.mime, size: buf.length, uploadedBy: req.user._id, uploadedAt: new Date() });
  await rec.save();
  await audit(elder._id, req.user, 'file.uploaded', { record: String(rec._id), file: name, size: buf.length, type: kind.mime });
  res.status(201).json({ record: recordView(rec) });
}));

r.get('/records/:id/files/:fileId', wrap(async (req, res) => {
  const { elder, rec } = await findRecord(req);
  const f = rec.files.id(req.params.fileId);
  if (!f) throw new HttpError(404, 'File not found');
  const { buf, mime } = await readFile(f.fileId, elder._id);
  const download = req.query.download === '1';
  await audit(elder._id, req.user, download ? 'file.downloaded' : 'file.viewed', { record: String(rec._id), file: f.name });
  res.set({
    'Content-Type': mime,
    'Content-Disposition': `${download ? 'attachment' : 'inline'}; filename="${f.name.replace(/"/g, '')}"`,
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; img-src 'self' data: blob:; style-src 'unsafe-inline'; sandbox",
  });
  res.send(buf);
}));

r.delete('/records/:id/files/:fileId', wrap(async (req, res) => {
  const { elder, rec } = await findRecord(req, true);
  await consumeLockProof(req);
  const f = rec.files.id(req.params.fileId);
  if (!f) throw new HttpError(404, 'File not found');
  await deleteFile(f.fileId);
  f.deleteOne();
  await rec.save();
  await audit(elder._id, req.user, 'file.deleted', { record: String(rec._id), file: f.name });
  res.json({ record: recordView(rec) });
}));

// ---------------- the whole medical profile ----------------

r.get('/medical-profile', wrap(async (req, res) => {
  const elder = await resolveElder(req);
  const [allergies, meds, records] = await Promise.all([
    allergiesOf(elder),
    Medication.find({ elderId: elder._id }).sort({ updatedAt: -1 }).lean(),
    MedicalRecord.find({ elderId: elder._id }).sort({ visitDate: -1, createdAt: -1 }).populate('createdBy', 'name role'),
  ]);
  const recs = records.map(recordView);
  const hospitals = Object.values(recs.reduce((acc, x) => {
    if (!x.hospital) return acc;
    const k = x.hospital.toLowerCase();
    acc[k] ||= { name: x.hospital, visits: 0, lastVisit: x.visitDate, doctors: new Set() };
    acc[k].visits++;
    if (x.doctorName) acc[k].doctors.add(x.doctorName);
    if (x.visitDate > acc[k].lastVisit) acc[k].lastVisit = x.visitDate;
    return acc;
  }, {})).map((h) => ({ ...h, doctors: [...h.doctors] })).sort((a, b) => b.lastVisit.localeCompare(a.lastVisit));
  const medLine = (m) => ({ id: String(m._id), name: m.name, strength: m.strength, frequency: m.frequency, condition: m.condition || lookup(m.name)?.group || '', since: m.createdAt, stoppedAt: m.active ? null : m.updatedAt });
  if (!isSelf(req, elder)) await audit(elder._id, req.user, 'history.viewed', { by: req.user.role });
  const p = publicUser(elder);
  res.json({
    patient: { id: p.id, name: p.name, age: p.age, phone: p.phone, email: p.email, conditions: p.conditions, doctor: p.doctor, emergencyContact: p.emergencyContact },
    allergies: allergies.map(allergyView),
    medicines: { current: meds.filter((m) => m.active).map(medLine), past: meds.filter((m) => !m.active).map(medLine) },
    diagnoses: recs.filter((x) => x.diagnosis).map((x) => ({ text: x.diagnosis, date: x.visitDate, hospital: x.hospital, recordId: x.id })),
    treatments: recs.filter((x) => x.treatment).map((x) => ({ text: x.treatment, date: x.visitDate, hospital: x.hospital, recordId: x.id })),
    hospitals,
    recent: recs.slice(0, 5),
    counts: { records: recs.length, documents: recs.reduce((n, x) => n + x.files.length, 0), hospitals: hospitals.length, activeAllergies: allergies.filter((a) => a.status === 'active').length },
    viewer: { role: isSelf(req, elder) ? 'patient' : req.user.role },
  });
}));

export default r;
