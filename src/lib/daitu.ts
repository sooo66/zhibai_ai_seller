import { isUpstreamDryRun, upstreamPing } from "./upstream";

export function isDaituDryRun() {
  return isUpstreamDryRun();
}

export async function daituConnect() {
  const res = await upstreamPing();
  if (res.status === 200 && res.data?.ok) {
    const balanceNum = Number(res.data.balance);
    return {
      code: 200,
      msg: "success",
      data: {
        balance: Number.isFinite(balanceNum) ? balanceNum : null,
        currency: res.data.currency || "CNY",
        userId: res.data.user_id ?? null,
        shopName: res.data.site_name || (res.data.user_id ? `上游代理 #${res.data.user_id}` : "上游供货站"),
      },
    };
  }
  return {
    code: res.status || 500,
    msg: res.data?.error_message || res.data?.error_code || `HTTP ${res.status}`,
    data: null,
  };
}
