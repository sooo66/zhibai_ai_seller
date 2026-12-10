import type { APIRoute } from "astro";
import { processUpstreamCallbackEvent } from "../../../../lib/fulfill";
import { verifyUpstreamCallback } from "../../../../lib/upstream";

export const prerender = false;

export const POST: APIRoute = async ({ request }) => {
  try {
    const rawBody = Buffer.from(await request.arrayBuffer());
    const event = verifyUpstreamCallback(request.headers, rawBody);
    const result = processUpstreamCallbackEvent(event);

    if (!result.found) {
      console.warn(
        `[upstream-callback] unknown downstream_order_no=${event.downstream_order_no} event_id=${event.event_id}`,
      );
      return Response.json({ ok: false, error: "order_not_found" }, { status: 404 });
    }
    if (result.conflict) {
      console.error(
        `[upstream-callback] order_id mismatch downstream_order_no=${event.downstream_order_no} event_order_id=${event.order_id}`,
      );
      return Response.json({ ok: false, error: "order_id_conflict" }, { status: 409 });
    }

    return Response.json({ ok: true }, { status: 200 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "invalid_callback";
    console.warn(`[upstream-callback] rejected: ${message}`);
    const status = message.includes("过大") ? 413 : 401;
    return Response.json({ ok: false, error: message }, { status });
  }
};
