import type { APIRoute } from "astro";
import { z } from "zod";
import { getSessionUser } from "../../../lib/auth";
import { getOrderByNo } from "../../../lib/db";
import { confirmPaidAndFulfill, hasValidDeliverSecret } from "../../../lib/fulfill";
import { paymentStatusLabel } from "../../../lib/payment";
import { orderPublicView } from "../../../lib/payment-confirm";
import { allowAttempt, clientKey, recordFail } from "../../../lib/rate-limit";

import { canAccessOrder, orderNotFound } from "../../../lib/order-access";

export const prerender = false;

const schema = z.object({
  orderNo: z.string().min(6).max(80),
});

/**
 * Safe buyer-facing retry for orders that are ALREADY paid (`payment_status === 'paid'`)
 * but hit a transient upstream fulfillment error (`fulfill_status === 'error'`).
 * Never charges twice: if already fulfilled (`done`), simply returns current order view.
 */
export const POST: APIRoute = async ({ request, cookies, clientAddress }) => {
  const rateKey = clientKey(clientAddress, "buyer-retry-fulfill");
  if (!allowAttempt(rateKey, 6, 5 * 60_000)) {
    return new Response(
      JSON.stringify({ error: "重试过于频繁，请稍后再试或联系客服 support@magfieldai.top" }),
      { status: 429, headers: { "Content-Type": "application/json" } },
    );
  }

  try {
    const body = schema.parse(await request.json());
    const existing = getOrderByNo(body.orderNo);
    const sessionUser = getSessionUser(cookies);
    if (!existing || !canAccessOrder(existing, sessionUser)) return orderNotFound();

    if (existing.payment_status !== "paid") {
      return new Response(JSON.stringify({ error: "该订单尚未完成付款，无法提取发货" }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      });
    }

    if (existing.fulfill_status === "done" && hasValidDeliverSecret(existing.deliver_secret)) {
      return new Response(
        JSON.stringify({
          ...orderPublicView(existing, {
            sessionEmail: sessionUser?.email ?? null,
            includeSecret: true,
          }),
          paymentStatusLabel: paymentStatusLabel(existing.payment_status),
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }

    if (!existing.daitu_trade_no && existing.fulfill_status === "error") {
      return Response.json({ error: "发货需要人工核对，请提供订单号联系客服。" }, { status: 409 });
    }

    if (existing.fulfill_status === "processing") {
      return new Response(
        JSON.stringify({ error: "系统正在提取发货中，请稍候几秒刷新查看" }),
        { status: 409, headers: { "Content-Type": "application/json" } },
      );
    }

    const updated = (await confirmPaidAndFulfill(existing.order_no)) ?? existing;
    if (updated.fulfill_status === "error") {
      recordFail(rateKey, 5 * 60_000);
    }

    return new Response(
      JSON.stringify({
        ...orderPublicView(updated, {
          sessionEmail: sessionUser?.email ?? null,
          includeSecret: true,
        }),
        paymentStatusLabel: paymentStatusLabel(updated.payment_status),
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  } catch (err) {
    recordFail(rateKey, 5 * 60_000);
    const message = err instanceof Error ? err.message : "重新提取失败";
    return new Response(JSON.stringify({ error: message }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }
};
