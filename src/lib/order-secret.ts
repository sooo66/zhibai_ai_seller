import crypto from "node:crypto";
import { env } from "./env";

const PREFIX = "aes-gcm:v1:";

function encryptionKey() {
  const key = env("ORDER_SECRET_KEY");
  if (/^[a-f0-9]{64}$/i.test(key)) return Buffer.from(key, "hex");
  if (key) throw new Error("ORDER_SECRET_KEY 必须为 64 位十六进制");
  if (import.meta.env.DEV) return crypto.createHash("sha256").update("Magfield local fixtures only").digest();
  throw new Error("缺少 ORDER_SECRET_KEY");
}

export function encryptOrderSecret(secret: string, orderNo: string) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", encryptionKey(), iv);
  cipher.setAAD(Buffer.from(orderNo));
  const ciphertext = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
  return PREFIX + Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString("base64url");
}

export function readOrderSecret(order: { deliver_secret: string | null; order_no: string }) {
  const secret = order.deliver_secret;
  if (!secret?.startsWith(PREFIX)) return secret;
  const raw = Buffer.from(secret.slice(PREFIX.length), "base64url");
  const decipher = crypto.createDecipheriv("aes-256-gcm", encryptionKey(), raw.subarray(0, 12));
  decipher.setAAD(Buffer.from(order.order_no));
  decipher.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString("utf8");
}

export function isEncryptedOrderSecret(secret: string) {
  return secret.startsWith(PREFIX);
}

export function validateOrderSecretKey() {
  encryptionKey();
}
