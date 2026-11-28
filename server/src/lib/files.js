// Medical documents: checked by their real bytes, encrypted with AES-256-GCM, kept in MongoDB GridFS.
// No extra storage service is needed, and the API stays stateless (works on Cloud Run).
import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { config, HttpError } from './core.js';

export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_FILES_PER_RECORD = 10;

/** The file type comes from the first bytes, never from the name or the browser's claim. */
export function sniffType(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf.subarray(0, 5).toString('latin1') === '%PDF-') return { mime: 'application/pdf', ext: 'pdf' };
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { mime: 'image/jpeg', ext: 'jpg' };
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { mime: 'image/png', ext: 'png' };
  if (buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') return { mime: 'image/webp', ext: 'webp' };
  return null;
}

/** Keep a readable, safe file name. */
export function cleanName(name, ext) {
  const base = String(name || 'document').replace(/\.[^.]{1,5}$/, '').replace(/[^\w\- ().]+/g, '_').trim().slice(0, 80) || 'document';
  return `${base}.${ext}`;
}

const bucket = () => new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName: 'medfiles' });

function encryptBytes(buf) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', config.encKey, iv);
  const data = Buffer.concat([c.update(buf), c.final()]);
  return { data, iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64') };
}

export async function storeFile(buf, meta) {
  const { data, iv, tag } = encryptBytes(buf);
  const id = new mongoose.Types.ObjectId();
  await new Promise((resolve, reject) => {
    const up = bucket().openUploadStreamWithId(id, meta.name, { metadata: { ...meta, iv, tag, enc: 'aes-256-gcm-v1' } });
    up.on('error', reject).on('finish', resolve);
    up.end(data);
  });
  return id;
}

export async function readFile(id, elderId) {
  const [f] = await bucket().find({ _id: new mongoose.Types.ObjectId(String(id)) }).toArray();
  if (!f || String(f.metadata?.elderId) !== String(elderId)) throw new HttpError(404, 'File not found');
  const chunks = [];
  await new Promise((resolve, reject) => {
    bucket().openDownloadStream(f._id).on('data', (c) => chunks.push(c)).on('error', reject).on('end', resolve);
  });
  const d = crypto.createDecipheriv('aes-256-gcm', config.encKey, Buffer.from(f.metadata.iv, 'base64'));
  d.setAuthTag(Buffer.from(f.metadata.tag, 'base64'));
  try {
    return { buf: Buffer.concat([d.update(Buffer.concat(chunks)), d.final()]), mime: f.metadata.mime, name: f.filename };
  } catch { throw new HttpError(500, 'This file could not be opened'); }
}

export async function deleteFile(id) {
  try { await bucket().delete(new mongoose.Types.ObjectId(String(id))); } catch { /* already gone */ }
}
