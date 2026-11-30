import crypto from "crypto";
import { env } from "./env";

type Dict = Record<string, string | number>;

function getConfig() {
  const baseUrl = env("DAITU_BASE_URL", "https://daituai.cc").replace(/\/$/, "");
  const appId = env("DAITU_APP_ID");
  const appKey = env("DAITU_APP_KEY");
  const dryRun = import.meta.env.DEV && env("DAITU_FULFILL_DRY_RUN") === "1";
  return { baseUrl, appId, appKey, dryRun };
}

export function isDaituDryRun() {
  return getConfig().dryRun;
}

export function signPayload(data: Dict, appKey: string) {
  const filtered = Object.entries(data)
    .filter(([k, v]) => k !== "sign" && v !== "" && v !== undefined && v !== null)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const qs = filtered.map(([k, v]) => `${k}=${v}`).join("&");
  return crypto.createHash("md5").update(`${qs}&key=${appKey}`).digest("hex");
}

async function postForm(path: string, data: Dict = {}) {
  const { baseUrl, appId, appKey } = getConfig();
  if (!appId || !appKey) {
    throw new Error("缺少 DAITU_APP_ID / DAITU_APP_KEY");
  }
  const payload: Dict = { ...data, app_id: appId };
  payload.sign = signPayload(payload, appKey);
  const body = new URLSearchParams();
  for (const [k, v] of Object.entries(payload)) {
    body.set(k, String(v));
  }
  const res = await fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
      "User-Agent": "zhibai-seller/0.1",
    },
    body,
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
  });
  const text = await res.text();
  try {
    return JSON.parse(text) as {
      code: number;
      msg?: string;
      data?: unknown;
    };
  } catch {
    throw new Error(`带土接口返回非 JSON: HTTP ${res.status}`);
  }
}

export async function daituConnect() {
  return postForm("/shared/authentication/connect");
}

function makeDaituQueryPassword(requestNo: string) {
  return `mf${crypto
    .createHash("sha256")
    .update(`daitu-pwd:${requestNo}`)
    .digest("hex")
    .slice(0, 10)}`;
}

export async function daituTrade(input: {
  sharedCode: string;
  race?: string;
  num?: number;
  contact: string;
  requestNo: string;
  password?: string;
  sampleType?: "card" | "account" | "manual";
}) {
  const { dryRun } = getConfig();
  if (dryRun) {
    return {
      code: 200,
      msg: "dry-run",
      data: {
        tradeNo: `DRY${input.requestNo}`,
        amount: "0.00",
        secret: input.sampleType === "account"
          ? "示例账号：demo@example.invalid\n密码：sample-password\n辅助邮箱：recovery@example.invalid"
          : input.sampleType === "manual"
            ? "示例人工代充订单。请在演示中核对订单号与客服说明。"
            : "示例卡密：DEMO-0000-0000\n请按页面的使用说明兑换。",
        stock: "999",
      },
    };
  }
  const reqNo =
    input.requestNo.length > 16
      ? `Z${input.requestNo.slice(-15)}`
      : input.requestNo;
  const password =
    input.password && input.password.trim().length >= 6
      ? input.password.trim()
      : makeDaituQueryPassword(input.requestNo);
  const payload: Dict = {
    shared_code: input.sharedCode,
    num: input.num ?? 1,
    contact: input.contact,
    password,
    request_no: reqNo,
    device: 0,
  };
  if (input.race?.trim()) {
    payload.race = input.race.trim();
  }
  return postForm("/shared/commodity/trade", payload);
}

export async function daituQuery(tradeNo: string) {
  return postForm("/shared/commodity/query", { tradeNo });
}
