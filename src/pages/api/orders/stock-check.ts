import { getSessionUser } from "../../../lib/auth";
import type { APIRoute } from "astro";
import { getFreshDaituStock, getStockCount, isInStock } from "../../../lib/daitu-stock";
import { expireOpenOrders, getOrderByNo, getProductById } from "../../../lib/db";

import { canAccessOrder, orderNotFound } from "../../../lib/order-access";

export const prerender = false;

export const GET: APIRoute = async ({ url, cookies }) => {
  const orderNo = (url.searchParams.get("orderNo") || "").trim();
  if (!orderNo) {
    return new Response(JSON.stringify({ error: "缺少订单号" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const existing = getOrderByNo(orderNo);
  if (!existing || !canAccessOrder(existing, getSessionUser(cookies))) return orderNotFound();
  expireOpenOrders();
  const order = getOrderByNo(orderNo)!;

  const product = getProductById(order.product_id);
  if (!product) {
    return new Response(JSON.stringify({ error: "商品配置不存在" }), {
      status: 404,
      headers: { "Content-Type": "application/json" },
    });
  }

  const expired = order.payment_status === "expired";
  const snap = await getFreshDaituStock(5_000);
  const stockCount = getStockCount(snap.stockByCode, product.daitu_code);
  const inStock = isInStock(snap.stockByCode, product.daitu_code);

  return new Response(
    JSON.stringify({
      ok: true,
      orderNo: order.order_no,
      productName: product.name,
      paymentStatus: order.payment_status,
      expired,
      inStock,
      stockCount,
      checkedAt: snap.syncedAt,
    }),
    {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      },
    },
  );
};
