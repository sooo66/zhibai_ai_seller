import type { APIRoute } from "astro";
import { clearAdminSession } from "../../../lib/admin-auth";

export const prerender = false;

export const POST: APIRoute = ({ cookies }) => {
  clearAdminSession(cookies);
  return Response.json({ ok: true });
};
