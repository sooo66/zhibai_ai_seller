import { z } from "zod";

export const storefrontCopyFields = [
  { key: "summary", label: "套餐摘要", limit: 600, rows: 2 },
  { key: "delivery", label: "交付方式", limit: 600, rows: 2 },
  { key: "requirement", label: "账号要求", limit: 600, rows: 2 },
  { key: "warranty", label: "质保范围", limit: 600, rows: 2 },
  { key: "warning", label: "弹窗中的账号提醒", limit: 1000, rows: 3 },
  { key: "officialPolicyText", label: "完整商品说明与售后政策", limit: 12000, rows: 10 },
  { key: "policyNotes", label: "弹窗补充说明（每行一条）", limit: 2400, rows: 4 },
] as const;

export type StorefrontCopyKey = (typeof storefrontCopyFields)[number]["key"];
export type StorefrontCopy = Record<StorefrontCopyKey, string>;

export const storefrontCopyPatch = z.strictObject(
  Object.fromEntries(storefrontCopyFields.map(({ key, limit }) => [key, z.string().max(limit).optional()])) as
    Record<StorefrontCopyKey, z.ZodOptional<z.ZodString>>,
);

export function readStorefrontCopy(raw: string) {
  try {
    const result = storefrontCopyPatch.safeParse(JSON.parse(raw));
    return result.success ? result.data : {};
  } catch {
    return {};
  }
}
