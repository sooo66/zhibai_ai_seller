const required = {
  APP_BASE_URL: value => /^https:\/\/[^/]+\/?$/.test(value),
  SESSION_SECRET: value => value.length >= 32 && !value.startsWith("change-me"),
  ORDER_SECRET_KEY: value => /^[a-f0-9]{64}$/i.test(value),
  RESEND_API_KEY: value => Boolean(value),
};

if (process.env.ADMIN_PASSWORD) {
  required.ADMIN_PASSWORD = value => value.length >= 16 && !value.startsWith("change-me");
  required.ADMIN_TOTP_SECRET = value => /^[A-Z2-7]{32,128}$/.test(value.replace(/[\s=]/g, "").toUpperCase());
}
const invalid = Object.entries(required).filter(([name, check]) => !check(process.env[name] || ""));
const devFlags = ["ALLOW_PAYMENT_SIMULATE", "OTP_DEV_ECHO", "DAITU_FULFILL_DRY_RUN", "UPSTREAM_FULFILL_DRY_RUN"]
  .filter(name => process.env[name] === "1");
if (invalid.length || devFlags.length) {
  console.error("请检查生产环境配置", [...invalid.map(([name]) => name), ...devFlags].join(", "));
  process.exit(1);
}

await import("../dist/server/entry.mjs");
