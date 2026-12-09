import crypto from "crypto";
import { isDaituDryRun } from "./daitu";
import { env } from "./env";

export type StockMap = Record<string, number>;
export type DescriptionMap = Record<string, string>;
export type DaituItemSnapshot = {
  code: string;
  name: string;
  stock: number;
  price: number | null;
  agentPrice: number | null;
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

function getIntervalMs() {
  const sec = Number(env("DAITU_SYNC_INTERVAL_SEC", "60"));
  return Number.isFinite(sec) && sec >= 15 ? sec * 1000 : DEFAULT_INTERVAL_MS;
}

function sign(data: Record<string, string | number>, appKey: string) {
  const filtered = Object.entries(data)
    .filter(([k, v]) => k !== "sign" && v !== "" && v !== undefined && v !== null)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const qs = filtered.map(([k, v]) => `${k}=${v}`).join("&");
  return crypto.createHash("md5").update(`${qs}&key=${appKey}`).digest("hex");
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
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/([\u4e00-\u9fff])(https?:\/\/)/g, "$1 $2")
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

type DaituRawItem = {
  code?: string;
  name?: string;
  stock?: number | string;
  price?: number | string;
  user_price?: number | string;
  config?: string;
  description?: string;
  desc?: string;
  content?: string;
  status?: number | string;
};

function parsePositiveNumber(v: unknown): number | null {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function parseDaituConfig(raw?: string): {
  agentPrice: number | null;
  racePrices: Record<string, number>;
} {
  const racePrices: Record<string, number> = Object.create(null);
  let agentPrice: number | null = null;
  if (typeof raw !== "string" || !raw.trim()) {
    return { agentPrice, racePrices };
  }
  let section = "";
  for (const rawLine of raw.replace(/\r\n/g, "\n").split("\n")) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#") || line.startsWith(";")) continue;
    const secMatch = line.match(/^\[(.+)\]$/);
    if (secMatch) {
      section = secMatch[1].trim().toLowerCase();
      continue;
    }
    const eqIdx = line.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    const val = parsePositiveNumber(line.slice(eqIdx + 1).trim());
    if (val === null) continue;
    if (section === "category") {
      racePrices[key] = val;
    } else if (section.includes("价格") || key.includes("代理")) {
      if (agentPrice === null || val < agentPrice) {
        agentPrice = val;
      }
    }
  }
  return { agentPrice, racePrices };
}

async function fetchDaituItems(): Promise<{
  stockByCode: StockMap;
  itemByCode: DaituItemMap;
  descriptionByCode: DescriptionMap;
} | null> {
  const baseUrl = env("DAITU_BASE_URL", "https://daituai.cc").replace(/\/$/, "");
  const appId = env("DAITU_APP_ID");
  const appKey = env("DAITU_APP_KEY");
  if (!appId || !appKey) return null;

  const payload: Record<string, string | number> = { app_id: appId };
  payload.sign = sign(payload, appKey);
  const body = new URLSearchParams();
  for (const [k, v] of Object.entries(payload)) body.set(k, String(v));

  const res = await fetch(`${baseUrl}/shared/commodity/items`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
      "User-Agent": "magfield-seller/0.2",
    },
    body,
    cache: "no-store",
    signal: AbortSignal.timeout(12_000),
  });
  const rawText = (await res.text()).replace(/^\uFEFF/, "");
  const json = JSON.parse(rawText) as {
    code?: number;
    data?: Array<{ children?: DaituRawItem[] }>;
  };
  if (json.code !== 200 || !Array.isArray(json.data)) return null;

  const stockByCode: StockMap = Object.create(null);
  const itemByCode: DaituItemMap = Object.create(null);
  const descriptionByCode: DescriptionMap = Object.create(null);
  for (const cat of json.data) {
    for (const child of cat.children || []) {
      if (!child.code) continue;
      const n = Number(child.stock);
      const disabled = child.status !== undefined && Number(child.status) === 0;
      const stock = disabled ? 0 : Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
      stockByCode[child.code] = stock;

      const parsedConfig = parseDaituConfig(child.config);
      itemByCode[child.code] = {
        code: child.code,
        name: typeof child.name === "string" ? child.name.trim() : "",
        stock,
        price: parsePositiveNumber(child.user_price) ?? parsePositiveNumber(child.price),
        agentPrice: parsedConfig.agentPrice,
        racePrices: parsedConfig.racePrices,
      };

      const rawDesc = child.description || child.desc || child.content || "";
      if (typeof rawDesc === "string" && rawDesc.trim()) {
        descriptionByCode[child.code] = htmlToPlainText(rawDesc);
      }
    }
  }
  return { stockByCode, itemByCode, descriptionByCode };
}

function isConfigured() {
  return Boolean(env("DAITU_APP_ID") && env("DAITU_APP_KEY"));
}

async function refreshNow(): Promise<DaituSyncSnapshot> {
  if (!isConfigured() || isDaituDryRun()) {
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
      const data = await fetchDaituItems();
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
  if (timerStarted || !isConfigured() || isDaituDryRun()) return;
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
  if (!isConfigured() || isDaituDryRun()) {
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
  if (!isConfigured() || isDaituDryRun()) {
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
  return snapshot.syncedAt && Date.now() - snapshot.syncedAt <= maxAgeMs
    ? snapshot
    : { ...snapshot, stockByCode: null, itemByCode: null };
}

export function getStockCount(stockMap: StockMap | null, daituCode: string): number | null {
  if (isDaituDryRun()) return 999;
  if (!stockMap) return null;
  if (!Object.hasOwn(stockMap, daituCode)) return 0;
  return Math.max(0, Math.floor(stockMap[daituCode] ?? 0));
}

export function isInStock(stockMap: StockMap | null, daituCode: string) {
  return (getStockCount(stockMap, daituCode) ?? 0) > 0;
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
  stockCount: number | null;
  upstreamCost: number | null;
  blockedReason: string | null;
};

/**
 * Evaluates whether a product is actually sellable against live Daitu data:
 * - Checks code existence and live stock > 0
 * - Checks `daitu_race` still exists in upstream `[category]` if the upstream item uses races
 * - Price circuit-breaker: blocks sale/fulfillment if upstream minimum unit cost exceeds `price_cny`
 */
export function evaluateProductAvailability(
  snapshot: Pick<DaituSyncSnapshot, "stockByCode" | "itemByCode"> | null,
  product: { daitu_code: string; daitu_race?: string | null; price_cny: number },
): ProductAvailability {
  if (isDaituDryRun()) {
    return { inStock: true, stockCount: 999, upstreamCost: null, blockedReason: null };
  }
  if (!snapshot?.stockByCode) {
    return { inStock: false, stockCount: null, upstreamCost: null, blockedReason: "上游库存暂不可用" };
  }
  const rawStock = getStockCount(snapshot.stockByCode, product.daitu_code);
  if (rawStock === null) {
    return { inStock: false, stockCount: null, upstreamCost: null, blockedReason: "上游库存暂不可用" };
  }
  const item = snapshot.itemByCode?.[product.daitu_code];
  if (rawStock <= 0 || !item) {
    return { inStock: false, stockCount: 0, upstreamCost: null, blockedReason: null };
  }

  const race = product.daitu_race?.trim() || "";
  if (race && Object.keys(item.racePrices).length > 0 && !Object.hasOwn(item.racePrices, race)) {
    return {
      inStock: false,
      stockCount: 0,
      upstreamCost: null,
      blockedReason: `上游规格「${race}」已下架或变更`,
    };
  }

  const upstreamCost = resolveDaituUnitCost(item, race);
  if (upstreamCost !== null && product.price_cny > 0 && upstreamCost > product.price_cny) {
    return {
      inStock: false,
      stockCount: 0,
      upstreamCost,
      blockedReason: `上游进价 ¥${upstreamCost} 已高于当前售价 ¥${product.price_cny}`,
    };
  }

  return {
    inStock: true,
    stockCount: rawStock,
    upstreamCost,
    blockedReason: null,
  };
}
