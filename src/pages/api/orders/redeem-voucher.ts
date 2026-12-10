import type { APIRoute } from "astro";
import { z } from "zod";
import { getSessionUser } from "../../../lib/auth";
import {
  claimVoucherForOrder,
  getOrderByNo,
  getProductById,
} from "../../../lib/db";
import { paymentStatusLabel } from "../../../lib/payment";
import { orderPublicView } from "../../../lib/payment-confirm";
import { takeAttempt, clientKey } from "../../../lib/rate-limit";

import { confirmPaidAndFulfill } from "../../../lib/fulfill";
import { canAccessOrder, orderNotFound } from "../../../lib/order-access";

export const prerender = false;

const schema = z.object({
  orderNo: z.string().min(6).max(80),
  voucherCode: z.string().min(8, "请输入完整的提货码").max(80),
});

export const POST: APIRoute = async ({ request, cookies, clientAddress }) => {
  const ip = clientAddress;
  const rateKey = clientKey(ip, "redeem-voucher");

  try {
    if (!takeAttempt(rateKey, 12, 5 * 60_000)) {
      return new Response(
        JSON.stringify({ error: "尝试过于频繁，请 5 分钟后再试" }),
        { status: 429, headers: { "Content-Type": "application/json" } },
      );
    }

    const body = schema.parse(await request.json());
    const order = getOrderByNo(body.orderNo);
    const sessionUser = getSessionUser(cookies);
    if (!order || !canAccessOrder(order, sessionUser)) return orderNotFound();
    if (order.payment_channel !== "alipay_16688") {
      return Response.json({ error: "该订单未选择支付宝或微信付款" }, { status: 400 });
    }
    const product = getProductById(order.product_id);
    if (!product) {
      return new Response(JSON.stringify({ error: "商品配置不存在" }), {
        status: 404,
        headers: { "Content-Type": "application/json" },
      });
    }

    if (order.payment_status === "paid") {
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
    }

    claimVoucherForOrder({
      code: body.voucherCode,
      orderNo: order.order_no,
      productSlug: product.slug,
      email: order.email,
    });

    const updated = await confirmPaidAndFulfill(order.order_no) ?? getOrderByNo(order.order_no)!;

    return new Response(
      JSON.stringify({
        ...orderPublicView(updated!, {
          sessionEmail: sessionUser?.email ?? null,
          includeSecret: true,
        }),
        paymentStatusLabel: paymentStatusLabel(updated!.payment_status),
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  } catch (err) {
    const message =
      err instanceof z.ZodError
        ? err.issues[0]?.message || "请输入完整的提货码"
        : err instanceof Error
          ? err.message
          : "兑换失败";
    return new Response(JSON.stringify({ error: message }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }
};
