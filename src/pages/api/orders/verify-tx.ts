import { takeAttempt, clientKey } from "../../../lib/rate-limit";
import type { APIRoute } from "astro";
import { z } from "zod";
import { getSessionUser } from "../../../lib/auth";
import { getOrderByNo } from "../../../lib/db";
import { orderPublicView } from "../../../lib/payment-confirm";
import { verifyTxForOrder } from "../../../lib/payment-watcher";
import { paymentStatusLabel } from "../../../lib/payment";

import { canAccessOrder, orderNotFound } from "../../../lib/order-access";

export const prerender = false;

const schema = z.object({
  orderNo: z.string().min(6).max(80),
  txId: z.string().min(6).max(80),
});

export const POST: APIRoute = async ({ request, cookies, clientAddress }) => {
  try {
    const body = schema.parse(await request.json());
    const sessionUser = getSessionUser(cookies);
    const existing = getOrderByNo(body.orderNo);
    if (!existing || !canAccessOrder(existing, sessionUser)) return orderNotFound();
    if (!takeAttempt(clientKey(clientAddress, "verify-payment"), 12, 60_000)) {
      return Response.json({ error: "请稍后再提交交易号" }, { status: 429 });
    }
    const order = await verifyTxForOrder(body.orderNo, body.txId);
    return new Response(
      JSON.stringify({
        ...orderPublicView(order, {
          sessionEmail: sessionUser?.email ?? null,
          includeSecret: true,
        }),
        paymentStatusLabel: paymentStatusLabel(order.payment_status),
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "验真失败";
    return new Response(JSON.stringify({ error: message }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }
};
