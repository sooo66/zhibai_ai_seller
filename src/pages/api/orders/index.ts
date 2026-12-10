import { getUsdtConfig } from "../../../lib/payment";
import { tronAddress } from "../../../lib/tron";
import { validateOrderSecretKey } from "../../../lib/order-secret";
import { takeAttempt, clientKey } from "../../../lib/rate-limit";
import type { APIRoute } from "astro";
import { z } from "zod";
import { getSessionUser } from "../../../lib/auth";
import { evaluateProductAvailability, getFreshDaituStock } from "../../../lib/daitu-stock";
import { createOrder, getProductById } from "../../../lib/db";
import { isAlipay16688Enabled, resolveShop16688PayUrl } from "../../../lib/shop16688";

export const prerender = false;

const schema = z.object({
  productId: z.number().int().positive(),
  paymentChannel: z.enum(["usdt_trc20", "alipay_16688"]).optional().default("usdt_trc20"),
});

export const POST: APIRoute = async ({ request, cookies, clientAddress }) => {
  try {
    const user = getSessionUser(cookies);
    if (!user) {
      return new Response(
        JSON.stringify({
          error: "请先完成邮箱验证码验证后再下单",
          code: "AUTH_REQUIRED",
        }),
        { status: 401, headers: { "Content-Type": "application/json" } },
      );
    }

    if (!takeAttempt(clientKey(clientAddress, "new-orders"), 24, 60_000)
        || !takeAttempt(clientKey(String(user.id), "user-orders"), 8, 60_000)) {
      return Response.json({ error: "下单过于频繁，请稍后再试" }, { status: 429 });
    }
    const body = schema.parse(await request.json());
    const product = getProductById(body.productId);
    if (!product || !product.visible) {
      return new Response(JSON.stringify({ error: "商品不存在或未上架" }), {
        status: 404,
        headers: { "Content-Type": "application/json" },
      });
    }
    const shop16688PayUrl = body.paymentChannel === "alipay_16688" && isAlipay16688Enabled()
      ? resolveShop16688PayUrl(product) : "";
    if (body.paymentChannel === "alipay_16688" && !shop16688PayUrl) {
      return Response.json({ error: "该套餐暂不支持支付宝或微信付款" }, { status: 409 });
    }
    if (body.paymentChannel === "usdt_trc20") {
      const config = getUsdtConfig();
      const validAddress = (value: string) => config.chain === "xlayer" ? /^0x[0-9a-f]{40}$/i.test(value) : Boolean(tronAddress(value));
      if (!validAddress(config.address) || !validAddress(config.contract)) {
        return Response.json({ error: "USDT 收款暂不可用" }, { status: 503 });
      }
    }
    validateOrderSecretKey();
    const syncSnap = await getFreshDaituStock();
    const availability = evaluateProductAvailability(syncSnap, product);
    if (availability.stockCount === null) {
      return Response.json({ error: "暂时无法确认库存，请稍后再试" }, { status: 503 });
    }
    if (!availability.inStock || (availability.stockCount !== -1 && availability.stockCount <= 0)) {
      return new Response(
        JSON.stringify({
          error: availability.blockedReason
            ? "该套餐上游价格或规格调整中，暂不可下单，请刷新查看其他规格"
            : "该套餐实时库存已售罄，请刷新页面选择其他规格",
        }),
        { status: 409, headers: { "Content-Type": "application/json" } },
      );
    }
    const order = createOrder({
      product,
      email: user.email,
      userId: user.id,
      paymentChannel: body.paymentChannel,
    });

    return new Response(
      JSON.stringify({
        orderNo: order.order_no,
        paymentChannel: order.payment_channel,
        amountCny: order.amount_cny,
        amountUsdt: order.amount_usdt,
        expiresAt: order.expires_at,
        email: order.email,
        shop16688PayUrl,
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  } catch (err) {
    const message = err instanceof z.ZodError ? "请检查套餐和付款方式" : "暂时无法创建订单，请稍后重试";
    return new Response(JSON.stringify({ error: message }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }
};
