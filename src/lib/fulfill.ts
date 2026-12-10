import crypto from "crypto";
import {
  claimFulfillment,
  ensureUpstreamOrder,
  getDb,
  getLatestUpstreamOrder,
  getOrderByNo,
  getProductById,
  getUpstreamOrderByDownstreamNo,
  markOrderFulfillResult,
  recordUpstreamCallbackEvent,
  updateUpstreamOrder,
  type Order,
  type UpstreamOrder,
} from "./db";
import { evaluateProductAvailability, getFreshDaituStock } from "./daitu-stock";
import { sendOrderFulfilledEmail } from "./mailer";
import { validateOrderSecretKey } from "./order-secret";
import {
  extractDeliveredSecret,
  getUpstreamConfig,
  isUpstreamDryRun,
  upstreamCreateOrder,
  upstreamGetOrder,
  type UpstreamCallbackEvent,
  type UpstreamFulfillment,
  type UpstreamOrderResponse,
} from "./upstream";

export const LEGACY_PLACEHOLDER_SECRET = "已下单，请稍后查单或联系客服";

export function hasValidDeliverSecret(secret?: string | null): boolean {
  const clean = secret?.trim() || "";
  return Boolean(clean) && clean !== LEGACY_PLACEHOLDER_SECRET;
}

const inflightFulfill = new Map<string, Promise<Order | undefined>>();
let globalUpstreamBackoffUntilSec = 0;

function nowSec() {
  return Math.floor(Date.now() / 1000);
}

function nextPollDelaySec(retryAfterSec?: number | null) {
  const jitter = crypto.randomInt(1, 5);
  return Math.max(30, retryAfterSec ?? 30) + jitter;
}

type UpstreamStatePayload = {
  order_id?: number;
  order_no?: string;
  status?: string;
  fulfillment?: UpstreamFulfillment | null;
  error_code?: string;
  error_message?: string;
};

/**
 * Shared state/delivery processor used by BOTH active polling and incoming signed callbacks.
 * Idempotent: guarantees a single customer delivery & single fulfillment email even if
 * multiple callbacks and active polls return the same delivered card.
 */
export function applyUpstreamOrderState(
  orderNo: string,
  upstreamOrder: UpstreamOrder,
  data: UpstreamStatePayload,
  opts?: { retryAfterSec?: number | null },
): { order: Order | undefined; newlyDelivered: boolean } {
  const current = getOrderByNo(orderNo);
  if (!current) return { order: undefined, newlyDelivered: false };

  const alreadyDelivered =
    current.fulfill_status === "done" && hasValidDeliverSecret(current.deliver_secret);
  const upstreamId = data.order_id ?? upstreamOrder.upstream_order_id;
  const upstreamNo = data.order_no ?? upstreamOrder.upstream_order_no;
  const status = (data.status || upstreamOrder.status || "").trim();
  const tradeRef = upstreamId ? String(upstreamId) : current.daitu_trade_no;
  const deliveredSecret = extractDeliveredSecret(data.fulfillment);

  if (deliveredSecret) {
    const finalStatus =
      status === "completed" || status === "delivered" ? status : "delivered";
    updateUpstreamOrder(upstreamOrder.downstream_order_no, {
      upstream_order_id: upstreamId,
      upstream_order_no: upstreamNo,
      status: finalStatus,
      next_poll_at: 0,
      last_error: null,
    });
    if (alreadyDelivered) {
      return { order: current, newlyDelivered: false };
    }
    const updated = markOrderFulfillResult(orderNo, {
      fulfill_status: "done",
      daitu_trade_no: tradeRef,
      deliver_secret: deliveredSecret,
      fulfill_error: null,
    });
    return { order: updated, newlyDelivered: true };
  }

  // Late non-terminal notifications must never overwrite an already delivered local order
  if (alreadyDelivered) {
    updateUpstreamOrder(upstreamOrder.downstream_order_no, {
      upstream_order_id: upstreamId,
      upstream_order_no: upstreamNo,
      status: status === "refunded" || status === "partially_refunded" ? status : upstreamOrder.status,
      next_poll_at: 0,
    });
    return { order: current, newlyDelivered: false };
  }

  if (status === "canceled" || status === "refunded") {
    const errMsg =
      status === "canceled"
        ? data.error_code === "payment_failed"
          ? "上游扣款失败订单已取消（请检查货源余额后重试）"
          : "上游采购已取消，请核对货源余额或人工处理"
        : "上游采购已退款，请人工核对处理";
    updateUpstreamOrder(upstreamOrder.downstream_order_no, {
      upstream_order_id: upstreamId,
      upstream_order_no: upstreamNo,
      status,
      next_poll_at: 0,
      last_error: data.error_message || data.error_code || status,
    });
    const updated = markOrderFulfillResult(orderNo, {
      fulfill_status: "error",
      daitu_trade_no: tradeRef,
      fulfill_error: errMsg,
    });
    return { order: updated, newlyDelivered: false };
  }

  // Non-terminal (pending_payment / paid / fulfilling / partially_delivered / delivered without payload yet):
  // Respect >=30s + Retry-After before next automatic poll; prefer callback in the meantime.
  const nextAt = nowSec() + nextPollDelaySec(opts?.retryAfterSec);
  updateUpstreamOrder(upstreamOrder.downstream_order_no, {
    upstream_order_id: upstreamId,
    upstream_order_no: upstreamNo,
    status: status || "paid",
    next_poll_at: nextAt,
    last_error: null,
  });
  const updated = markOrderFulfillResult(orderNo, {
    fulfill_status: "processing",
    daitu_trade_no: tradeRef,
    fulfill_error: null,
  });
  return { order: updated, newlyDelivered: false };
}

/**
 * Handles a verified signed callback event from the upstream inside a DB transaction.
 * Deduplicates by `event_id` and commits before returning so caller only ACKs on durability.
 */
export function processUpstreamCallbackEvent(event: UpstreamCallbackEvent): {
  found: boolean;
  conflict: boolean;
  duplicate: boolean;
  newlyDelivered: boolean;
  order?: Order;
} {
  const upstreamOrder = getUpstreamOrderByDownstreamNo(event.downstream_order_no);
  if (!upstreamOrder) {
    return { found: false, conflict: false, duplicate: false, newlyDelivered: false };
  }
  if (
    upstreamOrder.upstream_order_id &&
    event.order_id &&
    upstreamOrder.upstream_order_id !== event.order_id
  ) {
    return { found: true, conflict: true, duplicate: false, newlyDelivered: false };
  }

  validateOrderSecretKey();
  const txResult = getDb().transaction(() => {
    const inserted = recordUpstreamCallbackEvent({
      eventId: event.event_id,
      orderNo: upstreamOrder.order_no,
      downstreamOrderNo: upstreamOrder.downstream_order_no,
      upstreamOrderId: event.order_id ?? null,
      status: event.status || "",
    });
    if (!inserted) {
      return { duplicate: true, newlyDelivered: false, order: getOrderByNo(upstreamOrder.order_no) };
    }
    const applied = applyUpstreamOrderState(upstreamOrder.order_no, upstreamOrder, {
      order_id: event.order_id,
      order_no: event.order_no,
      status: event.status,
      fulfillment: event.fulfillment,
    });
    return { duplicate: false, newlyDelivered: applied.newlyDelivered, order: applied.order };
  }).immediate();

  if (txResult.newlyDelivered && txResult.order && !isUpstreamDryRun()) {
    void sendOrderFulfilledEmail({
      to: txResult.order.email,
      orderNo: txResult.order.order_no,
      productName: txResult.order.product_name,
    });
  }

  return {
    found: true,
    conflict: false,
    duplicate: txResult.duplicate,
    newlyDelivered: txResult.newlyDelivered,
    order: txResult.order,
  };
}

export type FulfillOptions = {
  allowNewAttemptAfterCanceled?: boolean;
  allowRetryFromError?: boolean;
};

export function confirmPaidAndFulfill(
  orderNo: string,
  opts?: FulfillOptions,
): Promise<Order | undefined> {
  const existing = inflightFulfill.get(orderNo);
  if (existing) return existing;
  const run = runConfirmPaidAndFulfill(orderNo, opts).finally(() => {
    inflightFulfill.delete(orderNo);
  });
  inflightFulfill.set(orderNo, run);
  return run;
}

async function runConfirmPaidAndFulfill(
  orderNo: string,
  opts?: FulfillOptions,
): Promise<Order | undefined> {
  const order = getOrderByNo(orderNo);
  if (!order) throw new Error("订单不存在");
  if (order.payment_status !== "paid") throw new Error("订单尚未付款");

  if (order.fulfill_status === "done" && hasValidDeliverSecret(order.deliver_secret)) {
    return order;
  }

  validateOrderSecretKey();
  const allowRetryFromError = Boolean(
    opts?.allowRetryFromError || opts?.allowNewAttemptAfterCanceled,
  );
  if (!claimFulfillment(orderNo, allowRetryFromError)) return order;

  const fresh = getOrderByNo(orderNo)!;
  const product = getProductById(fresh.product_id);
  if (!product) {
    return markOrderFulfillResult(orderNo, {
      fulfill_status: "error",
      fulfill_error: "商品不存在",
    });
  }

  const now = nowSec();
  if (now < globalUpstreamBackoffUntilSec) {
    const existingUp = getLatestUpstreamOrder(orderNo);
    if (existingUp) {
      updateUpstreamOrder(existingUp.downstream_order_no, {
        next_poll_at: globalUpstreamBackoffUntilSec,
      });
    }
    return fresh;
  }

  try {
    let upstreamOrder = getLatestUpstreamOrder(orderNo);

    // 1. If we already have an upstream order_id on an active record, query it instead of re-creating
    if (
      upstreamOrder?.upstream_order_id &&
      (upstreamOrder.status !== "canceled" || !opts?.allowNewAttemptAfterCanceled)
    ) {
      const res = await upstreamGetOrder(upstreamOrder.upstream_order_id);
      if (res.status === 429 || res.status === 503) {
        const waitSec = res.retryAfterSec ?? (res.status === 429 ? 30 : 10);
        if (res.status === 429) globalUpstreamBackoffUntilSec = nowSec() + waitSec;
        updateUpstreamOrder(upstreamOrder.downstream_order_no, {
          next_poll_at: nowSec() + Math.max(waitSec, 30),
          last_error: `HTTP ${res.status} ${res.data?.error_code || ""}`.trim(),
        });
        return getOrderByNo(orderNo);
      }
      if (res.status === 200 && res.data?.ok) {
        const applied = applyUpstreamOrderState(orderNo, upstreamOrder, res.data, {
          retryAfterSec: res.retryAfterSec,
        });
        if (applied.newlyDelivered && applied.order && !isUpstreamDryRun()) {
          void sendOrderFulfilledEmail({
            to: applied.order.email,
            orderNo: applied.order.order_no,
            productName: applied.order.product_name,
          });
        }
        return applied.order;
      }
      console.error(
        `[fulfill] upstreamGetOrder failed order=${orderNo} id=${upstreamOrder.upstream_order_id} http=${res.status} code=${res.data?.error_code || ""}`,
      );
      updateUpstreamOrder(upstreamOrder.downstream_order_no, {
        next_poll_at: nowSec() + 35,
        last_error: res.data?.error_message || res.data?.error_code || `HTTP ${res.status}`,
      });
      return getOrderByNo(orderNo);
    }

    // 2. Need to create (or idempotently re-submit) an upstream purchase order
    if (!upstreamOrder || (upstreamOrder.status === "canceled" && opts?.allowNewAttemptAfterCanceled)) {
      const snap = await getFreshDaituStock(30_000);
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
      if (!check.skuId) {
        return markOrderFulfillResult(orderNo, {
          fulfill_status: "error",
          fulfill_error: "上游目录未找到该商品的有效 SKU，请检查商品映射",
        });
      }
      const cfg = getUpstreamConfig();
      const cdkPrefix = check.supportsCdkPrefix ? cfg.cdkPrefix.trim() : "";
      // Persist downstream_order_no & exact business params BEFORE sending POST /orders (V2 manual §5)
      upstreamOrder = ensureUpstreamOrder({
        orderNo,
        skuId: check.skuId,
        quantity: 1,
        cdkPrefix,
        callbackUrl: cfg.callbackUrl,
        allowNewAfterCanceled: Boolean(opts?.allowNewAttemptAfterCanceled),
      });
    }

    const res = await upstreamCreateOrder({
      skuId: upstreamOrder.sku_id,
      quantity: upstreamOrder.quantity,
      downstreamOrderNo: upstreamOrder.downstream_order_no,
      cdkPrefix: upstreamOrder.cdk_prefix || undefined,
      callbackUrl: upstreamOrder.callback_url || undefined,
      traceId: `${orderNo}-${Date.now()}`,
    });

    const body: Partial<UpstreamOrderResponse> = res.data || {};

    // Successful acceptance (HTTP 200 & ok: true)
    if (res.status === 200 && body.ok) {
      const applied = applyUpstreamOrderState(orderNo, upstreamOrder, body, {
        retryAfterSec: res.retryAfterSec,
      });
      if (applied.newlyDelivered && applied.order && !isUpstreamDryRun()) {
        void sendOrderFulfilledEmail({
          to: applied.order.email,
          orderNo: applied.order.order_no,
          productName: applied.order.product_name,
        });
      }
      return applied.order;
    }

    // Payment failed / insufficient balance (200 ok:false payment_failed OR 402 insufficient_balance)
    if (
      res.status === 402 ||
      body.error_code === "insufficient_balance" ||
      body.error_code === "payment_failed"
    ) {
      const isCanceled = body.status === "canceled" || res.status === 402 || body.error_code === "insufficient_balance";
      updateUpstreamOrder(upstreamOrder.downstream_order_no, {
        upstream_order_id: body.order_id ?? null,
        upstream_order_no: body.order_no ?? null,
        status: isCanceled ? "canceled" : body.status || "payment_failed",
        next_poll_at: 0,
        last_error: body.error_message || body.error_code || "insufficient_balance",
      });
      console.error(
        `[fulfill] upstream balance/payment failed order=${orderNo} http=${res.status} code=${body.error_code || ""}`,
      );
      return markOrderFulfillResult(orderNo, {
        fulfill_status: "error",
        daitu_trade_no: body.order_id ? String(body.order_id) : null,
        fulfill_error: "上游钱包余额不足或付款失败，请充值后在后台重试履约",
      });
    }

    // Idempotency conflict — stop retrying and surface for manual reconciliation
    if (
      res.status === 409 &&
      (body.error_code === "idempotency_conflict" || body.error_code === "legacy_pending_order")
    ) {
      updateUpstreamOrder(upstreamOrder.downstream_order_no, {
        status: "conflict",
        next_poll_at: 0,
        last_error: body.error_code,
      });
      console.error(`[fulfill] upstream idempotency conflict order=${orderNo} code=${body.error_code}`);
      return markOrderFulfillResult(orderNo, {
        fulfill_status: "error",
        fulfill_error: `上游幂等冲突（${body.error_code}），已暂停自动重试，请人工核对原单`,
      });
    }

    // Transient retryable errors (429 / 503 / 5xx) — keep SAME downstream_order_no & retry after backoff
    if (res.status === 429 || res.status === 503 || res.status >= 500) {
      const waitSec = res.retryAfterSec ?? (res.status === 429 ? 30 : 5);
      if (res.status === 429) globalUpstreamBackoffUntilSec = nowSec() + waitSec;
      updateUpstreamOrder(upstreamOrder.downstream_order_no, {
        status: "submitting",
        next_poll_at: nowSec() + waitSec,
        last_error: body.error_message || body.error_code || `HTTP ${res.status}`,
      });
      console.warn(
        `[fulfill] upstream transient error order=${orderNo} http=${res.status} code=${body.error_code || ""} retryAfter=${waitSec}s`,
      );
      return markOrderFulfillResult(orderNo, {
        fulfill_status: "processing",
        fulfill_error: null,
      });
    }

    // Hard business/auth error (400 / 401 / 403 / 404 / 409 insufficient_stock)
    const errCode = body.error_code || `HTTP_${res.status}`;
    const errMsg = body.error_message ? `${body.error_message}（${errCode}）` : `上游拒绝采购（${errCode}）`;
    updateUpstreamOrder(upstreamOrder.downstream_order_no, {
      status: "failed",
      next_poll_at: 0,
      last_error: errCode,
    });
    console.error(`[fulfill] upstream rejected order=${orderNo} http=${res.status} code=${errCode}`);
    return markOrderFulfillResult(orderNo, {
      fulfill_status: "error",
      fulfill_error: errMsg,
    });
  } catch (err) {
    // Network error / timeout: upstream may have already processed it — keep same downstream_order_no and retry shortly
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`[fulfill] upstream exception order=${orderNo}: ${msg}`);
    const existingUp = getLatestUpstreamOrder(orderNo);
    if (existingUp) {
      updateUpstreamOrder(existingUp.downstream_order_no, {
        next_poll_at: nowSec() + 15,
        last_error: msg.slice(0, 200),
      });
      return markOrderFulfillResult(orderNo, {
        fulfill_status: "processing",
        fulfill_error: null,
      });
    }
    return markOrderFulfillResult(orderNo, {
      fulfill_status: "error",
      fulfill_error: "上游暂未返回结果，请核对采购记录。",
    });
  }
}
