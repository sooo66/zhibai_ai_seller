import { env } from "./env";
import {
  isUpstreamConfigured,
  isUpstreamDryRun,
  pickLocalizedText,
  upstreamListProducts,
  type UpstreamProduct,
  type UpstreamSku,
} from "./upstream";

export type StockMap = Record<string, number>;
export type DescriptionMap = Record<string, string>;

export type DaituItemSnapshot = {
  code: string;
  productId: number;
  productSlug: string;
  skuId: number;
  skuCode: string;
  name: string;
  stock: number; // -1 = unlimited, 0 = out of stock, >0 = exact stock
  stockStatus: string;
  isActive: boolean;
  price: number | null;
  agentPrice: number | null;
  supportsCdkPrefix: boolean;
  racePrices: Record<string, number>;
};
export type DaituItemMap = Record<string, DaituItemSnapshot>;

export type DaituSyncSnapshot = {
  stockByCode: StockMap | null;
  itemByCode: DaituItemMap | null;
  descriptionByCode: DescriptionMap;
  syncedAt: number | null;
  configured: boolean;
};

const DEFAULT_INTERVAL_MS = 60_000;

let cache: {
  at: number;
  stockByCode: StockMap;
  itemByCode: DaituItemMap;
  descriptionByCode: DescriptionMap;
} | null = null;
let inflight: Promise<DaituSyncSnapshot> | null = null;
let timerStarted = false;
let backoffUntilMs = 0;

function getIntervalMs() {
  const sec = Number(env("UPSTREAM_SYNC_INTERVAL_SEC", env("DAITU_SYNC_INTERVAL_SEC", "60")));
  return Number.isFinite(sec) && sec >= 15 ? sec * 1000 : DEFAULT_INTERVAL_MS;
}

function htmlToPlainText(raw: string): string {
  return raw
    .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, "")
    .replace(
      /<a\b[^>]*href=["'](https?:\/\/[^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi,
      (_, href: string, inner: string) => {
        const text = inner.replace(/<[^>]+>/g, "").trim();
        const cleanHref = href.replace(/\/$/, "");
        if (!text) return cleanHref;
        if (
          text.includes(cleanHref) ||
          text.includes(cleanHref.replace(/^https?:\/\//, ""))
        ) {
          return text;
        }
        return `${text} (${cleanHref})`;
      },
    )
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<(ul|ol|p|div|h[1-6]|section|article|tr)\b[^>]*>/gi, "\n")
    .replace(/<\/(p|div|li|h[1-6]|tr|ul|ol|section|article)>/gi, "\n")
    .replace(/<li[^>]*>/gi, "• ")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/([\u4e00-\u9fff])(https?:\/\/)/g, "$1 $2")
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function parsePositiveNumber(v: unknown): number | null {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function normalizeUpstreamStock(product: UpstreamProduct, sku: UpstreamSku): number {
  if (!product.is_active || !sku.is_active) return 0;
  if (sku.stock_quantity === -1 && sku.stock_status === "unlimited") return -1;
  if (sku.stock_quantity === -1) return -1;
  const n = Number(sku.stock_quantity);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.floor(n);
}

function productSupportsCdkPrefix(product: UpstreamProduct): boolean {
  const fields = product.manual_form_schema?.fields;
  if (!Array.isArray(fields)) return false;
  return fields.some((f) => f && (f.key === "cdk_prefix" || f.key === "workbench_cdk_prefix"));
}

async function fetchUpstreamItems(): Promise<{
  stockByCode: StockMap;
  itemByCode: DaituItemMap;
  descriptionByCode: DescriptionMap;
} | null> {
  if (!isUpstreamConfigured()) return null;
  if (Date.now() < backoffUntilMs) return null;

  const allProducts: UpstreamProduct[] = [];
  const seenIds = new Set<number>();
  const pageSize = 50;
  let page = 1;
  let expectedTotal: number | null = null;

  while (page <= 20) {
    const res = await upstreamListProducts({ page, pageSize, includeInactive: false });
    if (res.status === 429 || res.status === 503) {
      const waitSec = res.retryAfterSec ?? (res.status === 429 ? 30 : 10);
      backoffUntilMs = Date.now() + waitSec * 1000;
      console.warn(`[upstream] catalog fetch deferred HTTP ${res.status}, retry after ${waitSec}s`);
      return null;
    }
    if (res.status === 403 || res.status === 401) {
      backoffUntilMs = Date.now() + 60_000;
      console.error(
        `[upstream] catalog auth/IP error HTTP ${res.status}: ${res.data?.error_code || ""}`,
      );
      return null;
    }
    if (res.status !== 200 || !res.data?.ok || !Array.isArray(res.data.items)) {
      return null;
    }

    if (typeof res.data.total === "number") expectedTotal = res.data.total;
    for (const item of res.data.items) {
      if (!seenIds.has(item.id)) {
        seenIds.add(item.id);
        allProducts.push(item);
      }
    }
    if (res.data.items.length < pageSize) break;
    if (expectedTotal !== null && allProducts.length >= expectedTotal) break;
    page += 1;
  }

  const stockByCode: StockMap = Object.create(null);
  const itemByCode: DaituItemMap = Object.create(null);
  const descriptionByCode: DescriptionMap = Object.create(null);

  for (const product of allProducts) {
    const title = pickLocalizedText(product.title) || product.slug;
    const rawContent = pickLocalizedText(product.content) || pickLocalizedText(product.description);
    const plainDesc = rawContent ? htmlToPlainText(rawContent) : "";
    const supportsPrefix = productSupportsCdkPrefix(product);
    const skus = Array.isArray(product.skus) ? product.skus : [];
    const activeSkus = skus.filter((s) => s.is_active);
    const primarySku = activeSkus[0] ?? skus[0];

    const registerKey = (key: string, sku: UpstreamSku) => {
      const stock = normalizeUpstreamStock(product, sku);
      const price = parsePositiveNumber(sku.price_amount) ?? parsePositiveNumber(product.price_amount);
      stockByCode[key] = stock;
      itemByCode[key] = {
        code: key,
        productId: product.id,
        productSlug: product.slug,
        skuId: sku.id,
        skuCode: sku.sku_code,
        name: title,
        stock,
        stockStatus: sku.stock_status || "",
        isActive: Boolean(product.is_active && sku.is_active),
        price,
        agentPrice: price,
        supportsCdkPrefix: supportsPrefix,
        racePrices: Object.create(null),
      };
      if (plainDesc) {
        descriptionByCode[key] = plainDesc;
      }
    };

    // Index by product.slug (canonical) and by explicit sku id ("sku:<id>" and "<id>")
    if (primarySku && product.slug) {
      registerKey(product.slug, primarySku);
    }
    for (const sku of skus) {
      registerKey(String(sku.id), sku);
      registerKey(`sku:${sku.id}`, sku);
    }
  }

  return { stockByCode, itemByCode, descriptionByCode };
}

function isConfigured() {
  return isUpstreamConfigured();
}

async function refreshNow(): Promise<DaituSyncSnapshot> {
  if (!isConfigured() || isUpstreamDryRun()) {
    return {
      stockByCode: null,
      itemByCode: null,
      descriptionByCode: {},
      syncedAt: null,
      configured: false,
    };
  }
  if (inflight) return inflight;

  inflight = (async () => {
    try {
      const data = await fetchUpstreamItems();
      if (data) {
        const now = Date.now();
        cache = {
          at: now,
          stockByCode: data.stockByCode,
          itemByCode: data.itemByCode,
          descriptionByCode: data.descriptionByCode,
        };
        return {
          stockByCode: data.stockByCode,
          itemByCode: data.itemByCode,
          descriptionByCode: data.descriptionByCode,
          syncedAt: now,
          configured: true,
        };
      }
    } catch {
      // Keep last known snapshot on transient upstream blip
    } finally {
      inflight = null;
    }
    return {
      stockByCode: cache?.stockByCode ?? null,
      itemByCode: cache?.itemByCode ?? null,
      descriptionByCode: cache?.descriptionByCode ?? {},
      syncedAt: cache?.at ?? null,
      configured: true,
    };
  })();

  return inflight;
}

/** Ensures a single periodic background refresh loop runs once credentials are configured. */
export function ensureDaituPeriodicSync() {
  if (timerStarted || !isConfigured() || isUpstreamDryRun()) return;
  timerStarted = true;
  const intervalMs = getIntervalMs();
  const handle = setInterval(() => {
    void refreshNow();
  }, intervalMs);
  if (typeof handle === "object" && "unref" in handle && typeof handle.unref === "function") {
    handle.unref();
  }
}

/** Returns latest cached stock & upstream descriptions, refreshing automatically when stale. */
export async function getDaituSyncSnapshot(opts?: { force?: boolean }): Promise<DaituSyncSnapshot> {
  if (!isConfigured() || isUpstreamDryRun()) {
    return {
      stockByCode: null,
      itemByCode: null,
      descriptionByCode: {},
      syncedAt: null,
      configured: false,
    };
  }
  ensureDaituPeriodicSync();
  const now = Date.now();
  const ttl = getIntervalMs();
  if (!opts?.force && cache && now - cache.at < ttl) {
    return {
      stockByCode: cache.stockByCode,
      itemByCode: cache.itemByCode,
      descriptionByCode: cache.descriptionByCode,
      syncedAt: cache.at,
      configured: true,
    };
  }
  return refreshNow();
}

/** Backwards-compatible stock lookup helper. */
export async function getDaituStockByCode(): Promise<StockMap | null> {
  const snap = await getDaituSyncSnapshot();
  return snap.stockByCode;
}

/**
 * Forces a fresh live stock fetch if the cache is older than `maxAgeMs` (default 5s).
 * Used at order creation and pre-payment stock gates to prevent paying for just-sold-out SKUs.
 */
export async function getFreshDaituStock(maxAgeMs = 5_000): Promise<DaituSyncSnapshot> {
  if (!isConfigured() || isUpstreamDryRun()) {
    return {
      stockByCode: null,
      itemByCode: null,
      descriptionByCode: {},
      syncedAt: null,
      configured: false,
    };
  }
  const now = Date.now();
  if (cache && now - cache.at < maxAgeMs) {
    return {
      stockByCode: cache.stockByCode,
      itemByCode: cache.itemByCode,
      descriptionByCode: cache.descriptionByCode,
      syncedAt: cache.at,
      configured: true,
    };
  }
  const snapshot = await refreshNow();
  // Per V2 manual §4: if refresh fails due to rate limit/blip, keep last confirmed stock when reasonably fresh (<= 5 min)
  const acceptableAge = Math.max(maxAgeMs, 300_000);
  return snapshot.syncedAt && Date.now() - snapshot.syncedAt <= acceptableAge
    ? snapshot
    : { ...snapshot, stockByCode: null, itemByCode: null };
}

export function getStockCount(stockMap: StockMap | null, code: string): number | null {
  if (isUpstreamDryRun()) return 999;
  if (!stockMap) return null;
  if (!Object.hasOwn(stockMap, code)) return 0;
  const raw = stockMap[code];
  if (raw === -1) return -1;
  return Math.max(0, Math.floor(raw ?? 0));
}

export function isInStock(stockMap: StockMap | null, code: string) {
  const count = getStockCount(stockMap, code);
  return count !== null && (count === -1 || count > 0);
}

export function resolveDaituUnitCost(
  item: DaituItemSnapshot | undefined,
  daituRace?: string | null,
): number | null {
  if (!item) return null;
  const race = daituRace?.trim() || "";
  if (race && Object.keys(item.racePrices).length > 0) {
    return Object.hasOwn(item.racePrices, race) ? item.racePrices[race] : null;
  }
  const candidates = [item.agentPrice, item.price].filter(
    (v): v is number => typeof v === "number" && Number.isFinite(v) && v > 0,
  );
  return candidates.length > 0 ? Math.min(...candidates) : null;
}

export type ProductAvailability = {
  inStock: boolean;
  stockCount: number | null; // -1 = unlimited, 0 = sold out, >0 = finite
  upstreamCost: number | null;
  skuId: number | null;
  supportsCdkPrefix: boolean;
  blockedReason: string | null;
};

/**
 * Evaluates whether a product is actually sellable against live upstream API data:
 * - Preserves `-1` as unlimited stock (`inStock: true`)
 * - Marks products not supplied by the upstream API as sold out (`inStock: false, stockCount: 0`)
 * - Price circuit-breaker: blocks sale/fulfillment if upstream unit price exceeds `price_cny`
 */
export function evaluateProductAvailability(
  snapshot: Pick<DaituSyncSnapshot, "stockByCode" | "itemByCode"> | null,
  product: { daitu_code: string; daitu_race?: string | null; price_cny: number },
): ProductAvailability {
  if (isUpstreamDryRun()) {
    return {
      inStock: true,
      stockCount: 999,
      upstreamCost: null,
      skuId: 1,
      supportsCdkPrefix: true,
      blockedReason: null,
    };
  }
  if (!snapshot?.stockByCode) {
    return {
      inStock: false,
      stockCount: null,
      upstreamCost: null,
      skuId: null,
      supportsCdkPrefix: false,
      blockedReason: "上游库存暂不可用",
    };
  }
  const rawStock = getStockCount(snapshot.stockByCode, product.daitu_code);
  if (rawStock === null) {
    return {
      inStock: false,
      stockCount: null,
      upstreamCost: null,
      skuId: null,
      supportsCdkPrefix: false,
      blockedReason: "上游库存暂不可用",
    };
  }
  const item = snapshot.itemByCode?.[product.daitu_code];
  if (!item || !item.isActive || (rawStock !== -1 && rawStock <= 0)) {
    return {
      inStock: false,
      stockCount: 0,
      upstreamCost: item ? resolveDaituUnitCost(item, product.daitu_race) : null,
      skuId: item?.skuId ?? null,
      supportsCdkPrefix: item?.supportsCdkPrefix ?? false,
      blockedReason: null,
    };
  }

  const upstreamCost = resolveDaituUnitCost(item, product.daitu_race);
  if (upstreamCost !== null && product.price_cny > 0 && upstreamCost > product.price_cny) {
    return {
      inStock: false,
      stockCount: 0,
      upstreamCost,
      skuId: item.skuId,
      supportsCdkPrefix: item.supportsCdkPrefix,
      blockedReason: `上游进价 ¥${upstreamCost} 已高于当前售价 ¥${product.price_cny}`,
    };
  }

  return {
    inStock: true,
    stockCount: rawStock,
    upstreamCost,
    skuId: item.skuId,
    supportsCdkPrefix: item.supportsCdkPrefix,
    blockedReason: null,
  };
}
