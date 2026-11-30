import {
  getOrderByNo,
  getProductById,
  markOrderFulfillResult,
  markOrderPaid,
} from "./db";
import { daituTrade } from "./daitu";
import { sendOrderFulfilledEmail } from "./mailer";

export async function confirmPaidAndFulfill(orderNo: string) {
  const order = getOrderByNo(orderNo);
  if (!order) throw new Error("订单不存在");

  if (order.payment_status !== "paid") {
    // Admin / recovery path may confirm from pending or manual_review.
    markOrderPaid(orderNo, order.payment_tx_id);
  }

  const fresh = getOrderByNo(orderNo)!;
  if (fresh.fulfill_status === "done" && fresh.deliver_secret) {
    return fresh;
  }

  markOrderFulfillResult(orderNo, { fulfill_status: "processing" });
  const product = getProductById(fresh.product_id);
  if (!product) {
    return markOrderFulfillResult(orderNo, {
      fulfill_status: "error",
      fulfill_error: "商品不存在",
    });
  }

  try {
    const result = await daituTrade({
      sharedCode: product.daitu_code,
      race: product.daitu_race || undefined,
      contact: fresh.email,
      requestNo: fresh.order_no,
    });
    if (result.code !== 200) {
      console.error(
        `[fulfill] daituTrade failed order=${orderNo} code=${result.code} msg=${result.msg || ""}`,
      );
      return markOrderFulfillResult(orderNo, {
        fulfill_status: "error",
        fulfill_error: result.msg || `带土返回 code=${result.code}`,
      });
    }
    const data = (result.data || {}) as {
      tradeNo?: string;
      trade_no?: string;
      secret?: string | null;
      card?: string | null;
      cards?: string[] | null;
    };
    const upstreamTradeNo = data.tradeNo || data.trade_no || null;
    const rawSecret =
      data.secret ||
      data.card ||
      (Array.isArray(data.cards) && data.cards.length > 0
        ? data.cards.join("\n")
        : null);
    const fallbackSecret =
      product.fulfill_type === "manual"
        ? `已生成人工代充订单${upstreamTradeNo ? `（上游单号：${upstreamTradeNo}）` : ""}，请携带本订单号联系客服（support@magfieldai.top）协助完成自有账号代充。`
        : "已下单，请稍后查单或联系客服";
    const deliverSecret = rawSecret || fallbackSecret;

    const updated = markOrderFulfillResult(orderNo, {
      fulfill_status: "done",
      daitu_trade_no: upstreamTradeNo,
      deliver_secret: deliverSecret,
      fulfill_error: null,
    });

    void sendOrderFulfilledEmail({
      to: fresh.email,
      orderNo: fresh.order_no,
      productName: fresh.product_name,
      deliverSecret,
      fulfillType: product.fulfill_type || "card",
    });

    return updated;
  } catch (err) {
    return markOrderFulfillResult(orderNo, {
      fulfill_status: "error",
      fulfill_error: err instanceof Error ? err.message : "履约失败",
    });
  }
}
