import type { APIRoute } from "astro";
import { z } from "zod";
import { isAdminAuthed } from "../../../lib/admin-auth";
import {
  generateVoucherBatch,
  getProductBySlug,
  listVoucherStatsBySlug,
} from "../../../lib/db";

export const prerender = false;

export const GET: APIRoute = async ({ cookies }) => {
  if (!isAdminAuthed(cookies)) {
    return new Response(JSON.stringify({ error: "未登录" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }
  return new Response(JSON.stringify({ stats: listVoucherStatsBySlug() }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
};

const postSchema = z.object({
  slug: z.string().min(1),
  count: z.number().int().min(1).max(500).default(30),
});

export const POST: APIRoute = async ({ request, cookies }) => {
  if (!isAdminAuthed(cookies)) {
    return new Response(JSON.stringify({ error: "未登录" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }
  try {
    const body = postSchema.parse(await request.json());
    const product = getProductBySlug(body.slug);
    if (!product) {
      return new Response(JSON.stringify({ error: "商品不存在" }), {
        status: 404,
        headers: { "Content-Type": "application/json" },
      });
    }
    const batch = generateVoucherBatch(product.slug, body.count);
    return new Response(
      JSON.stringify({
        ok: true,
        ...batch,
        text: batch.codes.join("\n"),
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "生成失败";
    return new Response(JSON.stringify({ error: message }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }
};
