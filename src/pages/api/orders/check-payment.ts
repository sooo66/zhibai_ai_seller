import { getOrderByNo } from "../../../lib/db";
import { takeAttempt, clientKey } from "../../../lib/rate-limit";
import type { APIRoute } from "astro";
import { z } from "zod";
import { getSessionUser } from "../../../lib/auth";
import { orderPublicView } from "../../../lib/payment-confirm";
import { checkOrderPayment } from "../../../lib/payment-watcher";
import { paymentStatusLabel } from "../../../lib/payment";

import { canAccessOrder, orderNotFound } from "../../../lib/order-access";

export const prerender = false;

const schema = z.object({
  orderNo: z.string().min(6).max(80),
  queryPassword: z.string().min(6).max(80).max(12).optional(),
});

export const POST: APIRoute = async ({ request, cookies, clientAddress }) => {
  try {
    const body = schema.parse(await request.json());
    if (!takeAttempt(clientKey(clientAddress, "payment-status"), 200, 60_000)) {
      return Response.json({ error: "请稍后再查看付款状态" }, { status: 429 });
    }
    const sessionUser = getSessionUser(cookies);
    const existing = getOrderByNo(body.orderNo);
    if (!existing || !canAccessOrder(existing, sessionUser, body.queryPassword)) return orderNotFound();
    const order = checkOrderPayment(body.orderNo);
    const view = orderPublicView(order, {
      sessionEmail: sessionUser?.email ?? null,
      queryPassword: body.queryPassword,
      includeSecret: true,
    });
    return new Response(
      JSON.stringify({
        ...view,
        paymentStatusLabel: paymentStatusLabel(order.payment_status),
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "检查失败";
    return new Response(JSON.stringify({ error: message }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }
};
