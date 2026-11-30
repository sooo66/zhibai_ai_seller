import crypto from "node:crypto";
import type { AstroCookies } from "astro";
import { getDb } from "./db";
import { env } from "./env";

const COOKIE = "zhibai_admin_session";
const MAX_AGE = 8 * 60 * 60;
const hash = (value: string) => crypto.createHash("sha256").update(value).digest("hex");

function configuredPassword() {
  const password = env("ADMIN_PASSWORD");
  return password && password !== "change-me" && (!import.meta.env.PROD || password.length >= 16) ? password : "";
}

export function isAdminAuthed(cookies: AstroCookies) {
  const token = cookies.get(COOKIE)?.value;
  if (!configuredPassword() || !token || !/^[a-f0-9]{64}$/.test(token)) return false;
  return Boolean(getDb().prepare("SELECT 1 FROM admin_sessions WHERE token_hash = ? AND expires_at > ?")
    .get(hash(token + configuredPassword()), Date.now()));
}

export function clearAdminSession(cookies: AstroCookies) {
  const token = cookies.get(COOKIE)?.value;
  if (token) getDb().prepare("DELETE FROM admin_sessions WHERE token_hash = ?")
    .run(hash(token + configuredPassword()));
  cookies.delete(COOKIE, { path: "/" });
}

export function issueAdminSession(cookies: AstroCookies) {
  clearAdminSession(cookies);
  const token = crypto.randomBytes(32).toString("hex");
  const db = getDb();
  db.prepare("DELETE FROM admin_sessions WHERE expires_at <= ?").run(Date.now());
  db.prepare("INSERT INTO admin_sessions (token_hash, expires_at) VALUES (?, ?)")
    .run(hash(token + configuredPassword()), Date.now() + MAX_AGE * 1000);
  cookies.set(COOKIE, token, { path: "/", httpOnly: true, sameSite: "strict", secure: import.meta.env.PROD, maxAge: MAX_AGE });
}

export function verifyAdminPassword(password: string) {
  const expected = configuredPassword();
  return Boolean(expected) && crypto.timingSafeEqual(Buffer.from(hash(password), "hex"), Buffer.from(hash(expected), "hex"));
}

export function adminOtpRequired() {
  return import.meta.env.PROD || Boolean(env("ADMIN_TOTP_SECRET"));
}

export function verifyAdminOtp(code: unknown) {
  if (!adminOtpRequired()) return true;
  if (typeof code !== "string" || !/^\d{6}$/.test(code)) return false;
  const secret = env("ADMIN_TOTP_SECRET").replace(/[\s=]/g, "").toUpperCase();
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  if (!/^[A-Z2-7]{32,128}$/.test(secret)) return false;
  const bits = Array.from(secret, char => alphabet.indexOf(char).toString(2).padStart(5, "0")).join("");
  const key = Buffer.from(Array.from(bits.matchAll(/.{8}/g), match => parseInt(match[0], 2)));
  const step = Math.floor(Date.now() / 30_000);

  for (const drift of [0, -1, 1]) {
    const counter = Buffer.alloc(8);
    counter.writeBigUInt64BE(BigInt(step + drift));
    const hash = crypto.createHmac("sha1", key).update(counter).digest();
    const value = (hash.readUInt32BE(hash[hash.length - 1] & 15) & 0x7fffffff) % 1_000_000;
    if (!crypto.timingSafeEqual(Buffer.from(String(value).padStart(6, "0")), Buffer.from(code))) continue;
    // Each step is usable only once, including across Node processes sharing the DB.
    const db = getDb();
    db.prepare("DELETE FROM admin_otp_steps WHERE step < ?").run(step - 2);
    return db.prepare("INSERT OR IGNORE INTO admin_otp_steps (step) VALUES (?)").run(step + drift).changes === 1;
  }
  return false;
}
