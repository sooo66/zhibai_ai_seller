import { env } from "./env";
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
  logIndex?: string;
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

function decodeTransferLog(log: EvmLog, blockTimestamp: number): TronTransfer | null {
  const topics = log.topics || [];
  if (log.removed || topics.length !== 3 || topics[0]?.toLowerCase() !== TRANSFER_TOPIC
      || !/^0x0{24}[a-f0-9]{40}$/i.test(topics[2])
      || !log.transactionHash || !/^0x[a-f0-9]{64}$/i.test(log.transactionHash)
      || !log.data || !/^0x[a-f0-9]{64}$/i.test(log.data)) return null;
  const amountAtomic = BigInt(log.data);
  if (amountAtomic <= 0n) return null;
  return {
    txId: log.transactionHash.toLowerCase(),
    to: topicToAddress(topics[2]),
    amountUsdt: Number(amountAtomic) / 1e6,
    amountAtomic,
    blockTimestamp,
  };
}

async function confirmedHeight(cfg: ReturnType<typeof getUsdtConfig>) {
  const chain = await rpcCall<string>(cfg.rpcUrl, "eth_chainId", []);
  if (Number(chain) !== cfg.chainId) throw new Error("收款网络配置有误");
  const depth = Number(env("XLAYER_MIN_CONFIRMATIONS", "64"));
  const latest = Number(await rpcCall<string>(cfg.rpcUrl, "eth_blockNumber", []));
  if (!Number.isSafeInteger(depth) || depth < 2 || !Number.isSafeInteger(latest)) {
    throw new Error("链上确认配置有误");
  }
  return latest - depth + 1;
}

async function blockTime(rpcUrl: string, height: string) {
  const block = await rpcCall<{ timestamp?: string } | null>(rpcUrl, "eth_getBlockByNumber", [height, false]);
  const timestamp = Number(block?.timestamp) * 1000;
  if (!Number.isSafeInteger(timestamp) || timestamp <= 0) throw new Error("无法读取链上交易时间");
  return timestamp;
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

      const latestBlock = await confirmedHeight(cfg);
      const blockTimes = new Map<string, number>();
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
          if (!log.address || normalizeEvmAddress(log.address) !== normalizeEvmAddress(cfg.contract)
              || !log.blockNumber || !log.transactionHash) continue;
          const cacheKey = `${log.transactionHash.toLowerCase()}:${log.logIndex || ""}`;
          if (recentCache.has(cacheKey)) continue;
          let timestamp = blockTimes.get(log.blockNumber);
          if (!timestamp) {
            timestamp = await blockTime(cfg.rpcUrl, log.blockNumber);
            blockTimes.set(log.blockNumber, timestamp);
          }
          const decoded = decodeTransferLog(log, timestamp);
          if (!decoded || decoded.to !== targetAddr) continue;
          recentCache.set(cacheKey, { transfer: decoded, seenAt: Date.now() });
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

  if (receipt.status !== "0x1" || receipt.transactionHash?.toLowerCase() !== normalized) {
    throw new Error("该笔链上交易执行失败（已回滚），请核对转账记录");
  }

  if (Number(receipt.blockNumber) > await confirmedHeight(cfg)) return null;
  const timestamp = await blockTime(cfg.rpcUrl, receipt.blockNumber);
  const expectedContract = normalizeEvmAddress(cfg.contract);
  const expectedMerchant = normalizeEvmAddress(cfg.address);

  const matchingTransfers: TronTransfer[] = [];
  for (const log of receipt.logs || []) {
    if (!log.address || normalizeEvmAddress(log.address) !== expectedContract) {
      continue;
    }
    const decoded = decodeTransferLog({ ...log, transactionHash: normalized }, timestamp);
    if (decoded?.to === expectedMerchant) matchingTransfers.push(decoded);
  }

  if (matchingTransfers.length !== 1) {
    throw new Error(
      `未在该交易中检测到 ${cfg.networkDisplay} 的 USDT 转账记录，请确认网络与币种是否正确`,
    );
  }

  return matchingTransfers[0];
}
