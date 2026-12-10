import { getDb, getOrderByNo, getProductById, type Order } from "./db";
import { confirmPaidAndFulfill, hasValidDeliverSecret } from "./fulfill";
import { readOrderSecret } from "./order-secret";
import { verifyQueryPassword } from "./query-password";

export async function confirmPaymentAndFulfill(input: {
  orderNo: string;
  paymentTxId: string;
  source: "scan" | "txid" | "simulate";
  paidAt?: number;
}) {
  const db = getDb();
  const order = db.transaction(() => {
    const current = getOrderByNo(input.orderNo);
    if (!current) throw new Error("订单不存在");
    if (current.payment_status === "paid") return current;
    if (current.payment_status === "manual_review") return current;

    const used = db.prepare("SELECT order_no FROM orders WHERE lower(payment_tx_id) = lower(?)")
      .get(input.paymentTxId) as { order_no: string } | undefined;
    if (used && used.order_no !== current.order_no) throw new Error("该交易号已关联其他订单");

    const paidAt = input.paidAt ?? Date.now();
    const createdAt = Date.parse(current.created_at.replace(" ", "T") + "Z");
    const expiresAt = current.expires_at ? Date.parse(current.expires_at.replace(" ", "T") + "Z") : Infinity;
    if (!Number.isFinite(paidAt) || paidAt < createdAt || paidAt > Date.now() + 30_000) {
      throw new Error("交易时间不在该订单的付款范围内");
    }
    const status = input.paidAt !== undefined && paidAt >= expiresAt ? "manual_review" : "paid";
    db.prepare(`UPDATE orders SET payment_status = ?, payment_tx_id = ?,
      paid_at = CASE WHEN ? = 'paid' THEN datetime(?, 'unixepoch') ELSE NULL END WHERE order_no = ?`)
      .run(status, input.paymentTxId, status, Math.floor(paidAt / 1000), current.order_no);
    return getOrderByNo(current.order_no)!;
  }).immediate();

  return order.payment_status === "paid" && input.source !== "scan"
    ? await confirmPaidAndFulfill(order.order_no) ?? order
    : order;
}

export function orderPublicView(
  order: Order,
  opts?: {
    sessionEmail?: string | null;
    queryPassword?: string;
    includeSecret?: boolean;
  },
) {
  const product = getProductById(order.product_id);
  const fulfillType = product?.fulfill_type || "card";
  const sessionOk =
    Boolean(opts?.sessionEmail) &&
    opts!.sessionEmail!.trim().toLowerCase() === order.email.trim().toLowerCase();
  const passwordOk =
    Boolean(opts?.queryPassword) &&
    verifyQueryPassword(opts!.queryPassword!, order.query_password_hash || "");
  const authorized = sessionOk || passwordOk;
  const includeSecret = Boolean(opts?.includeSecret && authorized);
  const hasDelivery = hasValidDeliverSecret(order.deliver_secret);
  const fulfillStatus = order.fulfill_status === "done" && !hasDelivery ? "error" : order.fulfill_status;

  return {
    orderNo: order.order_no,
    productName: order.product_name,
    email: order.email,
    paymentStatus: order.payment_status,
    paymentChannel: order.payment_channel || "usdt_trc20",
    fulfillStatus,
    fulfillType,
    amountUsdt: order.amount_usdt,
    amountCny: order.amount_cny,
    paymentTxId: order.payment_tx_id,
    shop16688TradeNo: order.shop16688_trade_no,
    expiresAt: order.expires_at,
    fulfillError: order.fulfill_error ? "发货暂未完成，可重试或联系客服。" : null,
    deliverSecret: includeSecret && order.payment_status === "paid" && fulfillStatus === "done" && hasDelivery ? readOrderSecret(order) : null,
    secretAuthorized: authorized,
  };
}
