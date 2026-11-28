import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import rateLimit from 'express-rate-limit';
import { User, RefreshToken, LockProof, Device, CareLink } from '../models/index.js';
import { wrap, validate, HttpError, auth, signAccess, publicUser, randomToken, sha256, encrypt, consumeLockProof, audit, resolveElder } from '../lib/core.js';
import { regenerateDoses } from '../lib/doses.js';
import { addAllergyWords } from './history.js';

const r = Router();
const limiter = rateLimit({ windowMs: 10 * 60 * 1000, limit: 50, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many tries. Please wait a few minutes.' } });

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM');
const RoutineZ = z.object({ wake: hhmm, breakfast: hhmm, lunch: hhmm, dinner: hhmm, sleep: hhmm }).partial();

async function issueTokens(user) {
  const refreshToken = randomToken();
  await RefreshToken.create({ userId: user._id, tokenHash: sha256(refreshToken), expiresAt: new Date(Date.now() + 30 * 864e5) });
  return { accessToken: signAccess(user), refreshToken, user: publicUser(user) };
}

r.post('/auth/register', limiter, wrap(async (req, res) => {
  const b = validate(z.object({
    name: z.string().min(2).max(80), email: z.string().email(), password: z.string().min(6).max(100),
    role: z.enum(['elder', 'caregiver', 'doctor']), phone: z.string().max(20).optional(), age: z.coerce.number().int().min(1).max(120).optional(),
  }), req.body);
  if (await User.findOne({ email: b.email.toLowerCase() })) throw new HttpError(409, 'This email is already registered');
  const user = await User.create({ ...b, passwordHash: await bcrypt.hash(b.password, 11) });
  await audit(user._id, user, 'user.registered', { role: user.role });
  res.status(201).json(await issueTokens(user));
}));

r.post('/auth/login', limiter, wrap(async (req, res) => {
  const b = validate(z.object({ email: z.string().email(), password: z.string().min(1) }), req.body);
  const user = await User.findOne({ email: b.email.toLowerCase() });
  if (!user || !(await bcrypt.compare(b.password, user.passwordHash))) throw new HttpError(401, 'Wrong email or password');
  res.json(await issueTokens(user));
}));

r.post('/auth/refresh', limiter, wrap(async (req, res) => {
  const { refreshToken } = validate(z.object({ refreshToken: z.string().min(10) }), req.body);
  const row = await RefreshToken.findOneAndDelete({ tokenHash: sha256(refreshToken), expiresAt: { $gt: new Date() } });
  if (!row) throw new HttpError(401, 'Please log in again');
  const user = await User.findById(row.userId);
  if (!user) throw new HttpError(401, 'Please log in again');
  res.json(await issueTokens(user)); // rotate
}));

r.post('/auth/logout', wrap(async (req, res) => {
  if (req.body?.refreshToken) await RefreshToken.deleteOne({ tokenHash: sha256(req.body.refreshToken) });
  res.json({ ok: true });
}));

/** Caregiver lock -> one-time proof valid for 2 minutes. */
r.post('/auth/lock-proof', auth, limiter, wrap(async (req, res) => {
  const b = validate(z.discriminatedUnion('method', [
    z.object({ method: z.literal('password'), password: z.string().min(1) }),
    z.object({ method: z.literal('biometric'), deviceId: z.string().min(1), lockSecret: z.string().min(16) }),
  ]), req.body);
  if (b.method === 'password') {
    if (!(await bcrypt.compare(b.password, req.user.passwordHash))) throw new HttpError(401, 'Wrong password');
  } else {
    const dev = await Device.findOne({ _id: b.deviceId, userId: req.user._id });
    if (!dev?.lockSecretHash || dev.lockSecretHash !== sha256(b.lockSecret)) throw new HttpError(401, 'Fingerprint check could not be verified. Please use your password.');
  }
  const token = randomToken(24);
  await LockProof.create({ token, userId: req.user._id, method: b.method, expiresAt: new Date(Date.now() + 120_000) });
  res.json({ proof: token, expiresIn: 120, method: b.method });
}));

r.get('/me', auth, wrap(async (req, res) => {
  const team = req.user.role !== 'elder'; // caregivers and doctors see the patients they are linked to
  const links = team
    ? await CareLink.find({ caregiverId: req.user._id }).populate('elderId', 'name')
    : await CareLink.find({ elderId: req.user._id }).populate('caregiverId', 'name email phone');
  res.json({
    user: publicUser(req.user),
    circle: links.map((l) => team
      ? { elderId: String(l.elderId._id), name: l.elderId.name, role: l.role, canEdit: l.canEdit }
      : { caregiverId: String(l.caregiverId._id), name: l.caregiverId.name, email: l.caregiverId.email, phone: l.caregiverId.phone, role: l.role }),
  });
}));

/** Update profile. Changing the routine changes reminders, so it needs the caregiver lock. */
r.put('/me', auth, wrap(async (req, res) => {
  const b = validate(z.object({
    name: z.string().min(2).max(80).optional(), phone: z.string().max(20).optional(),
    age: z.coerce.number().int().min(1).max(120).optional(), timezone: z.string().max(60).optional(),
    routine: RoutineZ.optional(), conditions: z.string().max(1000).optional(),
    allergies: z.array(z.string().max(60)).max(30).optional(),
    doctor: z.object({ name: z.string().max(80).optional(), phone: z.string().max(20).optional() }).optional(),
    emergencyContact: z.object({ name: z.string().max(80).optional(), phone: z.string().max(20).optional() }).optional(),
    elderId: z.string().optional(),
  }), req.body);
  const elder = b.elderId ? await resolveElder(req, { edit: true }) : req.user;
  const scheduleChange = b.routine || b.timezone;
  if (scheduleChange) await consumeLockProof(req);
  if (b.timezone) { try { new Intl.DateTimeFormat('en', { timeZone: b.timezone }); } catch { throw new HttpError(400, 'Unknown timezone'); } }
  for (const k of ['name', 'phone', 'age', 'timezone', 'doctor', 'emergencyContact']) if (b[k] !== undefined) elder[k] = b[k];
  if (b.routine) elder.routine = { ...elder.routine.toObject(), ...b.routine };
  if (b.conditions !== undefined) elder.conditions = encrypt(b.conditions);
  await elder.save();
  // The old allergy word list only adds: allergies are never removed from here (use Medical history).
  if (b.allergies?.length) await addAllergyWords(elder, b.allergies, req.user);
  if (scheduleChange && elder.role === 'elder') await regenerateDoses(elder);
  await audit(elder._id, req.user, 'profile.updated', { fields: Object.keys(b).filter((k) => k !== 'elderId' && k !== 'conditions').concat(b.conditions !== undefined ? ['conditions (encrypted)'] : []) });
  res.json({ user: publicUser(elder) });
}));

/** Register this phone: push token + biometric-protected lock secret. */
r.post('/devices', auth, wrap(async (req, res) => {
  const b = validate(z.object({ deviceId: z.string().optional(), platform: z.string().max(20).optional(), pushToken: z.string().max(200).optional(), lockSecret: z.string().min(16).max(200).optional() }), req.body);
  let dev = b.deviceId ? await Device.findOne({ _id: b.deviceId, userId: req.user._id }).catch(() => null) : null;
  if (!dev) dev = new Device({ userId: req.user._id });
  if (b.platform) dev.platform = b.platform;
  if (b.pushToken) dev.pushToken = b.pushToken;
  if (b.lockSecret) dev.lockSecretHash = sha256(b.lockSecret);
  dev.lastSeen = new Date();
  await dev.save();
  res.json({ deviceId: String(dev._id), biometricReady: Boolean(dev.lockSecretHash) });
}));

export default r;
