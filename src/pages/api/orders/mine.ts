import type { APIRoute } from "astro";
import { getSessionUser } from "../../../lib/auth";
import {
  findOrdersByVerifiedEmail,
} from "../../../lib/db";

export const prerender = false;

export const GET: APIRoute = async ({ cookies, url }) => {
  const user = getSessionUser(cookies);
  if (!user) {
    return new Response(
      JSON.stringify({ error: "请先通过邮箱验证码登录", code: "AUTH_REQUIRED" }),
      { status: 401, headers: { "Content-Type": "application/json" } },
    );
  }

  const before = Number(url.searchParams.get("before") || Number.MAX_SAFE_INTEGER);
  if (!Number.isSafeInteger(before) || before <= 0) {
    return Response.json({ error: "无效的分页参数" }, { status: 400 });
  }
  const pageSize = 30;
  const rows = findOrdersByVerifiedEmail(user.email, user.id, before, pageSize + 1);
  const orders = rows.slice(0, pageSize).map((order) => ({
    orderNo: order.order_no,
    productName: order.product_name,
    amountCny: order.amount_cny,
    amountUsdt: order.amount_usdt,
    paymentChannel: order.payment_channel,
    paymentStatus: order.payment_status,
    fulfillStatus: order.fulfill_status,
    fulfillType: order.fulfill_type,
    fulfillError: order.fulfill_error ? "发货暂未完成，可重试或联系客服。" : null,
    createdAt: order.created_at,
    paidAt: order.paid_at,
    fulfilledAt: order.fulfilled_at,
  }));

  return new Response(
    JSON.stringify({
      user: { id: user.id, email: user.email },
      orders,
      nextBefore: rows.length > pageSize ? rows[pageSize - 1].id : null,
    }),
    { status: 200, headers: { "Content-Type": "application/json" } },
  );
};
