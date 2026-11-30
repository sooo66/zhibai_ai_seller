import {
  claimVoucherForOrder, expireOpenOrders, findOrdersForChainPayment, getDb, getOrderByNo, getProductById,
  listOrdersAwaitingFulfillment, type Order,
} from "./db";
import { confirmPaymentAndFulfill } from "./payment-confirm";
import { confirmPaidAndFulfill } from "./fulfill";
import { devToolsEnabled } from "./env";
import { getUsdtConfig, paymentConfigKey } from "./payment";
import { shop16688GetOrderInfo, type Shop16688OrderSummary } from "./shop16688";
import { fetchRecentUsdtTransfersTo, getUsdtTransferByTxId, type TronTransfer } from "./tron";
import { fetchRecentXLayerUsdtTransfersTo, getXLayerUsdtTransferByTxId } from "./xlayer";

const txnUsed = (tx: string) => Boolean(getDb().prepare("SELECT 1 FROM orders WHERE lower(payment_tx_id) = lower(?)").get(tx));
const timeOf = (date: string) => Date.parse(date.replace(" ", "T") + "Z");

function amountMatches(transfer: TronTransfer, order: Order) {
  return transfer.amountAtomic === BigInt(Math.round(order.amount_usdt * 1e6));
}

async function scanChain() {
  if (devToolsEnabled()) return;
  const config = getUsdtConfig();
  const oldest = getDb().prepare(`
    SELECT min(created_at) AS created_at FROM orders
    WHERE payment_channel = 'usdt_trc20' AND payment_status IN ('pending','confirming','expired')
    AND (expires_at IS NULL OR expires_at >= datetime('now', '-20 minutes'))
  `).get() as { created_at: string | null };
  if (!oldest.created_at || config.address.includes("Your")) return;

  let transfers: TronTransfer[];
  if (config.chain === "xlayer") {
    const candidates = await fetchRecentXLayerUsdtTransfersTo(config.address);
    transfers = [];
    for (const item of candidates) {
      if (txnUsed(item.txId) || !findOrdersForChainPayment(item.amountUsdt, item.blockTimestamp).some(order => amountMatches(item, order))) continue;
      try {
        const receipt = await getXLayerUsdtTransferByTxId(item.txId);
        if (receipt) transfers.push(receipt);
      } catch (err) {
        console.warn("[payment] X Layer receipt not accepted", item.txId, err instanceof Error ? err.message : "");
      }
    }
  } else {
    const txIds = await fetchRecentUsdtTransfersTo(config.address, timeOf(oldest.created_at),
      (amount, timestamp) => findOrdersForChainPayment(amount, timestamp).length === 1);
    transfers = [];
    for (const id of txIds) {
      if (txnUsed(id)) continue;
      try {
        const receipt = await getUsdtTransferByTxId(id);
        if (receipt) transfers.push(receipt);
      } catch (err) {
        console.warn("[payment] TRON receipt not accepted", id, err instanceof Error ? err.message : "");
      }
    }
  }

  for (const transfer of transfers) {
    if (txnUsed(transfer.txId)) continue;
    const candidates = findOrdersForChainPayment(transfer.amountUsdt, transfer.blockTimestamp);
    if (candidates.length !== 1 || !amountMatches(transfer, candidates[0])) continue;
    await confirmPaymentAndFulfill({
      orderNo: candidates[0].order_no, paymentTxId: transfer.txId,
      paidAt: transfer.blockTimestamp, source: "scan",
    });
  }
}

function shopPaymentTime(order: Order, payment: Shop16688OrderSummary) {
  const goods = getProductById(order.product_id)?.shop16688_goods_no;
  const time = payment.create_time * 1000;
  if (!goods || payment.goods_no !== goods || ![1, 4, 5].includes(payment.status)
      || payment.identity?.trim().toLowerCase() !== order.email.toLowerCase()
      || !Number.isFinite(time) || time < timeOf(order.created_at)
      || Number(payment.total_amount) !== order.amount_cny || !payment.trade_no) return null;

  // A 16688 purchase has no Magfield order identifier. Ambiguous matches require review.
  const ambiguous = getDb().prepare(`SELECT 1 FROM orders WHERE order_no <> ? AND email = ? COLLATE NOCASE
    AND product_id = ? AND amount_cny = ? AND payment_channel = 'alipay_16688'
    AND payment_status IN ('pending', 'confirming', 'expired', 'manual_review')
    AND created_at <= datetime(?, 'unixepoch')
    AND (expires_at IS NULL OR expires_at > datetime(?, 'unixepoch'))`)
    .get(order.order_no, order.email, order.product_id, order.amount_cny, time / 1000, time / 1000);
  return ambiguous ? null : time;
}

let started = false;

export function startPaymentWorker() {
  if (started) return;
  started = true;
  async function run() {
    try {
      expireOpenOrders();
      const results = await Promise.allSettled([
        scanChain(),
        Promise.all(listOrdersAwaitingFulfillment().map(order => confirmPaidAndFulfill(order.order_no))),
      ]);
      for (const result of results) {
        if (result.status === "rejected") console.warn("[payment] background reconciliation failed", result.reason instanceof Error ? result.reason.message : "");
      }
    } catch (err) {
      console.warn("[payment] worker failed", err instanceof Error ? err.message : "");
    } finally {
      setTimeout(() => void run(), 10_000).unref();
    }
  }
  setTimeout(() => void run(), 0).unref();
}

export function checkOrderPayment(orderNo: string) {
  expireOpenOrders();
  const order = getOrderByNo(orderNo);
  if (!order) throw new Error("订单不存在");
  return order;
}

export async function verifyTxForOrder(orderNo: string, txId: string) {
  const order = checkOrderPayment(orderNo);
  if (order.payment_status === "paid" || order.payment_status === "manual_review") return order;
  if (order.payment_channel === "alipay_16688") {
    const requested = txId.trim();
    const result = await shop16688GetOrderInfo(requested);
    const payment = result.data;
    if (result.code === 1 && payment?.trade_no === requested && shopPaymentTime(order, payment) !== null
        && payment.cards?.length === 1) {
      const product = getProductById(order.product_id);
      if (product) {
        claimVoucherForOrder({ code: payment.cards[0].code, orderNo, productSlug: product.slug, email: order.email });
        return await confirmPaidAndFulfill(orderNo) ?? getOrderByNo(orderNo)!;
      }
    }
    throw new Error("交易无法与该订单匹配，请使用收银台提货码或联系客服");
  }

  if (order.payment_config && order.payment_config !== paymentConfigKey()) {
    throw new Error("收款配置已更新，请联系客服核对订单");
  }
  const transfer = getUsdtConfig().chain === "xlayer"
    ? await getXLayerUsdtTransferByTxId(txId)
    : await getUsdtTransferByTxId(txId);
  if (!transfer) return order;
  if (!amountMatches(transfer, order)) throw new Error("转账金额与订单不一致");
  if (findOrdersForChainPayment(transfer.amountUsdt, transfer.blockTimestamp).some(item => item.order_no !== orderNo)) {
    throw new Error("交易无法与该订单匹配，请联系客服");
  }
  return confirmPaymentAndFulfill({ orderNo, paymentTxId: transfer.txId, paidAt: transfer.blockTimestamp, source: "txid" });
}
