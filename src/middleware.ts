import type { MiddlewareHandler } from "astro";
import { env } from "./lib/env";
import { startPaymentWorker } from "./lib/payment-watcher";

export const onRequest: MiddlewareHandler = async ({ request, url, isPrerendered }, next) => {
  const path = url.pathname;
  if (!isPrerendered) startPaymentWorker();
  if (path.startsWith("/api/") && !["GET", "HEAD", "OPTIONS"].includes(request.method)) {
    const origin = request.headers.get("origin");
    const configured = env("APP_BASE_URL");
    if (origin && origin !== url.origin && (!configured || origin !== new URL(configured).origin)) {
      return Response.json({ error: "请求来源无效" }, { status: 403 });
    }
    if (!/^application\/json(?:;|$)/i.test(request.headers.get("content-type") || "")
        && !path.endsWith("/logout")) {
      return Response.json({ error: "请求格式无效" }, { status: 415 });
    }
    const reader = request.body ? request.clone().body?.getReader() : undefined;
    if (reader) {
      const maxBodyBytes =
        path === "/api/v1/upstream/callback"
          ? 1024 * 1024
          : path === "/api/admin/products" && request.method === "PATCH"
            ? 114_688
            : 16_384;
      let bytes = 0;
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          bytes += value.byteLength;
          if (bytes > maxBodyBytes) {
            void reader.cancel();
            return Response.json({ error: "请求过大" }, { status: 413 });
          }
        }
      } catch {
        return Response.json({ error: "无法读取请求" }, { status: 400 });
      } finally {
        reader.releaseLock();
      }
    }
  }
  const response = await next();
  response.headers.set("X-Content-Type-Options", "nosniff");
  response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  response.headers.set("X-Frame-Options", "DENY");
  if (path === "/" || /^\/(api|admin|orders|pay|connect)(\/|$)/.test(path)) {
    response.headers.set("Cache-Control", "private, no-store");
    if (path !== "/") response.headers.set("X-Robots-Tag", "noindex");
  }
  return response;
};
