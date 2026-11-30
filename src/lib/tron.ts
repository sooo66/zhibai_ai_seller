import crypto from "node:crypto";
import { env } from "./env";
import { getUsdtConfig } from "./payment";

const TRANSFER_TOPIC = "ddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const BASE58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

export type TronTransfer = {
  txId: string;
  to: string;
  amountUsdt: number;
  amountAtomic: bigint;
  blockTimestamp: number;
};

export function tronAddress(value: string) {
  const raw = value.trim().replace(/^0x/i, "");
  if (/^41[\da-f]{40}$/i.test(raw)) return raw.toLowerCase();
  if (/^[\da-f]{40}$/i.test(raw)) return "41" + raw.toLowerCase();
  if (!/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(raw)) return null;
  let number = 0n;
  for (const char of raw) number = number * 58n + BigInt(BASE58.indexOf(char));
  const bytes = Buffer.from(number.toString(16).padStart(50, "0"), "hex");
  const address = bytes.subarray(0, 21);
  const digest = (part: Buffer) => crypto.createHash("sha256").update(part).digest();
  if (!digest(digest(address)).subarray(0, 4).equals(bytes.subarray(21))) return null;
  return address.toString("hex");
}

async function tronRequest<T>(path: string, body?: unknown): Promise<T> {
  const base = env("TRONGRID_BASE_URL", "https://api.trongrid.io").replace(/\/$/, "");
  const key = env("TRONGRID_API_KEY");
  const headers = new Headers({ Accept: "application/json" });
  if (key) headers.set("TRON-PRO-API-KEY", key);
  if (body) headers.set("Content-Type", "application/json");
  const res = await fetch(base + path, {
    method: body ? "POST" : "GET", headers,
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error("链上查询暂时不可用");
  return await res.json() as T;
}

export async function getUsdtTransferByTxId(txId: string): Promise<TronTransfer | null> {
  const tx = txId.trim().toLowerCase();
  if (!/^[\da-f]{64}$/.test(tx)) throw new Error("请输入 64 位十六进制交易哈希");

  const info = await tronRequest<{
    id?: string;
    blockTimeStamp?: number;
    receipt?: { result?: string };
    log?: { address?: string; topics?: string[]; data?: string }[];
  }>("/walletsolidity/gettransactioninfobyid", { value: tx });
  if (!info.id) return null;
  if (info.id.toLowerCase() !== tx || info.receipt?.result !== "SUCCESS" || !info.blockTimeStamp) {
    throw new Error("未找到已成功确认的交易");
  }
  const config = getUsdtConfig();
  const contract = tronAddress(config.contract);
  const merchant = tronAddress(config.address);
  if (!contract || !merchant) throw new Error("收款配置有误，请联系客服");
  const logs = (info.log || []).filter(({ address, topics, data }) =>
    Boolean(address && tronAddress(address) === contract && topics?.length === 3
      && topics[0].toLowerCase() === TRANSFER_TOPIC && /^[\da-f]{64}$/i.test(topics[2])
      && tronAddress(topics[2].slice(24)) === merchant && data && /^[\da-f]{64}$/i.test(data)));
  if (logs.length !== 1) throw new Error("未找到唯一的 USDT 收款记录，请联系客服核对");
  const amountAtomic = BigInt("0x" + logs[0].data);
  return { txId: tx, to: config.address, amountUsdt: Number(amountAtomic) / 1e6, amountAtomic, blockTimestamp: info.blockTimeStamp };
}

export async function fetchRecentUsdtTransfersTo(
  address: string,
  minTimestamp: number,
  isCandidate: (amountUsdt: number, timestamp: number) => boolean,
) {
  const params = new URLSearchParams({
    only_to: "true", only_confirmed: "true", limit: "200",
    contract_address: getUsdtConfig().contract, min_timestamp: String(minTimestamp),
    order_by: "block_timestamp,asc",
  });
  const ids = new Set<string>();
  for (let page = 0; page < 5; page++) {
    const result = await tronRequest<{
      data?: { transaction_id: string; type?: string; value: string; block_timestamp: number }[];
      meta?: { fingerprint?: string };
    }>(`/v1/accounts/${encodeURIComponent(address)}/transactions/trc20?${params}`);
    for (const row of result.data || []) {
      const amount = Number(row.value) / 1e6;
      if (row.type === "Transfer" && /^[\da-f]{64}$/i.test(row.transaction_id)
          && Number.isFinite(amount) && amount > 0 && Number.isSafeInteger(row.block_timestamp)
          && isCandidate(amount, row.block_timestamp)) {
        ids.add(row.transaction_id.toLowerCase());
      }
    }
    if (!result.meta?.fingerprint) break;
    params.set("fingerprint", result.meta.fingerprint);
  }
  return ids;
}
