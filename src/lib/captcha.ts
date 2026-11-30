import crypto from "node:crypto";
import { PNG } from "pngjs";
import { getDb } from "./db";
import { env } from "./env";

// Five columns by seven rows. Exclude easily confused letters and digits.
const GLYPHS = {
  A: [14, 17, 17, 31, 17, 17, 17], C: [14, 17, 16, 16, 16, 17, 14],
  E: [31, 16, 16, 30, 16, 16, 31], F: [31, 16, 16, 30, 16, 16, 16],
  H: [17, 17, 17, 31, 17, 17, 17], K: [17, 18, 20, 24, 20, 18, 17],
  M: [17, 27, 21, 21, 17, 17, 17], N: [17, 25, 21, 19, 17, 17, 17],
  R: [30, 17, 17, 30, 20, 18, 17], T: [31, 4, 4, 4, 4, 4, 4],
  U: [17, 17, 17, 17, 17, 17, 14], X: [17, 17, 10, 4, 10, 17, 17],
  Y: [17, 17, 10, 4, 4, 4, 4], "3": [30, 1, 1, 14, 1, 1, 30],
  "4": [2, 6, 10, 18, 31, 2, 2], "5": [31, 16, 16, 30, 1, 1, 30],
  "7": [31, 1, 2, 4, 8, 8, 8], "8": [14, 17, 17, 14, 17, 17, 14],
};
const CHARS = Object.keys(GLYPHS) as (keyof typeof GLYPHS)[];
const TTL = 300;

function hashAnswer(id: string, code: string) {
  const key = env("SESSION_SECRET") || env("QUERY_PASSWORD_PEPPER") || env("ADMIN_PASSWORD");
  if (!key && import.meta.env.PROD) throw new Error("未配置验证码密钥");
  return crypto.createHmac("sha256", key || "local-only").update(`captcha:${id}:${code.trim().toUpperCase()}`).digest("hex");
}

function renderCaptcha(code: (keyof typeof GLYPHS)[]) {
  const image = new PNG({ width: 118, height: 40 });
  image.data.fill(248);
  function pixel(x: number, y: number, r: number, g: number, b: number) {
    const offset = (image.width * y + x) * 4;
    image.data.set([r, g, b, 255], offset);
  }
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) pixel(x, y, 248, 250, 252);
  }
  for (let i = 0; i < 260; i++) {
    pixel(crypto.randomInt(image.width), crypto.randomInt(image.height), 160, 178, 209);
  }
  code.forEach((char, i) => {
    const xOffset = 12 + i * 25 + crypto.randomInt(-3, 4);
    const yOffset = 10 + crypto.randomInt(-4, 5);
    const lean = crypto.randomInt(-1, 2);
    GLYPHS[char].forEach((row, y) => {
      for (let x = 0; x < 5; x++) {
        if (!(row & (1 << (4 - x)))) continue;
        for (let dy = 0; dy < 3; dy++) {
          for (let dx = 0; dx < 3; dx++) {
            pixel(xOffset + x * 3 + dx + Math.floor(y / 2) * lean, yOffset + y * 3 + dy, 30, 58, 138);
          }
        }
      }
    });
  });
  return `data:image/png;base64,${PNG.sync.write(image).toString("base64")}`;
}

export function createCaptchaChallenge() {
  const code = Array.from({ length: 4 }, () => CHARS[crypto.randomInt(CHARS.length)]);
  const captchaId = crypto.randomBytes(16).toString("hex");
  const db = getDb();
  db.prepare("DELETE FROM captcha_challenges WHERE expires_at <= unixepoch()").run();
  db.prepare("INSERT INTO captcha_challenges (id, answer_hash, expires_at) VALUES (?, ?, unixepoch() + ?)")
    .run(captchaId, hashAnswer(captchaId, code.join("")), TTL);
  return { captchaId, imageDataUrl: renderCaptcha(code), expiresInSec: TTL };
}

export function verifyAndConsumeCaptcha(id: string, answer: string): boolean {
  if (!/^[a-f0-9]{32}$/.test(id) || !/^[a-z0-9]{4}$/i.test(answer)) return false;
  const row = getDb().prepare("DELETE FROM captcha_challenges WHERE id = ? RETURNING answer_hash, expires_at")
    .get(id) as { answer_hash: string; expires_at: number } | undefined;
  return Boolean(row && row.expires_at > Date.now() / 1000
    && crypto.timingSafeEqual(Buffer.from(row.answer_hash), Buffer.from(hashAnswer(id, answer))));
}
