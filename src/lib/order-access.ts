import type { User, Order } from "./db";
import { verifyQueryPassword } from "./query-password";

export function ownsOrder(order: Order, user: User | null) {
  return Boolean(user && (order.user_id === null
    ? order.email.toLowerCase() === user.email.toLowerCase()
    : order.user_id === user.id));
}

export function canAccessOrder(order: Order, user: User | null, password?: string) {
  return ownsOrder(order, user) || Boolean(password && verifyQueryPassword(password, order.query_password_hash));
}

export function orderNotFound() {
  return Response.json({ error: "找不到订单，请使用下单邮箱登录。" }, { status: 404 });
}
