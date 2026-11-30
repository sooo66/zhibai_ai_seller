import type { APIRoute } from "astro";
import { issueAdminSession, verifyAdminOtp, verifyAdminPassword } from "../../../lib/admin-auth";
import { clientKey, takeAttempt } from "../../../lib/rate-limit";

export const prerender = false;

export const POST: APIRoute = async ({ request, cookies, clientAddress }) => {
  if (!takeAttempt(clientKey(clientAddress, "admin-login"), 10, 15 * 60_000)) {
    return Response.json({ error: "尝试过于频繁，请稍后再试" }, { status: 429 });
  }
  const body = await request.json().catch(() => null);
  if (typeof body?.password !== "string" || !verifyAdminPassword(body.password) || !verifyAdminOtp(body.otp)) {
    return Response.json({ error: "密码或动态验证码有误" }, { status: 401 });
  }
  issueAdminSession(cookies);
  return Response.json({ ok: true });
};
