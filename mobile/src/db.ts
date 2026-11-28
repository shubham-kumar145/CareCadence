// Offline storage on the phone (SQLite): settings, the last schedule, and an outbox of taps
// made without internet. The outbox is sent to the server when the phone is back online.
import * as SQLite from 'expo-sqlite'

const db = SQLite.openDatabaseSync('carecadence.db')
db.execSync(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY NOT NULL, v TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS outbox (
    client_id TEXT PRIMARY KEY NOT NULL,
    type TEXT NOT NULL,
    payload TEXT NOT NULL,
    at TEXT NOT NULL
  );
`)

export function kvGet<T>(k: string, fallback: T): T {
  const row = db.getFirstSync<{ v: string }>('SELECT v FROM kv WHERE k = ?', [k])
  if (!row) return fallback
  try { return JSON.parse(row.v) as T } catch { return fallback }
}
export function kvSet(k: string, v: unknown) {
  db.runSync('INSERT INTO kv (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v', [k, JSON.stringify(v)])
}
export function kvDel(k: string) { db.runSync('DELETE FROM kv WHERE k = ?', [k]) }

export type OutboxAction =
  | { clientId: string; type: 'taken'; doseId: string; at: string }
  | { clientId: string; type: 'moment_taken'; date: string; time: string; at: string }
  | { clientId: string; type: 'snooze'; doseId: string; at: string }

export function outboxAdd(a: OutboxAction) {
  const { clientId, type, at, ...rest } = a
  db.runSync('INSERT OR IGNORE INTO outbox (client_id, type, payload, at) VALUES (?, ?, ?, ?)', [clientId, type, JSON.stringify(rest), at])
}
export function outboxAll(): OutboxAction[] {
  return db.getAllSync<{ client_id: string; type: string; payload: string; at: string }>('SELECT * FROM outbox ORDER BY at')
    .map((r) => ({ clientId: r.client_id, type: r.type, at: r.at, ...JSON.parse(r.payload) }) as OutboxAction)
}
export function outboxRemove(ids: string[]) {
  for (const id of ids) db.runSync('DELETE FROM outbox WHERE client_id = ?', [id])
}
export const outboxCount = () => db.getFirstSync<{ n: number }>('SELECT COUNT(*) AS n FROM outbox')?.n ?? 0

export function wipeAll() {
  db.execSync('DELETE FROM kv; DELETE FROM outbox;')
}
