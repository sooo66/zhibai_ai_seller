import { env } from "./env";
import { cnyToUsdtBase, getPaymentTtlMinutes } from "./usdt-amount";

export { cnyToUsdtBase, getPaymentTtlMinutes };

export type UsdtChainKind = "xlayer" | "trc20";

export function getUsdtConfig() {
  const appEnv = env("APP_ENV", "").trim().toUpperCase();
  const pick = (baseKey: string, fallback: string) =>
    (appEnv ? env(`${baseKey}_${appEnv}`) : "") || env(baseKey, fallback);

  const address = pick("USDT_ADDRESS", "TYourUsdtAddressHere").trim();
  const network = pick(
    "USDT_NETWORK",
    address.startsWith("0x") ? "USDT-XLAYER" : "USDT-TRC20",
  ).trim();
  const isXLayer =
    network.toUpperCase().includes("XLAYER") || address.startsWith("0x");
  const contract = pick(
    "USDT_CONTRACT",
    isXLayer
      ? "0x779Ded0c9e1022225f8E0630b35a9b54bE713736"
      : "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t",
  ).trim();
  const rpcUrl = pick("XLAYER_RPC_URL", "https://rpc.xlayer.tech").trim();
  const chainId = Number(pick("XLAYER_CHAIN_ID", "196")) || 196;

  return {
    address,
    network,
    chain: (isXLayer ? "xlayer" : "trc20") as UsdtChainKind,
    networkDisplay: isXLayer ? "OKX X Layer (USDT0)" : "Tron TRC-20",
    shortLabel: isXLayer ? "USDT · X Layer" : "USDT · TRC-20",
    channelSubtitle: isXLayer ? "X Layer 链上" : "TRC-20 链上",
    contract,
    rpcUrl,
    chainId,
    txPlaceholder: isXLayer ? "0x 开头的 66 位交易哈希" : "64 位交易哈希",
  };
}

export function paymentConfigKey(config = getUsdtConfig()) {
  const addresses = [config.address, config.contract].map(value => config.chain === "xlayer" ? value.toLowerCase() : value);
  return JSON.stringify([config.chain, config.chain === "xlayer" ? config.chainId : null, ...addresses]);
}

export function paymentStatusLabel(status: string) {
  switch (status) {
    case "paid":
      return "已付款";
    case "failed":
      return "失败";
    case "confirming":
      return "确认中";
    case "expired":
      return "已过期";
    case "manual_review":
      return "人工复核";
    default:
      return "待付款";
  }
}
