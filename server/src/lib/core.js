import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { User, CareLink, LockProof, Audit, Notification, Device } from '../models/index.js';

// ---------- config ----------
export const config = {
  port: Number(process.env.PORT || 4000),
  mongoUrl: process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/carecadence',
  jwtSecret: process.env.JWT_SECRET || 'dev-only-change-me',
  encKey: crypto.createHash('sha256').update(process.env.ENCRYPTION_KEY || 'dev-only-encryption-key').digest(),
  geminiKey: process.env.GEMINI_API_KEY || '',
  geminiModel: process.env.GEMINI_MODEL || 'gemini-2.5-flash',
  // Fallback AI (Groq) when Gemini is busy or fails
  groqKey: process.env.GROQ_API_KEY || '',
  groqTextModel: process.env.GROQ_TEXT_MODEL || 'openai/gpt-oss-20b',
  groqVisionModel: process.env.GROQ_VISION_MODEL || 'qwen/qwen3.8-27b',
  groqSpeechModel: process.env.GROQ_SPEECH_MODEL || 'whisper-large-v3-turbo',
  demoFast: process.env.DEMO_FAST === '1', // ladder in minutes instead of 15/45/120
  corsOrigins: (process.env.CORS_ORIGINS || '*').split(',').map((s) => s.trim()),
};
if (process.env.NODE_ENV === 'production' && config.jwtSecret === 'dev-only-change-me') {
  throw new Error('Set JWT_SECRET in production');
}
if (process.env.NODE_ENV === 'production' && !process.env.ENCRYPTION_KEY) {
  throw new Error('Set ENCRYPTION_KEY in production (and never change it later, or saved health data cannot be read)');
}

// ---------- errors ----------
export class HttpError extends Error {
  constructor(status, message, extra) { super(message); this.status = status; this.extra = extra; }
}
export const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

export function validate(schema, data) {
  const r = schema.safeParse(data);
  if (!r.success) throw new HttpError(400, 'Please check the form', r.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })));
  return r.data;
}

// ---------- encryption for health notes (AES-256-GCM, key version v1) ----------
export function encrypt(text) {
  if (!text) return '';
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', config.encKey, iv);
  const enc = Buffer.concat([c.update(String(text), 'utf8'), c.final()]);
  return `v1:${iv.toString('base64')}:${c.getAuthTag().toString('base64')}:${enc.toString('base64')}`;
}
export function decrypt(blob) {
  if (!blob || !blob.startsWith('v1:')) return blob || '';
  try {
    const [, iv, tag, data] = blob.split(':');
    const d = crypto.createDecipheriv('aes-256-gcm', config.encKey, Buffer.from(iv, 'base64'));
    d.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([d.update(Buffer.from(data, 'base64')), d.final()]).toString('utf8');
  } catch { return ''; }
}

export const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
export const randomToken = (n = 32) => crypto.randomBytes(n).toString('base64url');

// ---------- auth ----------
export const signAccess = (user) => jwt.sign({ sub: String(user._id), role: user.role, name: user.name }, config.jwtSecret, { expiresIn: '30m' });

export const auth = wrap(async (req, _res, next) => {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : null;
  if (!token) throw new HttpError(401, 'Please log in');
  let payload;
  try { payload = jwt.verify(token, config.jwtSecret); } catch { throw new HttpError(401, 'Session expired. Please log in again.'); }
  const user = await User.findById(payload.sub);
  if (!user) throw new HttpError(401, 'Account not found');
  req.user = user;
  next();
});

export function publicUser(u) {
  return {
    id: String(u._id), name: u.name, email: u.email, phone: u.phone, role: u.role, age: u.age,
    timezone: u.timezone, routine: u.routine, conditions: decrypt(u.conditions), allergies: u.allergies,
    doctor: u.doctor, emergencyContact: u.emergencyContact,
  };
}

/**
 * Who can see / edit an elder?
 *  - the elder themself (edit needs lock proof)
 *  - a linked caregiver (edit needs canEdit + lock proof); viewers never edit
 */
export async function resolveElder(req, { edit = false } = {}) {
  const me = req.user;
  const wanted = req.query.elderId || req.body?.elderId || req.params.elderId;
  if (me.role === 'elder' && (!wanted || wanted === String(me._id))) return me;
  let link;
  if (wanted) link = await CareLink.findOne({ elderId: wanted, caregiverId: me._id });
  else link = await CareLink.findOne({ caregiverId: me._id }).sort({ alertOrder: 1, createdAt: 1 });
  if (!link) throw new HttpError(wanted ? 403 : 404, wanted ? 'You are not in this care circle' : 'No elder linked yet. Scan the QR code on the elder\'s phone.');
  if (edit && (link.role === 'viewer' || !link.canEdit)) throw new HttpError(403, 'Viewers cannot make changes');
  const elder = await User.findById(link.elderId);
  if (!elder) throw new HttpError(404, 'Elder not found');
  return elder;
}

/** Caregiver lock: a one-time proof from a fingerprint/face check (phone) or password (web). */
export async function consumeLockProof(req) {
  const token = req.headers['x-lock-proof'];
  if (!token) throw new HttpError(428, 'Caregiver lock: please confirm with fingerprint, face or password', { lock: true });
  const proof = await LockProof.findOneAndUpdate(
    { token, userId: req.user._id, usedAt: null, expiresAt: { $gt: new Date() } },
    { usedAt: new Date() }, { returnDocument: 'after' });
  if (!proof) throw new HttpError(428, 'Lock check expired. Please confirm again.', { lock: true });
  return proof;
}

// ---------- audit log: append-only, sha256 hash chain ----------
let auditQueue = Promise.resolve();
export function audit(elderId, actor, action, data = {}) {
  auditQueue = auditQueue.then(async () => {
    const last = await Audit.findOne().sort({ seq: -1 });
    const seq = (last?.seq || 0) + 1;
    const prevHash = last?.hash || 'GENESIS';
    const at = new Date();
    const row = { seq, elderId, actorId: actor?._id, actorName: actor?.name || 'System', action, data, at };
    const hash = sha256(prevHash + JSON.stringify({ ...row, elderId: String(elderId || ''), actorId: String(row.actorId || ''), at: at.toISOString() }));
    await Audit.create({ ...row, prevHash, hash });
  }).catch((e) => console.error('audit failed', e.message));
  return auditQueue;
}
export async function verifyAudit() {
  const rows = await Audit.find().sort({ seq: 1 }).lean();
  let prev = 'GENESIS';
  for (const r of rows) {
    const body = { seq: r.seq, elderId: r.elderId, actorId: r.actorId, actorName: r.actorName, action: r.action, data: r.data, at: r.at };
    const h = sha256(prev + JSON.stringify({ ...body, elderId: String(r.elderId || ''), actorId: String(r.actorId || ''), at: new Date(r.at).toISOString() }));
    if (r.prevHash !== prev || r.hash !== h) return { ok: false, brokenAt: r.seq, total: rows.length };
    prev = r.hash;
  }
  return { ok: true, total: rows.length };
}

// ---------- notifications (in-app + Expo push) ----------
export async function notify(userIds, { elderId, type, title, body }) {
  const ids = [...new Set(userIds.map(String))];
  if (!ids.length) return;
  await Notification.insertMany(ids.map((userId) => ({ userId, elderId, type, title, body })));
  const devices = await Device.find({ userId: { $in: ids }, pushToken: /^Expo(nent)?PushToken/ });
  if (!devices.length) return;
  const messages = devices.map((d) => ({ to: d.pushToken, title, body, sound: 'default', priority: 'high', channelId: 'alerts', data: { type, elderId: String(elderId || '') } }));
  try {
    await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(messages), signal: AbortSignal.timeout(8000),
    });
  } catch (e) { console.warn('push failed:', e.message); }
}

export async function caregiversOf(elderId) {
  const links = await CareLink.find({ elderId, role: 'caregiver' }).sort({ alertOrder: 1 });
  return links.map((l) => l.caregiverId);
}
