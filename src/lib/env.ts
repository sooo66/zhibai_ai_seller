/// <reference types="vite/client" />

export function env(key: string, fallback = "") {
  return process.env[key] || (import.meta.env as Record<string, string | undefined> | undefined)?.[key] || fallback;
}

export function devToolsEnabled() {
  return import.meta.env.DEV && env("ALLOW_PAYMENT_SIMULATE") === "1";
}
