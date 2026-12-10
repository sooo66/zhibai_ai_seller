import { getUsdtConfig } from "../payment";
import type { PaymentProvider } from "./types";

export const usdtTrc20Provider: PaymentProvider = {
  id: "usdt_trc20",
  get label() {
    return getUsdtConfig().shortLabel;
  },
  enabled: true,
};
