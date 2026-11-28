import { getUsdtConfig } from "./payment";
import type { TronTransfer } from "./tron";

/** ERC-20 Transfer(address indexed from, address indexed to, uint256 value) */
const TRANSFER_TOPIC =
  "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";

/** X Layer public RPC caps eth_getLogs to max 100 blocks per query (inclusive -> span <= 99). */
const MAX_BLOCK_SPAN = 99;
/** Cap per-scan chunks so cold start checks ~10 min (~600 blocks) quickly without rate limits. */
const MAX_CHUNKS_PER_SCAN = 6;
const CACHE_TTL_MS = 45 * 60_000;

type RpcResponse<T = unknown> = {
  jsonrpc?: string;
  id?: number;
  result?: T;
  error?: { code?: number; message?: string };
};

type EvmLog = {
  address?: string;
  topics?: string[];
  data?: string;
  transactionHash?: string;
  blockNumber?: string;
  removed?: boolean;
};

type EvmReceipt = {
  transactionHash?: string;
  status?: string;
  blockNumber?: string;
  logs?: EvmLog[];
};

let lastScannedBlock: number | null = null;
let lastScanAt = 0;
let inflightScan: Promise<TronTransfer[]> | null = null;
const recentCache = new Map<string, { transfer: TronTransfer; seenAt: number }>();

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

function normalizeEvmAddress(addr: string) {
  return addr.trim().toLowerCase();
}

function addressToTopic(addr: string) {
  const clean = normalizeEvmAddress(addr).replace(/^0x/, "");
  return `0x${clean.padStart(64, "0")}`;
}

function topicToAddress(topic: string) {
  const clean = topic.trim().toLowerCase().replace(/^0x/, "");
  return `0x${clean.slice(-40)}`;
}

function hexUnitsToUsdt(hexData: string, decimals = 6): number {
  if (!hexData || hexData === "0x") return 0;
  try {
    const raw = BigInt(hexData);
    const scale = BigInt(10 ** decimals);
    const whole = raw / scale;
    const frac = raw % scale;
    const combined = Number(whole) + Number(frac) / 10 ** decimals;
    return Math.round(combined * 1e6) / 1e6;
  } catch {
    return 0;
  }
}

async function rpcCall<T>(
  rpcUrl: string,
  method: string,
  params: unknown[],
): Promise<T> {
  const res = await fetch(rpcUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) {
    throw new Error(`X Layer RPC HTTP ${res.status}`);
  }
  const json = (await res.json()) as RpcResponse<T>;
  if (json.error) {
    throw new Error(`X Layer RPC error: ${json.error.message || json.error.code}`);
  }
  return json.result as T;
}

function pruneCache() {
  const cutoff = Date.now() - CACHE_TTL_MS;
  for (const [k, v] of recentCache.entries()) {
    if (v.seenAt < cutoff) recentCache.delete(k);
  }
}

function decodeTransferLog(log: EvmLog): TronTransfer | null {
  if (log.removed) return null;
  const topics = log.topics || [];
  if (topics.length < 3) return null;
  if (topics[0]?.toLowerCase() !== TRANSFER_TOPIC) return null;
  if (!log.transactionHash || !log.data) return null;

  const from = topicToAddress(topics[1]);
  const to = topicToAddress(topics[2]);
  const amountUsdt = hexUnitsToUsdt(log.data, 6);
  if (amountUsdt <= 0) return null;

  return {
    txId: log.transactionHash.toLowerCase(),
    to,
    from,
    amountUsdt,
    confirmed: true,
  };
}

/**
 * Scans recent OKX X Layer USDT0 ERC-20 Transfer logs directed to `address`.
 * Uses a rolling block cursor + 99-block chunks + 45m memory cache so public RPC
 * stays well within the 100-block eth_getLogs limit and rate limits.
 */
export async function fetchRecentXLayerUsdtTransfersTo(
  address: string,
): Promise<TronTransfer[]> {
  pruneCache();
  const now = Date.now();

  // Dedupe bursts from concurrent browser polls (3s throttle)
  if (inflightScan) return inflightScan;
  if (now - lastScanAt < 3000 && recentCache.size > 0) {
    return Array.from(recentCache.values()).map((x) => x.transfer);
  }

  inflightScan = (async () => {
    try {
      const cfg = getUsdtConfig();
      const targetAddr = normalizeEvmAddress(address);
      if (!/^0x[a-f0-9]{40}$/.test(targetAddr)) {
        return [];
      }

      const latestHex = await rpcCall<string>(cfg.rpcUrl, "eth_blockNumber", []);
      const latestBlock = parseInt(latestHex, 16);
      if (!Number.isFinite(latestBlock) || latestBlock <= 0) {
        return Array.from(recentCache.values()).map((x) => x.transfer);
      }

      const maxWindow = MAX_CHUNKS_PER_SCAN * (MAX_BLOCK_SPAN + 1);
      const startBlock =
        lastScannedBlock !== null && lastScannedBlock > latestBlock - maxWindow
          ? Math.max(0, lastScannedBlock - 5)
          : Math.max(0, latestBlock - maxWindow + 1);

      const toTopic = addressToTopic(targetAddr);
      let cursor = startBlock;
      let chunks = 0;

      while (cursor <= latestBlock && chunks < MAX_CHUNKS_PER_SCAN) {
        const chunkEnd = Math.min(latestBlock, cursor + MAX_BLOCK_SPAN);
        const logs = await rpcCall<EvmLog[]>(cfg.rpcUrl, "eth_getLogs", [
          {
            address: cfg.contract,
            fromBlock: `0x${cursor.toString(16)}`,
            toBlock: `0x${chunkEnd.toString(16)}`,
            topics: [TRANSFER_TOPIC, null, toTopic],
          },
        ]);

        for (const log of logs || []) {
          const decoded = decodeTransferLog(log);
          if (!decoded) continue;
          if (decoded.to.toLowerCase() !== targetAddr) continue;
          recentCache.set(decoded.txId, {
            transfer: decoded,
            seenAt: Date.now(),
          });
        }

        lastScannedBlock = chunkEnd;
        cursor = chunkEnd + 1;
        chunks++;
        if (cursor <= latestBlock && chunks < MAX_CHUNKS_PER_SCAN) {
          await sleep(140);
        }
      }

      lastScanAt = Date.now();
      return Array.from(recentCache.values()).map((x) => x.transfer);
    } finally {
      inflightScan = null;
    }
  })();

  return inflightScan;
}

/**
 * Verifies a single X Layer transaction hash directly via eth_getTransactionReceipt.
 * Works for any transaction age in 1 RPC call.
 */
export async function getXLayerUsdtTransferByTxId(
  txId: string,
): Promise<TronTransfer | null> {
  const raw = txId.trim();
  const normalized = raw.startsWith("0x") || raw.startsWith("0X")
    ? `0x${raw.slice(2).toLowerCase()}`
    : `0x${raw.toLowerCase()}`;

  if (!/^0x[a-f0-9]{64}$/.test(normalized)) {
    throw new Error("交易哈希格式无效（应为 0x 开头的 66 位十六进制）");
  }

  const cfg = getUsdtConfig();
  const receipt = await rpcCall<EvmReceipt | null>(
    cfg.rpcUrl,
    "eth_getTransactionReceipt",
    [normalized],
  );

  if (!receipt || !receipt.blockNumber) {
    return null; // Pending or not yet indexed
  }

  if (receipt.status && receipt.status !== "0x1") {
    throw new Error("该笔链上交易执行失败（已回滚），请核对转账记录");
  }

  const expectedContract = normalizeEvmAddress(cfg.contract);
  const expectedMerchant = normalizeEvmAddress(cfg.address);

  const matchingTransfers: TronTransfer[] = [];
  for (const log of receipt.logs || []) {
    if (!log.address || normalizeEvmAddress(log.address) !== expectedContract) {
      continue;
    }
    const decoded = decodeTransferLog({
      ...log,
      transactionHash: log.transactionHash || normalized,
    });
    if (decoded) matchingTransfers.push(decoded);
  }

  if (matchingTransfers.length === 0) {
    throw new Error(
      `未在该交易中检测到 ${cfg.networkDisplay} 的 USDT 转账记录，请确认网络与币种是否正确`,
    );
  }

  // Prefer the transfer directed to our merchant address (handles multi-hop router txs)
  const exact = matchingTransfers.find(
    (t) => normalizeEvmAddress(t.to) === expectedMerchant,
  );
  return exact || matchingTransfers[0];
}
