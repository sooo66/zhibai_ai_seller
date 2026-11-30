import type { APIRoute } from "astro";
import { createCaptchaChallenge } from "../../../lib/captcha";
import { takeAttempt, clientKey } from "../../../lib/rate-limit";

export const prerender = false;


export const GET: APIRoute = async ({ clientAddress }) => {
  const ip = clientAddress;
  const key = clientKey(ip, "captcha-issue");
  if (!takeAttempt(key, 40, 5 * 60_000) || !takeAttempt(clientKey("global", "captcha-issue"), 1000, 60_000)) {
    return new Response(
      JSON.stringify({ error: "刷新验证码过于频繁，请稍后再试" }),
      {
        status: 429,
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
        },
      },
    );
  }

  const challenge = createCaptchaChallenge();
  return new Response(JSON.stringify(challenge), {
    status: 200,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
};
