import { getDb } from "./db";

let nextCleanup = 0;

function store() {
  const db = getDb();
  const now = Date.now();
  if (now >= nextCleanup) {
    db.prepare("DELETE FROM rate_limits WHERE expires_at <= ?").run(now);
    nextCleanup = now + 60_000;
  }
  return db;
}

export function allowAttempt(key: string, maxFails = 5, _windowMs?: number) {
  return !store().prepare("SELECT 1 FROM rate_limits WHERE key = ? AND expires_at > ? AND attempts >= ?")
    .get(key, Date.now(), maxFails);
}

export function takeAttempt(key: string, limit: number, windowMs: number) {
  const now = Date.now();
  return store().prepare(`
    INSERT INTO rate_limits (key, attempts, expires_at) VALUES (?, 1, ?)
    ON CONFLICT(key) DO UPDATE SET
      attempts = CASE WHEN expires_at <= @now THEN 1 ELSE attempts + 1 END,
      expires_at = CASE WHEN expires_at <= @now THEN excluded.expires_at ELSE expires_at END
    WHERE expires_at <= @now OR attempts < @limit
  `).run(key, now + windowMs, { now, limit }).changes === 1;
}

export function recordFail(key: string, windowMs = 60_000) {
  takeAttempt(key, Number.MAX_SAFE_INTEGER, windowMs);
}

export function clientKey(scope: string, subject: string) {
  return JSON.stringify([scope, subject.trim().toLowerCase()]);
}
