import type { APIRoute } from "astro";
import { z } from "zod";
import { getSessionUser } from "../../../lib/auth";
import {
  claimVoucherForOrder,
  expireOpenOrders,
  getOrderByNo,
  getProductById,
  setOrderShop16688TradeNo,
} from "../../../lib/db";
import { paymentStatusLabel } from "../../../lib/payment";
import { confirmPaymentAndFulfill, orderPublicView } from "../../../lib/payment-confirm";
import { allowAttempt, clientKey, recordFail } from "../../../lib/rate-limit";

export const prerender = false;

const schema = z.object({
  orderNo: z.string().min(6),
  voucherCode: z.string().min(8, "请输入完整的提货码"),
});

function clientIp(request: Request) {
  return (
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip") ||
    "local"
  );
}

export const POST: APIRoute = async ({ request, cookies }) => {
  const ip = clientIp(request);
  const rateKey = clientKey(ip, "redeem-voucher");

  try {
    if (!allowAttempt(rateKey, 12, 5 * 60_000)) {
      return new Response(
        JSON.stringify({ error: "尝试过于频繁，请 5 分钟后再试" }),
        { status: 429, headers: { "Content-Type": "application/json" } },
      );
    }

    const body = schema.parse(await request.json());
    expireOpenOrders();

    const order = getOrderByNo(body.orderNo);
    if (!order) {
      return new Response(JSON.stringify({ error: "订单不存在" }), {
        status: 404,
        headers: { "Content-Type": "application/json" },
      });
    }

    const sessionUser = getSessionUser(cookies);
    const product = getProductById(order.product_id);
    if (!product) {
      return new Response(JSON.stringify({ error: "商品配置不存在" }), {
        status: 404,
        headers: { "Content-Type": "application/json" },
      });
    }

    if (order.payment_status === "paid") {
      const isOwner =
        Boolean(sessionUser?.email) &&
        sessionUser!.email.toLowerCase() === order.email.toLowerCase();
      if (!isOwner) {
        return new Response(
          JSON.stringify({
            error: "该订单已完成付款，请使用下单邮箱登录后查看发货内容",
          }),
          { status: 400, headers: { "Content-Type": "application/json" } },
        );
      }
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

    const claimed = claimVoucherForOrder({
      code: body.voucherCode,
      orderNo: order.order_no,
      productSlug: product.slug,
      email: order.email,
    });

    const refId = `VOUCHER:${claimed.voucherId}`;
    setOrderShop16688TradeNo(order.order_no, refId);

    const updated = await confirmPaymentAndFulfill({
      orderNo: order.order_no,
      paymentTxId: refId,
      source: "admin", // Allow redemption even if payment countdown barely ticked past 30m
    });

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
    recordFail(rateKey, 5 * 60_000);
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
