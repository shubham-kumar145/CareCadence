import mongoose from 'mongoose';
const { Schema, model, Types } = mongoose;
// TTL indexes clean up old rows automatically (skipped on test stand-ins without TTL support).
const ttl = process.env.NO_TTL === '1' ? { index: true } : { index: { expires: 0 } };
const ref = (name) => ({ type: Schema.Types.ObjectId, ref: name });

// ---------- Users (elder / caregiver / doctor) ----------
const RoutineSchema = new Schema({
  wake: { type: String, default: '06:30' },
  breakfast: { type: String, default: '08:00' },
  lunch: { type: String, default: '13:00' },
  dinner: { type: String, default: '20:00' },
  sleep: { type: String, default: '21:30' },
}, { _id: false });

const UserSchema = new Schema({
  name: { type: String, required: true, trim: true },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  phone: String,
  passwordHash: { type: String, required: true },
  role: { type: String, enum: ['elder', 'caregiver', 'doctor'], required: true },
  age: Number,
  timezone: { type: String, default: 'Asia/Kolkata' },
  routine: { type: RoutineSchema, default: () => ({}) },
  conditions: { type: String, default: '' }, // encrypted text
  allergies: { type: [String], default: [] },
  doctor: { name: String, phone: String },
  emergencyContact: { name: String, phone: String },
  linkCode: String,
  linkCodeExpires: Date,
}, { timestamps: true });

// ---------- Care circle ----------
const CareLinkSchema = new Schema({
  elderId: { ...ref('User'), required: true, index: true },
  caregiverId: { ...ref('User'), required: true, index: true },
  role: { type: String, enum: ['caregiver', 'viewer', 'doctor'], default: 'caregiver' },
  canEdit: { type: Boolean, default: true },
  alertOrder: { type: Number, default: 1 },
}, { timestamps: true });
CareLinkSchema.index({ elderId: 1, caregiverId: 1 }, { unique: true });

// ---------- Devices + lock ----------
const DeviceSchema = new Schema({
  userId: { ...ref('User'), required: true, index: true },
  platform: String,
  pushToken: String,
  lockSecretHash: String, // biometric-protected secret from the phone
  lastSeen: Date,
}, { timestamps: true });

const LockProofSchema = new Schema({
  token: { type: String, unique: true },
  userId: ref('User'),
  method: String,
  usedAt: Date,
  expiresAt: { type: Date, ...ttl },
});

const RefreshTokenSchema = new Schema({
  userId: ref('User'),
  tokenHash: { type: String, index: true },
  expiresAt: { type: Date, ...ttl },
});

// ---------- Medicines + doses ----------
const MedicationSchema = new Schema({
  elderId: { ...ref('User'), required: true, index: true },
  name: { type: String, required: true, trim: true },
  strength: { type: String, default: '' },
  frequency: { type: String, default: 'OD' },
  foodRule: { type: String, enum: ['before', 'with', 'after', 'empty', 'bedtime', 'any'], default: 'any' },
  critical: { type: Boolean, default: false },
  times: { type: Map, of: String, default: {} }, // approved fixed times per slot
  onHand: { type: Number, default: 30 },
  leadDays: { type: Number, default: 2 },
  safetyDays: { type: Number, default: 3 },
  condition: { type: String, default: '' },
  notes: { type: String, default: '' },
  active: { type: Boolean, default: true },
  lastRefillAlert: String,
}, { timestamps: true });

const DoseEventSchema = new Schema({
  elderId: { ...ref('User'), required: true, index: true },
  medicationId: { ...ref('Medication'), required: true },
  medName: String,
  strength: String,
  foodRule: String,
  critical: Boolean,
  momentKey: String,
  momentLabel: String,
  localDate: String,
  localTime: String,
  dueAt: { type: Date, required: true, index: true },
  status: { type: String, enum: ['due', 'snoozed', 'taken', 'missed', 'skipped'], default: 'due', index: true },
  takenAt: Date,
  snoozedUntil: Date,
  ladderLevel: { type: Number, default: 0 }, // 0 reminder, 1 nudge, 2 caregiver alerted, 3 missed
  lateCorrected: { type: Boolean, default: false },
  source: String,
}, { timestamps: true });
DoseEventSchema.index({ medicationId: 1, dueAt: 1 }, { unique: true });

// ---------- Agent + trust ----------
const AgentRunSchema = new Schema({
  elderId: { ...ref('User'), required: true, index: true },
  createdBy: ref('User'),
  request: String,
  channel: { type: String, default: 'text' },
  intent: String,
  status: { type: String, enum: ['pending', 'approved', 'rejected', 'refused', 'answered'], default: 'pending' },
  steps: [{ name: String, detail: Schema.Types.Mixed, at: Date }],
  toolCalls: [{ tool: String, ms: Number }],
  proposal: Schema.Types.Mixed,
  actions: [{ type: { type: String }, data: Schema.Types.Mixed }],
  summary: String,
  wordingBy: String, // 'gemini' | 'rules'
  decidedBy: ref('User'),
  decidedAt: Date,
}, { timestamps: true });

const AuditSchema = new Schema({
  seq: { type: Number, unique: true },
  elderId: { type: Schema.Types.ObjectId, index: true },
  actorId: Schema.Types.ObjectId,
  actorName: String,
  action: String,
  data: Schema.Types.Mixed,
  at: Date,
  prevHash: String,
  hash: String,
});

// ---------- Medical history ----------
// Allergies are never deleted: they can only be marked "resolved", and they stay visible.
const AllergySchema = new Schema({
  elderId: { ...ref('User'), required: true, index: true },
  medicine: { type: String, required: true, trim: true },
  ingredient: { type: String, default: '', trim: true },
  reaction: { type: String, default: '' },
  severity: { type: String, enum: ['mild', 'moderate', 'severe', 'life-threatening', 'unknown'], default: 'unknown' },
  identifiedOn: String, // YYYY-MM-DD
  notes: { type: String, default: '' }, // encrypted
  status: { type: String, enum: ['active', 'resolved'], default: 'active' },
  createdBy: ref('User'),
  updatedBy: ref('User'),
}, { timestamps: true });

export const RECORD_TYPES = ['visit', 'prescription', 'lab_report', 'diagnostic_report', 'discharge_summary', 'receipt', 'other'];
const RecordFileSchema = new Schema({
  fileId: Schema.Types.ObjectId, // GridFS id (bytes are AES-256-GCM encrypted)
  name: String,
  mime: String,
  size: Number,
  uploadedBy: ref('User'),
  uploadedAt: Date,
});
const MedicalRecordSchema = new Schema({
  elderId: { ...ref('User'), required: true, index: true },
  type: { type: String, enum: RECORD_TYPES, default: 'visit' },
  title: { type: String, default: '' },
  hospital: { type: String, default: '', trim: true },
  doctorName: { type: String, default: '', trim: true },
  visitDate: { type: String, required: true }, // YYYY-MM-DD
  // clinical text is encrypted at rest
  reason: { type: String, default: '' },
  diagnosis: { type: String, default: '' },
  treatment: { type: String, default: '' },
  notes: { type: String, default: '' },
  medicines: { type: [String], default: [] },
  files: { type: [RecordFileSchema], default: [] },
  createdBy: ref('User'),
  updatedBy: ref('User'),
}, { timestamps: true });
MedicalRecordSchema.index({ elderId: 1, visitDate: -1 });

const NotificationSchema = new Schema({
  userId: { ...ref('User'), index: true },
  elderId: ref('User'),
  type: String,
  title: String,
  body: String,
  read: { type: Boolean, default: false },
}, { timestamps: true });

const ProcessedActionSchema = new Schema({
  clientId: { type: String, unique: true },
  result: Schema.Types.Mixed,
}, { timestamps: true });

export const User = model('User', UserSchema);
export const CareLink = model('CareLink', CareLinkSchema);
export const Device = model('Device', DeviceSchema);
export const LockProof = model('LockProof', LockProofSchema);
export const RefreshToken = model('RefreshToken', RefreshTokenSchema);
export const Medication = model('Medication', MedicationSchema);
export const DoseEvent = model('DoseEvent', DoseEventSchema);
export const AgentRun = model('AgentRun', AgentRunSchema);
export const Audit = model('Audit', AuditSchema);
export const Notification = model('Notification', NotificationSchema);
export const Allergy = model('Allergy', AllergySchema);
export const MedicalRecord = model('MedicalRecord', MedicalRecordSchema);
export const ProcessedAction = model('ProcessedAction', ProcessedActionSchema);
export { Types };
