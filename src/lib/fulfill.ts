import {
  getOrderByNo,
  getProductById,
  markOrderFulfillResult,
  claimFulfillment,
  type Order,
} from "./db";
import { validateOrderSecretKey } from "./order-secret";
import { daituQuery, daituTrade, isDaituDryRun } from "./daitu";
import { evaluateProductAvailability, getFreshDaituStock } from "./daitu-stock";
import { sendOrderFulfilledEmail } from "./mailer";

export const LEGACY_PLACEHOLDER_SECRET = "已下单，请稍后查单或联系客服";

export function hasValidDeliverSecret(secret?: string | null): boolean {
  const clean = secret?.trim() || "";
  return Boolean(clean) && clean !== LEGACY_PLACEHOLDER_SECRET;
}

type DaituOrderData = {
  tradeNo?: string;
  trade_no?: string;
  secret?: string | null;
  card?: string | null;
  cards?: string[] | null;
};

function extractSecret(data?: DaituOrderData | null): string | null {
  if (!data) return null;
  const candidate =
    data.secret ||
    data.card ||
    (Array.isArray(data.cards) && data.cards.length > 0
      ? data.cards.join("\n")
      : null);
  const clean = typeof candidate === "string" ? candidate.trim() : "";
  return clean && clean !== LEGACY_PLACEHOLDER_SECRET ? clean : null;
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

/**
 * Daitu's /shared/commodity/trade returns `tradeNo` immediately and delivers the actual
 * card/account via /shared/commodity/query. Poll briefly so normal orders return the real
 * secret synchronously on the first fulfillment call.
 */
async function pollDaituSecret(tradeNo: string): Promise<string | null> {
  const delays = [0, 600, 1200, 2000, 3000];
  for (const ms of delays) {
    if (ms > 0) await sleep(ms);
    try {
      const q = await daituQuery(tradeNo);
      if (q.code === 200) {
        const secret = extractSecret(q.data as DaituOrderData | undefined);
        if (secret) return secret;
      }
    } catch (err) {
      console.error(
        `[fulfill] daituQuery failed tradeNo=${tradeNo}:`,
        err instanceof Error ? err.message : err,
      );
    }
  }
  return null;
}

const inflightFulfill = new Map<string, Promise<Order | undefined>>();

export function confirmPaidAndFulfill(orderNo: string): Promise<Order | undefined> {
  const existing = inflightFulfill.get(orderNo);
  if (existing) return existing;
  const run = runConfirmPaidAndFulfill(orderNo).finally(() => {
    inflightFulfill.delete(orderNo);
  });
  inflightFulfill.set(orderNo, run);
  return run;
}

async function runConfirmPaidAndFulfill(orderNo: string): Promise<Order | undefined> {
  const order = getOrderByNo(orderNo);
  if (!order) throw new Error("订单不存在");

  if (order.payment_status !== "paid") throw new Error("订单尚未付款");
  validateOrderSecretKey();
  if (!claimFulfillment(orderNo)) return order;
  const fresh = getOrderByNo(orderNo)!;
  const product = getProductById(fresh.product_id);
  if (!product) {
    return markOrderFulfillResult(orderNo, {
      fulfill_status: "error",
      fulfill_error: "商品不存在",
    });
  }

  try {
    let upstreamTradeNo: string | null = fresh.daitu_trade_no || null;
    let rawSecret: string | null = null;

    // Never call daituTrade twice if we already created an upstream trade — query it instead!
    if (upstreamTradeNo) {
      rawSecret = await pollDaituSecret(upstreamTradeNo);
    } else {
      if (!isDaituDryRun()) {
        const snap = await getFreshDaituStock(30_000);
        if (snap.itemByCode) {
          const check = evaluateProductAvailability(snap, {
            daitu_code: product.daitu_code,
            daitu_race: product.daitu_race,
            price_cny: fresh.amount_cny,
          });
          if (check.blockedReason) {
            console.error(
              `[fulfill] circuit-breaker blocked order=${orderNo} code=${product.daitu_code} reason=${check.blockedReason}`,
            );
            return markOrderFulfillResult(orderNo, {
              fulfill_status: "error",
              fulfill_error: `${check.blockedReason}，已拦截自动采购，请人工核对`,
            });
          }
        }
      }
      const result = await daituTrade({
        sharedCode: product.daitu_code,
        race: product.daitu_race || undefined,
        contact: fresh.email,
        requestNo: fresh.order_no,
        sampleType: product.fulfill_type,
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
      const data = (result.data || {}) as DaituOrderData;
      upstreamTradeNo = data.tradeNo || data.trade_no || null;
      rawSecret = extractSecret(data);

      // Persist upstreamTradeNo immediately before querying so retries never double-order
      if (upstreamTradeNo) {
        markOrderFulfillResult(orderNo, {
          fulfill_status: "processing",
          daitu_trade_no: upstreamTradeNo,
          fulfill_error: null,
        });
      }

      if (!rawSecret && upstreamTradeNo) {
        rawSecret = await pollDaituSecret(upstreamTradeNo);
      }
    }

    if (!rawSecret) {
      if (product.fulfill_type === "manual") {
        rawSecret = `已生成人工代充订单${upstreamTradeNo ? `（上游单号：${upstreamTradeNo}）` : ""}，请携带本订单号联系客服（support@magfieldai.top）协助完成自有账号代充。`;
      } else {
        console.error(
          `[fulfill] no secret returned yet order=${orderNo} tradeNo=${upstreamTradeNo || ""}`,
        );
        return markOrderFulfillResult(orderNo, {
          fulfill_status: "error",
          daitu_trade_no: upstreamTradeNo,
          fulfill_error:
            "上游已接单但卡密尚未返回，请等待几秒后点击「重新提取发货」（不会重复扣款）",
        });
      }
    }

    const updated = markOrderFulfillResult(orderNo, {
      fulfill_status: "done",
      daitu_trade_no: upstreamTradeNo,
      deliver_secret: rawSecret,
      fulfill_error: null,
    });

    if (!isDaituDryRun()) void sendOrderFulfilledEmail({
      to: fresh.email,
      orderNo: fresh.order_no,
      productName: fresh.product_name,
    });

    return updated;
  } catch (err) {
    console.error(
      `[fulfill] exception order=${orderNo}:`,
      err instanceof Error ? err.message : err,
    );
    return markOrderFulfillResult(orderNo, {
      fulfill_status: "error",
      fulfill_error: "上游暂未返回结果，请核对采购记录。",
    });
  }
}
