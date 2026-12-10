import crypto from "crypto";
import { env } from "./env";

export type UpstreamLocalizedText = Record<string, string | null | undefined>;

export type UpstreamManualFormField = {
  key: string;
  type?: string;
  required?: boolean;
  max_len?: number;
  label?: UpstreamLocalizedText;
  placeholder?: UpstreamLocalizedText;
  regex?: string;
};

export type UpstreamSku = {
  id: number;
  sku_code: string;
  spec_values?: Record<string, unknown> | null;
  price_amount: string;
  original_price?: string | null;
  member_price?: string | null;
  stock_status: "unlimited" | "in_stock" | "low_stock" | "out_of_stock" | string;
  stock_quantity: number;
  is_active: boolean;
};

export type UpstreamProduct = {
  id: number;
  category_id?: number;
  slug: string;
  title?: UpstreamLocalizedText | null;
  description?: UpstreamLocalizedText | null;
  content?: UpstreamLocalizedText | null;
  price_amount: string;
  is_active: boolean;
  fulfillment_type?: string;
  manual_form_schema?: { fields?: UpstreamManualFormField[] } | null;
  skus?: UpstreamSku[];
  updated_at?: string;
};

export type UpstreamFulfillment = {
  type?: string;
  status?: string;
  payload?: string | null;
  delivery_data?: {
    redeem_url?: string | null;
    entries?: Array<{ value?: string | null }>;
  } | null;
  delivered_at?: string | null;
};

export type UpstreamOrderResponse = {
  ok: boolean;
  order_id?: number;
  order_no?: string;
  status?: string;
  amount?: string;
  refunded_amount?: string;
  currency?: string;
  fulfillment?: UpstreamFulfillment | null;
  error_code?: string;
  error_message?: string;
  retry_after_seconds?: number;
};

export type UpstreamPingResponse = {
  ok: boolean;
  site_name?: string;
  protocol_version?: string;
  user_id?: number;
  balance?: string;
  currency?: string;
  member_level?: { id?: number; name?: UpstreamLocalizedText; slug?: string } | null;
  error_code?: string;
  error_message?: string;
};

export type UpstreamProductsResponse = {
  ok: boolean;
  items?: UpstreamProduct[];
  total?: number;
  page?: number;
  page_size?: number;
  includes_inactive?: boolean;
  error_code?: string;
  error_message?: string;
  retry_after_seconds?: number;
};

export type UpstreamCallbackEvent = {
  event_id: string;
  event: string;
  order_id: number;
  order_no: string;
  downstream_order_no: string;
  status: string;
  timestamp: number;
  fulfillment?: UpstreamFulfillment | null;
};

export type UpstreamHttpResult<T> = {
  status: number;
  retryAfterSec: number | null;
  data: T | null;
  rawText: string;
};

const UPSTREAM_API_PREFIX = "/api/v1/upstream";
export const UPSTREAM_CALLBACK_PROTOCOL_PATH = "/api/v1/upstream/callback";

export function getUpstreamConfig() {
  const baseUrl = env("UPSTREAM_BASE_URL", "https://shop.zynexus.top").replace(/\/+$/, "");
  const apiKey = env("UPSTREAM_API_KEY");
  const apiSecret = env("UPSTREAM_API_SECRET");
  const cdkPrefix = env("UPSTREAM_CDK_PREFIX");
  const explicitCallback = env("UPSTREAM_CALLBACK_URL");
  const appBase = env("APP_BASE_URL").replace(/\/+$/, "");
  const callbackUrl =
    explicitCallback ||
    (appBase.startsWith("https://") ? `${appBase}${UPSTREAM_CALLBACK_PROTOCOL_PATH}` : "");
  const dryRun =
    import.meta.env.DEV &&
    (env("UPSTREAM_FULFILL_DRY_RUN") === "1" || env("DAITU_FULFILL_DRY_RUN") === "1");
  return { baseUrl, apiKey, apiSecret, cdkPrefix, callbackUrl, dryRun };
}

export function isUpstreamConfigured() {
  const { apiKey, apiSecret } = getUpstreamConfig();
  return Boolean(apiKey && apiSecret);
}

export function isUpstreamDryRun() {
  return getUpstreamConfig().dryRun;
}

/**
 * Computes Dujiao-Next upstream HMAC-SHA256 signature.
 * Canonical string (4 lines joined by LF, no trailing LF):
 *   METHOD\nPATH\nTIMESTAMP\nBODY_MD5
 * where PATH excludes protocol/host/query string.
 */
export function signUpstreamRequest(
  secret: string,
  method: string,
  targetPathWithOptionalQuery: string,
  timestamp: number | string,
  rawBody: Buffer | Uint8Array | string = Buffer.alloc(0),
): { bodyMd5: string; signature: string } {
  const pathOnly = targetPathWithOptionalQuery.split("?")[0] || "/";
  const buf = typeof rawBody === "string" ? Buffer.from(rawBody, "utf8") : Buffer.from(rawBody);
  const bodyMd5 = crypto.createHash("md5").update(buf).digest("hex");
  const message = `${method.toUpperCase()}\n${pathOnly}\n${String(timestamp)}\n${bodyMd5}`;
  const signature = crypto
    .createHmac("sha256", Buffer.from(secret, "utf8"))
    .update(Buffer.from(message, "utf8"))
    .digest("hex");
  return { bodyMd5, signature };
}

function parseRetryAfter(headerValue: string | null, data: unknown): number | null {
  if (headerValue) {
    const n = Number(headerValue.trim());
    if (Number.isFinite(n) && n > 0) return Math.ceil(n);
    const parsedDate = Date.parse(headerValue);
    if (Number.isFinite(parsedDate)) {
      const diff = Math.ceil((parsedDate - Date.now()) / 1000);
      if (diff > 0) return diff;
    }
  }
  if (data && typeof data === "object" && "retry_after_seconds" in data) {
    const n = Number((data as { retry_after_seconds?: unknown }).retry_after_seconds);
    if (Number.isFinite(n) && n > 0) return Math.ceil(n);
  }
  return null;
}

async function upstreamRequest<T>(
  method: "GET" | "POST",
  route: string,
  payload?: Record<string, unknown>,
  timeoutMs = 15_000,
): Promise<UpstreamHttpResult<T>> {
  const { baseUrl, apiKey, apiSecret } = getUpstreamConfig();
  if (!apiKey || !apiSecret) {
    throw new Error("缺少 UPSTREAM_API_KEY / UPSTREAM_API_SECRET");
  }
  const normalizedRoute = route.startsWith("/") ? route : `/${route}`;
  const targetPath = `${UPSTREAM_API_PREFIX}${normalizedRoute}`;
  const rawBody = payload !== undefined ? Buffer.from(JSON.stringify(payload), "utf8") : Buffer.alloc(0);
  const timestamp = Math.floor(Date.now() / 1000);
  const { signature } = signUpstreamRequest(apiSecret, method, targetPath, timestamp, rawBody);

  const headers: Record<string, string> = {
    "Dujiao-Next-Api-Key": apiKey,
    "Dujiao-Next-Timestamp": String(timestamp),
    "Dujiao-Next-Signature": signature,
    Accept: "application/json",
    "User-Agent": "magfield-seller/0.3",
  };
  if (payload !== undefined) {
    headers["Content-Type"] = "application/json";
  }

  const res = await fetch(`${baseUrl}${targetPath}`, {
    method,
    headers,
    body: payload !== undefined ? rawBody : undefined,
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(timeoutMs),
  });

  const rawText = await res.text();
  let data: T | null = null;
  try {
    data = JSON.parse(rawText) as T;
  } catch {
    data = null;
  }
  const retryAfterSec = parseRetryAfter(res.headers.get("retry-after"), data);
  return { status: res.status, retryAfterSec, data, rawText };
}

export async function upstreamPing(): Promise<UpstreamHttpResult<UpstreamPingResponse>> {
  return upstreamRequest<UpstreamPingResponse>("POST", "/ping", undefined, 12_000);
}

export async function upstreamListProducts(params?: {
  page?: number;
  pageSize?: number;
  includeInactive?: boolean;
  updatedAfter?: string;
}): Promise<UpstreamHttpResult<UpstreamProductsResponse>> {
  const qs = new URLSearchParams();
  qs.set("page", String(params?.page ?? 1));
  qs.set("page_size", String(params?.pageSize ?? 50));
  if (params?.includeInactive) qs.set("include_inactive", "true");
  if (params?.updatedAfter) qs.set("updated_after", params.updatedAfter);
  return upstreamRequest<UpstreamProductsResponse>("GET", `/products?${qs.toString()}`, undefined, 15_000);
}

export async function upstreamCreateOrder(input: {
  skuId: number;
  quantity?: number;
  downstreamOrderNo: string;
  cdkPrefix?: string;
  callbackUrl?: string;
  traceId?: string;
}): Promise<UpstreamHttpResult<UpstreamOrderResponse>> {
  if (isUpstreamDryRun()) {
    return {
      status: 200,
      retryAfterSec: null,
      rawText: "",
      data: {
        ok: true,
        order_id: 900001,
        order_no: `DRY-${input.downstreamOrderNo}`,
        status: "delivered",
        amount: "0.00",
        currency: "CNY",
        fulfillment: {
          type: "auto",
          status: "delivered",
          payload: `${input.cdkPrefix || "icdk"}-DEMO-0000-0000`,
          delivery_data: { redeem_url: "https://icdk.cc/" },
        },
      },
    };
  }
  const body: Record<string, unknown> = {
    sku_id: input.skuId,
    quantity: input.quantity ?? 1,
    downstream_order_no: input.downstreamOrderNo,
  };
  if (input.cdkPrefix?.trim()) body.cdk_prefix = input.cdkPrefix.trim();
  if (input.callbackUrl?.trim()) body.callback_url = input.callbackUrl.trim();
  if (input.traceId?.trim()) body.trace_id = input.traceId.trim();
  return upstreamRequest<UpstreamOrderResponse>("POST", "/orders", body, 20_000);
}

export async function upstreamGetOrder(
  orderId: number | string,
): Promise<UpstreamHttpResult<UpstreamOrderResponse>> {
  if (isUpstreamDryRun()) {
    return {
      status: 200,
      retryAfterSec: null,
      rawText: "",
      data: {
        ok: true,
        order_id: Number(orderId) || 900001,
        order_no: `DRY-${orderId}`,
        status: "delivered",
        amount: "0.00",
        currency: "CNY",
        fulfillment: {
          type: "auto",
          status: "delivered",
          payload: "icdk-DEMO-0000-0000",
          delivery_data: { redeem_url: "https://icdk.cc/" },
        },
      },
    };
  }
  return upstreamRequest<UpstreamOrderResponse>("GET", `/orders/${encodeURIComponent(String(orderId))}`, undefined, 15_000);
}

export function verifyUpstreamCallback(
  headers: Headers,
  rawBody: Buffer,
  nowSec = Math.floor(Date.now() / 1000),
): UpstreamCallbackEvent {
  const { apiKey, apiSecret } = getUpstreamConfig();
  if (!apiKey || !apiSecret) {
    throw new Error("未配置上游回调验签密钥");
  }
  if (rawBody.byteLength > 1024 * 1024) {
    throw new Error("回调正文过大");
  }
  const receivedKey = headers.get("dujiao-next-api-key") || "";
  const receivedTs = headers.get("dujiao-next-timestamp") || "";
  const receivedSig = headers.get("dujiao-next-signature") || "";

  const keyBuf = Buffer.from(receivedKey, "utf8");
  const expectedKeyBuf = Buffer.from(apiKey, "utf8");
  if (keyBuf.length !== expectedKeyBuf.length || !crypto.timingSafeEqual(keyBuf, expectedKeyBuf)) {
    throw new Error("回调凭证不匹配");
  }
  if (!/^[0-9]{1,12}$/.test(receivedTs) || !/^[0-9a-f]{64}$/.test(receivedSig)) {
    throw new Error("回调头格式错误");
  }
  const ts = Number(receivedTs);
  if (Math.abs(nowSec - ts) > 60) {
    throw new Error("回调时间戳已过期");
  }
  const { signature: expectedSig } = signUpstreamRequest(
    apiSecret,
    "POST",
    UPSTREAM_CALLBACK_PROTOCOL_PATH,
    ts,
    rawBody,
  );
  const sigBuf = Buffer.from(receivedSig, "utf8");
  const expectedSigBuf = Buffer.from(expectedSig, "utf8");
  if (sigBuf.length !== expectedSigBuf.length || !crypto.timingSafeEqual(sigBuf, expectedSigBuf)) {
    throw new Error("回调验签失败");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody.toString("utf8"));
  } catch {
    throw new Error("回调正文不是有效 JSON");
  }
  if (!parsed || typeof parsed !== "object") {
    throw new Error("回调正文格式无效");
  }
  const event = parsed as Partial<UpstreamCallbackEvent>;
  if (event.timestamp !== ts) {
    throw new Error("回调时间戳与正文不一致");
  }
  if (typeof event.event_id !== "string" || !/^[0-9a-f]{64}$/.test(event.event_id)) {
    throw new Error("回调缺少有效事件号");
  }
  if (typeof event.downstream_order_no !== "string" || !event.downstream_order_no.trim()) {
    throw new Error("回调缺少下游订单号");
  }
  return event as UpstreamCallbackEvent;
}

export function extractDeliveredSecret(fulfillment?: UpstreamFulfillment | null): string | null {
  if (!fulfillment) return null;
  if (fulfillment.status && fulfillment.status !== "delivered") return null;
  const payload = typeof fulfillment.payload === "string" ? fulfillment.payload.trim() : "";
  const redeemUrl =
    typeof fulfillment.delivery_data?.redeem_url === "string"
      ? fulfillment.delivery_data.redeem_url.trim()
      : "";

  if (!payload) return null;
  if (redeemUrl && !payload.includes(redeemUrl)) {
    return `${payload}\n兑换网址：${redeemUrl}`;
  }
  return payload;
}

export function pickLocalizedText(
  text?: UpstreamLocalizedText | null,
): string {
  if (!text || typeof text !== "object") return "";
  return (
    text["zh-CN"] ||
    text["zh-TW"] ||
    text["en-US"] ||
    Object.values(text).find((v): v is string => typeof v === "string" && v.trim().length > 0) ||
    ""
  ).trim();
}
