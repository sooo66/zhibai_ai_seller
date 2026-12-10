import crypto from "crypto";
import Database from "better-sqlite3";
import fs from "fs";
import path from "path";
import { upsertCatalog } from "./catalog";
import type { StorefrontCopy } from "./storefront-copy";
import { env } from "./env";
import { encryptOrderSecret, isEncryptedOrderSecret } from "./order-secret";
import { hashQueryPassword } from "./query-password";
import { paymentConfigKey } from "./payment";
import { allocateUniqueUsdtAmount, getPaymentTtlMinutes } from "./usdt-amount";

export type FulfillType = "card" | "account" | "manual";

export type Product = {
  id: number;
  slug: string;
  name: string;
  summary: string;
  description: string;
  cost_cny: number;
  price_cny: number;
  daitu_code: string;
  daitu_race: string;
  shop16688_goods_no: string;
  shop16688_url: string;
  fulfill_type: FulfillType;
  channel_tag: string;
  account_warning: string;
  storefront_copy: string;
  visible: number;
  sort_order: number;
  created_at: string;
};

export type User = {
  id: number;
  email: string;
  created_at: string;
  last_login_at: string;
};

export type EmailOtpRow = {
  id: number;
  email: string;
  code_hash: string;
  attempts: number;
  expires_at: string;
  consumed_at: string | null;
  created_at: string;
};

export type PaymentStatus =
  | "pending"
  | "confirming"
  | "paid"
  | "failed"
  | "expired"
  | "manual_review";

export type UpstreamOrder = {
  downstream_order_no: string;
  order_no: string;
  sku_id: number;
  quantity: number;
  cdk_prefix: string;
  callback_url: string;
  upstream_order_id: number | null;
  upstream_order_no: string | null;
  status: string;
  next_poll_at: number;
  last_error: string | null;
  created_at: string;
  updated_at: string;
};

export type Order = {
  id: number;
  order_no: string;
  product_id: number;
  product_name: string;
  user_id: number | null;
  email: string;
  query_password_hash: string;
  amount_cny: number;
  amount_usdt: number;
  payment_status: PaymentStatus;
  fulfill_status: "none" | "processing" | "done" | "error";
  payment_channel: string;
  payment_tx_id: string | null;
  payment_config: string | null;
  shop16688_trade_no: string | null;
  expires_at: string | null;
  daitu_trade_no: string | null;
  deliver_secret: string | null;
  fulfill_error: string | null;
  created_at: string;
  paid_at: string | null;
  fulfilled_at: string | null;
};

let db: Database.Database | null = null;

function resolveDbPath() {
  const configured = env("DATABASE_PATH", "./data/zhibai.db");
  return path.isAbsolute(configured)
    ? configured
    : path.join(process.cwd(), configured);
}

function columnExists(database: Database.Database, table: string, column: string) {
  const cols = database.prepare(`PRAGMA table_info(${table})`).all() as {
    name: string;
  }[];
  return cols.some((c) => c.name === column);
}

function migrateSchema(database: Database.Database) {
  if (!columnExists(database, "orders", "payment_channel")) {
    database.exec(
      `ALTER TABLE orders ADD COLUMN payment_channel TEXT NOT NULL DEFAULT 'usdt_trc20'`,
    );
  }
  if (!columnExists(database, "orders", "payment_config")) {
    database.exec("ALTER TABLE orders ADD COLUMN payment_config TEXT");
  }
  if (!columnExists(database, "orders", "payment_tx_id")) {
    database.exec(`ALTER TABLE orders ADD COLUMN payment_tx_id TEXT`);
  }
  if (!columnExists(database, "orders", "expires_at")) {
    database.exec(`ALTER TABLE orders ADD COLUMN expires_at TEXT`);
  }
  if (!columnExists(database, "orders", "query_password_hash")) {
    database.exec(
      `ALTER TABLE orders ADD COLUMN query_password_hash TEXT NOT NULL DEFAULT ''`,
    );
  }
  if (!columnExists(database, "orders", "fulfill_started_at")) {
    database.exec("ALTER TABLE orders ADD COLUMN fulfill_started_at INTEGER");
  }
  if (!columnExists(database, "orders", "user_id")) {
    database.exec(`ALTER TABLE orders ADD COLUMN user_id INTEGER`);
  }
  if (!columnExists(database, "orders", "shop16688_trade_no")) {
    database.exec(`ALTER TABLE orders ADD COLUMN shop16688_trade_no TEXT`);
  }
  if (!columnExists(database, "products", "storefront_copy")) {
    database.exec("ALTER TABLE products ADD COLUMN storefront_copy TEXT NOT NULL DEFAULT '{}'");
  }
  if (!columnExists(database, "products", "cost_cny")) {
    database.exec(
      `ALTER TABLE products ADD COLUMN cost_cny REAL NOT NULL DEFAULT 0`,
    );
  }
  if (!columnExists(database, "products", "daitu_race")) {
    database.exec(
      `ALTER TABLE products ADD COLUMN daitu_race TEXT NOT NULL DEFAULT ''`,
    );
  }
  if (!columnExists(database, "products", "shop16688_goods_no")) {
    database.exec(
      `ALTER TABLE products ADD COLUMN shop16688_goods_no TEXT NOT NULL DEFAULT ''`,
    );
  }
  if (!columnExists(database, "products", "shop16688_url")) {
    database.exec(
      `ALTER TABLE products ADD COLUMN shop16688_url TEXT NOT NULL DEFAULT ''`,
    );
  }
  if (!columnExists(database, "products", "fulfill_type")) {
    database.exec(
      `ALTER TABLE products ADD COLUMN fulfill_type TEXT NOT NULL DEFAULT 'card'`,
    );
  }
  if (!columnExists(database, "products", "channel_tag")) {
    database.exec(
      `ALTER TABLE products ADD COLUMN channel_tag TEXT NOT NULL DEFAULT ''`,
    );
  }
  if (!columnExists(database, "products", "account_warning")) {
    database.exec(
      `ALTER TABLE products ADD COLUMN account_warning TEXT NOT NULL DEFAULT ''`,
    );
  }

  database.exec(`
    CREATE TABLE IF NOT EXISTS rate_limits (key TEXT PRIMARY KEY, attempts INTEGER NOT NULL, expires_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS idx_rate_limit_expiry ON rate_limits(expires_at);
    CREATE TABLE IF NOT EXISTS captcha_challenges (id TEXT PRIMARY KEY, answer_hash TEXT NOT NULL, expires_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS idx_captcha_expiry ON captcha_challenges(expires_at);
    CREATE TABLE IF NOT EXISTS admin_otp_steps (step INTEGER PRIMARY KEY);
    CREATE TABLE IF NOT EXISTS admin_sessions (token_hash TEXT PRIMARY KEY, expires_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      last_login_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS email_otps (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL COLLATE NOCASE,
      code_hash TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      expires_at TEXT NOT NULL,
      consumed_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS user_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      last_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY(user_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS redeem_vouchers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code_hash TEXT NOT NULL UNIQUE,
      code_hint TEXT NOT NULL DEFAULT '',
      product_slug TEXT NOT NULL,
      batch_no TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'available',
      redeemed_order_no TEXT,
      redeemed_email TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      redeemed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS upstream_orders (
      downstream_order_no TEXT PRIMARY KEY,
      order_no TEXT NOT NULL,
      sku_id INTEGER NOT NULL,
      quantity INTEGER NOT NULL DEFAULT 1,
      cdk_prefix TEXT NOT NULL DEFAULT '',
      callback_url TEXT NOT NULL DEFAULT '',
      upstream_order_id INTEGER,
      upstream_order_no TEXT,
      status TEXT NOT NULL DEFAULT 'submitting',
      next_poll_at INTEGER NOT NULL DEFAULT 0,
      last_error TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS upstream_callback_events (
      event_id TEXT PRIMARY KEY,
      order_no TEXT NOT NULL,
      downstream_order_no TEXT NOT NULL,
      upstream_order_id INTEGER,
      status TEXT NOT NULL DEFAULT '',
      received_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  database.exec(
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_payment_tx_id
     ON orders(payment_tx_id) WHERE payment_tx_id IS NOT NULL`,
  );
  database.exec(
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_shop16688_trade_no
     ON orders(shop16688_trade_no) WHERE shop16688_trade_no IS NOT NULL`,
  );
  database.exec("CREATE INDEX IF NOT EXISTS idx_payment_tx_normalized ON orders(lower(payment_tx_id))");
  database.exec(
    `CREATE INDEX IF NOT EXISTS idx_orders_email_pwd
     ON orders(email, query_password_hash)`,
  );
  database.exec(
    `CREATE INDEX IF NOT EXISTS idx_orders_email
     ON orders(email COLLATE NOCASE)`,
  );
  database.exec(
    `CREATE INDEX IF NOT EXISTS idx_orders_user_id
     ON orders(user_id)`,
  );
  database.exec(
    `CREATE INDEX IF NOT EXISTS idx_email_otps_email
     ON email_otps(email COLLATE NOCASE, id DESC)`,
  );
  database.exec(
    `CREATE INDEX IF NOT EXISTS idx_user_sessions_user
     ON user_sessions(user_id)`,
  );
  database.exec(
    `CREATE INDEX IF NOT EXISTS idx_redeem_vouchers_slug_status
     ON redeem_vouchers(product_slug, status)`,
  );
  database.exec(
    `CREATE INDEX IF NOT EXISTS idx_upstream_orders_order_no
     ON upstream_orders(order_no, created_at DESC)`,
  );
}

export function getDb() {
  if (db) return db;
  const dbPath = resolveDbPath();
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const database = new Database(dbPath);
  database.pragma("journal_mode = WAL");
  database.pragma("busy_timeout = 5000");
  database.pragma("secure_delete = ON");
  database.exec(`
    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      summary TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      price_cny REAL NOT NULL,
      daitu_code TEXT NOT NULL,
      visible INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_no TEXT NOT NULL UNIQUE,
      product_id INTEGER NOT NULL,
      product_name TEXT NOT NULL,
      email TEXT NOT NULL,
      amount_cny REAL NOT NULL,
      amount_usdt REAL NOT NULL,
      payment_status TEXT NOT NULL DEFAULT 'pending',
      fulfill_status TEXT NOT NULL DEFAULT 'none',
      payment_channel TEXT NOT NULL DEFAULT 'usdt_trc20',
      payment_tx_id TEXT,
      expires_at TEXT,
      daitu_trade_no TEXT,
      deliver_secret TEXT,
      fulfill_error TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      paid_at TEXT,
      fulfilled_at TEXT,
      FOREIGN KEY(product_id) REFERENCES products(id)
    );
  `);
  database.transaction(() => migrateSchema(database)).immediate();
  upsertCatalog(database);
  database.transaction(() => {
    const rows = database.prepare(`SELECT order_no, deliver_secret FROM orders WHERE deliver_secret IS NOT NULL
      AND deliver_secret NOT LIKE 'aes-gcm:v1:%' AND deliver_secret <> '已下单，请稍后查单或联系客服'`)
      .all() as { order_no: string; deliver_secret: string }[];
    const update = database.prepare("UPDATE orders SET deliver_secret = ? WHERE order_no = ?");
    for (const row of rows) {
      if (!isEncryptedOrderSecret(row.deliver_secret)) {
        update.run(encryptOrderSecret(row.deliver_secret, row.order_no), row.order_no);
      }
    }
  }).immediate();
  db = database;
  return db;
}

export function listVisibleProducts() {
  return getDb()
    .prepare(
      "SELECT * FROM products WHERE visible = 1 ORDER BY sort_order ASC, id ASC",
    )
    .all() as Product[];
}

export function listAllProducts() {
  return getDb()
    .prepare("SELECT * FROM products ORDER BY sort_order ASC, id ASC")
    .all() as Product[];
}

export function getProductBySlug(slug: string) {
  return getDb()
    .prepare("SELECT * FROM products WHERE slug = ?")
    .get(slug) as Product | undefined;
}

export function getProductById(id: number) {
  return getDb()
    .prepare("SELECT * FROM products WHERE id = ?")
    .get(id) as Product | undefined;
}

export function updateProduct(
  id: number,
  patch: {
    name?: string;
    summary?: string;
    description?: string;
    cost_cny?: number;
    price_cny?: number;
    shop16688_goods_no?: string;
    shop16688_url?: string;
    visible?: number | boolean;
    storefrontCopy?: Partial<StorefrontCopy>;
  },
) {
  const current = getProductById(id);
  if (!current) return null;
  const visible =
    patch.visible === undefined
      ? current.visible
      : patch.visible
        ? 1
        : 0;
  getDb()
    .prepare(
      `UPDATE products
       SET name = ?, summary = ?, description = ?, cost_cny = ?, price_cny = ?,
           shop16688_goods_no = ?, shop16688_url = ?, visible = ?,
           storefront_copy = json_patch(storefront_copy, ?)
       WHERE id = ?`,
    )
    .run(
      patch.name ?? current.name,
      patch.summary ?? current.summary,
      patch.description ?? current.description,
      patch.cost_cny ?? current.cost_cny ?? 0,
      patch.price_cny ?? current.price_cny,
      patch.shop16688_goods_no ?? current.shop16688_goods_no ?? "",
      patch.shop16688_url ?? current.shop16688_url ?? "",
      visible,
      JSON.stringify(patch.storefrontCopy ?? {}),
      id,
    );
  return getProductById(id);
}

export function updateProductShop16688BySlug(
  slug: string,
  patch: { goodsNo: string; url?: string },
) {
  const current = getProductBySlug(slug);
  if (!current) return null;
  getDb()
    .prepare(
      `UPDATE products
       SET shop16688_goods_no = ?,
           shop16688_url = CASE WHEN ? <> '' THEN ? ELSE shop16688_url END
       WHERE slug = ?`,
    )
    .run(patch.goodsNo, patch.url || "", patch.url || "", slug);
  return getProductBySlug(slug);
}

/* ---------------- Lightweight OTP User & Session Queries ---------------- */

export function upsertUserByEmail(email: string): User {
  const normalized = email.trim().toLowerCase();
  const database = getDb();
  database
    .prepare(
      `INSERT INTO users (email, created_at, last_login_at)
       VALUES (?, datetime('now'), datetime('now'))
       ON CONFLICT(email) DO UPDATE SET last_login_at = datetime('now')`,
    )
    .run(normalized);
  const user = database
    .prepare("SELECT * FROM users WHERE email = ? COLLATE NOCASE")
    .get(normalized) as User;
  // Backfill any earlier orders under the same verified email
  database
    .prepare(
      `UPDATE orders SET user_id = ?
       WHERE user_id IS NULL AND email = ? COLLATE NOCASE`,
    )
    .run(user.id, normalized);
  return user;
}

export function getLatestOtpForEmail(email: string) {
  return getDb()
    .prepare(
      `SELECT * FROM email_otps
       WHERE email = ? COLLATE NOCASE
       ORDER BY id DESC LIMIT 1`,
    )
    .get(email.trim().toLowerCase()) as EmailOtpRow | undefined;
}

export function countOtpsForEmailInLastHour(email: string): number {
  const row = getDb()
    .prepare(
      `SELECT COUNT(*) AS cnt FROM email_otps
       WHERE email = ? COLLATE NOCASE
         AND created_at >= datetime('now', '-1 hour')`,
    )
    .get(email.trim().toLowerCase()) as { cnt: number } | undefined;
  return row?.cnt ?? 0;
}

export function countOtpsSentToday(): number {
  const row = getDb()
    .prepare(
      `SELECT COUNT(*) AS cnt FROM email_otps
       WHERE created_at >= datetime('now', 'start of day')`,
    )
    .get() as { cnt: number } | undefined;
  return row?.cnt ?? 0;
}

export function createEmailOtp(input: {
  email: string;
  codeHash: string;
  ttlMinutes: number;
}) {
  const normalized = input.email.trim().toLowerCase();
  const database = getDb();
  return Number(database.prepare(
    `INSERT INTO email_otps (email, code_hash, expires_at)
     VALUES (?, ?, datetime('now', ?))`,
  ).run(normalized, input.codeHash, `+${input.ttlMinutes} minutes`).lastInsertRowid);
}

export function getActiveOtpForEmail(email: string) {
  return getDb()
    .prepare(
      `SELECT * FROM email_otps
       WHERE email = ? COLLATE NOCASE
         AND consumed_at IS NULL
         AND expires_at > datetime('now')
       ORDER BY id DESC LIMIT 1`,
    )
    .get(email.trim().toLowerCase()) as EmailOtpRow | undefined;
}

export function incrementOtpAttempts(id: number) {
  getDb()
    .prepare("UPDATE email_otps SET attempts = attempts + 1 WHERE id = ?")
    .run(id);
}

export function consumeEmailOtp(id: number) {
  return getDb()
    .prepare("UPDATE email_otps SET consumed_at = datetime('now') WHERE id = ? AND consumed_at IS NULL AND expires_at > datetime('now')")
    .run(id).changes === 1;
}

export function insertUserSession(input: {
  userId: number;
  tokenHash: string;
  ttlDays: number;
}) {
  const database = getDb();
  // Opportunistic cleanup of expired sessions
  database
    .prepare("DELETE FROM user_sessions WHERE expires_at <= datetime('now')")
    .run();
  database
    .prepare(
      `INSERT INTO user_sessions (user_id, token_hash, expires_at, last_seen_at)
       VALUES (?, ?, datetime('now', ?), datetime('now'))`,
    )
    .run(input.userId, input.tokenHash, `+${input.ttlDays} days`);
}

export function findSessionUserByTokenHash(tokenHash: string): {
  sessionId: number;
  user: User;
  lastSeenAt: string;
} | null {
  const row = getDb()
    .prepare(
      `SELECT
         s.id AS session_id,
         s.last_seen_at AS session_last_seen_at,
         u.id AS user_id,
         u.email AS user_email,
         u.created_at AS user_created_at,
         u.last_login_at AS user_last_login_at
       FROM user_sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.expires_at > datetime('now')`,
    )
    .get(tokenHash) as
    | {
        session_id: number;
        session_last_seen_at: string;
        user_id: number;
        user_email: string;
        user_created_at: string;
        user_last_login_at: string;
      }
    | undefined;
  if (!row) return null;
  return {
    sessionId: row.session_id,
    lastSeenAt: row.session_last_seen_at,
    user: {
      id: row.user_id,
      email: row.user_email,
      created_at: row.user_created_at,
      last_login_at: row.user_last_login_at,
    },
  };
}

export function touchUserSession(sessionId: number, ttlDays: number) {
  getDb()
    .prepare(
      `UPDATE user_sessions
       SET last_seen_at = datetime('now'),
           expires_at = datetime('now', ?)
       WHERE id = ?`,
    )
    .run(`+${ttlDays} days`, sessionId);
}

export function deleteUserSessionByTokenHash(tokenHash: string) {
  getDb()
    .prepare("DELETE FROM user_sessions WHERE token_hash = ?")
    .run(tokenHash);
}

/* ---------------- Order Queries ---------------- */

export function createOrder(input: {
  product: Product;
  email: string;
  userId?: number | null;
  queryPassword?: string;
  paymentChannel?: "usdt_trc20" | "alipay_16688";
}) {
  const database = getDb();
  const orderNo = `Z${crypto.randomBytes(16).toString("hex")}`;
  const channel = input.paymentChannel || "usdt_trc20";
  return database.transaction(() => {
    const amountUsdt =
      channel === "usdt_trc20"
        ? allocateUniqueUsdtAmount(database, input.product.price_cny)
        : 0;
    const ttl = getPaymentTtlMinutes();
    const queryPasswordHash = input.queryPassword
      ? hashQueryPassword(input.queryPassword)
      : "";

    database
      .prepare(
        `INSERT INTO orders (
          order_no, product_id, product_name, user_id, email, query_password_hash,
          amount_cny, amount_usdt, payment_channel, payment_config, expires_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', ?))`,
      )
      .run(
        orderNo,
        input.product.id,
        input.product.name,
        input.userId ?? null,
        input.email.trim().toLowerCase(),
        queryPasswordHash,
        input.product.price_cny,
        amountUsdt,
        channel,
        channel === "usdt_trc20" ? paymentConfigKey() : null,
        `+${ttl} minutes`,
      );
    return getOrderByNo(orderNo)!;
  }).immediate();
}

export function getOrderByNo(orderNo: string) {
  return getDb()
    .prepare("SELECT * FROM orders WHERE order_no = ?")
    .get(orderNo) as Order | undefined;
}

export function findOrdersByVerifiedEmail(email: string, userId: number, before: number, limit: number) {
  return getDb().prepare(`
    SELECT o.*, COALESCE(p.fulfill_type, 'card') AS fulfill_type
    FROM orders o LEFT JOIN products p ON p.id = o.product_id
    WHERE o.id < ? AND (o.user_id = ? OR (o.user_id IS NULL AND o.email = ? COLLATE NOCASE))
    ORDER BY o.id DESC LIMIT ?
  `).all(before, userId, email.trim().toLowerCase(), limit) as (Order & { fulfill_type: FulfillType })[];
}

export function findOrdersByEmailAndPasswordHash(
  email: string,
  queryPasswordHash: string,
) {
  return getDb()
    .prepare(
      `SELECT * FROM orders
       WHERE email = ? COLLATE NOCASE AND query_password_hash = ?
       ORDER BY id DESC`,
    )
    .all(email.trim().toLowerCase(), queryPasswordHash) as Order[];
}

export function findOrderByNoAndPasswordHash(
  orderNo: string,
  queryPasswordHash: string,
) {
  return getDb()
    .prepare(
      `SELECT * FROM orders
       WHERE order_no = ? AND query_password_hash = ?`,
    )
    .get(orderNo, queryPasswordHash) as Order | undefined;
}

export function findOrdersForChainPayment(amountUsdt: number, timestamp: number) {
  const time = new Date(timestamp).toISOString().slice(0, 19).replace("T", " ");
  return getDb().prepare(`
    SELECT * FROM orders
    WHERE payment_channel = 'usdt_trc20' AND amount_usdt = ?
      AND (payment_config IS NULL OR payment_config = ?)
      AND payment_status IN ('pending', 'confirming', 'expired')
      AND created_at <= ? AND (expires_at IS NULL OR expires_at > ?)
    LIMIT 2
  `).all(amountUsdt, paymentConfigKey(), time, time) as Order[];
}

export function listOrdersAwaitingFulfillment() {
  return getDb().prepare(`
    SELECT o.* FROM orders o
    WHERE o.payment_status = 'paid'
      AND (
        o.fulfill_status = 'none'
        OR (
          o.fulfill_status = 'processing'
          AND EXISTS (
            SELECT 1 FROM upstream_orders u
            WHERE u.order_no = o.order_no
              AND u.status IN ('submitting', 'pending_payment', 'paid', 'fulfilling', 'partially_delivered')
              AND u.next_poll_at <= unixepoch()
          )
        )
      )
    ORDER BY coalesce(o.fulfill_started_at, 0), o.id LIMIT 8
  `).all() as Order[];
}

export function getLatestUpstreamOrder(orderNo: string): UpstreamOrder | undefined {
  return getDb()
    .prepare(
      `SELECT * FROM upstream_orders
       WHERE order_no = ?
       ORDER BY rowid DESC LIMIT 1`,
    )
    .get(orderNo) as UpstreamOrder | undefined;
}

export function getUpstreamOrderByDownstreamNo(
  downstreamOrderNo: string,
): UpstreamOrder | undefined {
  return getDb()
    .prepare("SELECT * FROM upstream_orders WHERE downstream_order_no = ?")
    .get(downstreamOrderNo) as UpstreamOrder | undefined;
}

export function ensureUpstreamOrder(input: {
  orderNo: string;
  skuId: number;
  quantity?: number;
  cdkPrefix?: string;
  callbackUrl?: string;
  allowNewAfterCanceled?: boolean;
}): UpstreamOrder {
  const database = getDb();
  return database.transaction(() => {
    const existing = database
      .prepare("SELECT * FROM upstream_orders WHERE order_no = ? ORDER BY rowid DESC LIMIT 1")
      .get(input.orderNo) as UpstreamOrder | undefined;
    if (existing) {
      if (existing.status !== "canceled" || !input.allowNewAfterCanceled) {
        return existing;
      }
    }
    const countRow = database
      .prepare("SELECT COUNT(*) AS cnt FROM upstream_orders WHERE order_no = ?")
      .get(input.orderNo) as { cnt: number };
    const attempt = (countRow?.cnt ?? 0) + 1;
    const downstreamOrderNo = attempt === 1 ? input.orderNo : `${input.orderNo}-R${attempt}`;
    database
      .prepare(
        `INSERT INTO upstream_orders (
          downstream_order_no, order_no, sku_id, quantity, cdk_prefix, callback_url, status, next_poll_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'submitting', 0)`,
      )
      .run(
        downstreamOrderNo,
        input.orderNo,
        input.skuId,
        input.quantity ?? 1,
        input.cdkPrefix ?? "",
        input.callbackUrl ?? "",
      );
    return database
      .prepare("SELECT * FROM upstream_orders WHERE downstream_order_no = ?")
      .get(downstreamOrderNo) as UpstreamOrder;
  }).immediate();
}

export function updateUpstreamOrder(
  downstreamOrderNo: string,
  patch: {
    upstream_order_id?: number | null;
    upstream_order_no?: string | null;
    status?: string;
    next_poll_at?: number;
    last_error?: string | null;
  },
) {
  const current = getUpstreamOrderByDownstreamNo(downstreamOrderNo);
  if (!current) return undefined;
  getDb()
    .prepare(
      `UPDATE upstream_orders
       SET upstream_order_id = COALESCE(?, upstream_order_id),
           upstream_order_no = COALESCE(?, upstream_order_no),
           status = ?,
           next_poll_at = ?,
           last_error = ?,
           updated_at = datetime('now')
       WHERE downstream_order_no = ?`,
    )
    .run(
      patch.upstream_order_id ?? null,
      patch.upstream_order_no ?? null,
      patch.status ?? current.status,
      patch.next_poll_at !== undefined ? patch.next_poll_at : current.next_poll_at,
      patch.last_error !== undefined ? patch.last_error : current.last_error,
      downstreamOrderNo,
    );
  return getUpstreamOrderByDownstreamNo(downstreamOrderNo);
}

export function recordUpstreamCallbackEvent(input: {
  eventId: string;
  orderNo: string;
  downstreamOrderNo: string;
  upstreamOrderId?: number | null;
  status: string;
}): boolean {
  const res = getDb()
    .prepare(
      `INSERT OR IGNORE INTO upstream_callback_events (
        event_id, order_no, downstream_order_no, upstream_order_id, status
      ) VALUES (?, ?, ?, ?, ?)`,
    )
    .run(
      input.eventId,
      input.orderNo,
      input.downstreamOrderNo,
      input.upstreamOrderId ?? null,
      input.status,
    );
  return res.changes === 1;
}

/* ---------------- Redeem Vouchers (16688 Auto-Card -> Magfield Fulfill) ---------------- */

const VOUCHER_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function voucherPepper() {
  return (
    env("SESSION_SECRET") ||
    env("QUERY_PASSWORD_PEPPER") ||
    env("ADMIN_PASSWORD", "magfield-voucher-pepper")
  );
}

export function normalizeVoucherCode(raw: string) {
  return raw.trim().toUpperCase().replace(/\s+/g, "");
}

export function hashVoucherCode(rawCode: string) {
  const normalized = normalizeVoucherCode(rawCode);
  return crypto
    .createHmac("sha256", voucherPepper())
    .update(`voucher:${normalized}`)
    .digest("hex");
}

function makeRandomVoucherCode() {
  const seg = () => {
    let s = "";
    for (let i = 0; i < 4; i++) {
      s += VOUCHER_ALPHABET[crypto.randomInt(0, VOUCHER_ALPHABET.length)];
    }
    return s;
  };
  return `MF-${seg()}-${seg()}-${seg()}`;
}

export function generateVoucherBatch(productSlug: string, count: number) {
  const safeCount = Math.max(1, Math.min(500, Math.floor(count)));
  const database = getDb();
  const batchNo = `B${Date.now()}`;
  const insert = database.prepare(
    `INSERT INTO redeem_vouchers (code_hash, code_hint, product_slug, batch_no)
     VALUES (?, ?, ?, ?)`,
  );
  const codes: string[] = [];
  const tx = database.transaction(() => {
    for (let i = 0; i < safeCount; i++) {
      const code = makeRandomVoucherCode();
      const hash = hashVoucherCode(code);
      const hint = `${code.slice(0, 7)}-****-${code.slice(-4)}`;
      insert.run(hash, hint, productSlug, batchNo);
      codes.push(code);
    }
  });
  tx();
  return { batchNo, productSlug, codes };
}

export function claimVoucherForOrder(input: {
  code: string;
  orderNo: string;
  productSlug: string;
  email: string;
}): { voucherId: number; alreadyClaimed: boolean } {
  const normalized = normalizeVoucherCode(input.code);
  if (normalized.length < 8) {
    throw new Error("请输入完整的提货码（如 MF-XXXX-XXXX-XXXX）");
  }
  const codeHash = hashVoucherCode(normalized);
  const database = getDb();

  const tx = database.transaction(() => {
    const row = database
      .prepare("SELECT * FROM redeem_vouchers WHERE code_hash = ?")
      .get(codeHash) as
      | {
          id: number;
          product_slug: string;
          status: string;
          redeemed_order_no: string | null;
        }
      | undefined;

    if (!row) {
      throw new Error("提货码无效，请检查是否复制完整（不含多余空格）");
    }
    if (row.status === "void") {
      throw new Error("该提货码已作废，请联系客服核查");
    }
    if (row.product_slug !== input.productSlug) {
      throw new Error("提货码与当前套餐不匹配");
    }

    const order = getOrderByNo(input.orderNo);
    const ref = `VOUCHER:${row.id}`;
    if (!order || order.payment_channel !== "alipay_16688" || order.payment_status === "manual_review"
        || (order.payment_status === "paid" && order.payment_tx_id !== ref)) {
      throw new Error("该订单无法使用此提货码");
    }

    const mark = () => database.prepare(`UPDATE orders SET payment_status = 'paid',
      paid_at = COALESCE(paid_at, datetime('now')), payment_tx_id = ?, shop16688_trade_no = ?
      WHERE order_no = ?`).run(ref, ref, input.orderNo);
    if (row.status === "redeemed") {
      if (row.redeemed_order_no !== input.orderNo) throw new Error("该提货码已使用");
      mark();
      return { voucherId: row.id, alreadyClaimed: true };
    }

    const res = database
      .prepare(
        `UPDATE redeem_vouchers
         SET status = 'redeemed',
             redeemed_order_no = ?,
             redeemed_email = ?,
             redeemed_at = datetime('now')
         WHERE id = ? AND status = 'available'`,
      )
      .run(input.orderNo, input.email.trim().toLowerCase(), row.id);

    if (res.changes !== 1) {
      throw new Error("提货码状态已变更，请重试");
    }
    mark();
    return { voucherId: row.id, alreadyClaimed: false };
  });

  return tx.immediate();
}

export function listVoucherStatsBySlug(): Record<
  string,
  { available: number; redeemed: number }
> {
  const rows = getDb()
    .prepare(
      `SELECT product_slug, status, COUNT(*) AS cnt
       FROM redeem_vouchers
       GROUP BY product_slug, status`,
    )
    .all() as Array<{ product_slug: string; status: string; cnt: number }>;

  const out: Record<string, { available: number; redeemed: number }> = {};
  for (const r of rows) {
    if (!out[r.product_slug]) {
      out[r.product_slug] = { available: 0, redeemed: 0 };
    }
    if (r.status === "available") out[r.product_slug].available = r.cnt;
    if (r.status === "redeemed") out[r.product_slug].redeemed = r.cnt;
  }
  return out;
}

export function listOrders(limit = 100) {
  return getDb()
    .prepare("SELECT * FROM orders ORDER BY id DESC LIMIT ?")
    .all(limit) as Order[];
}

export function claimFulfillment(orderNo: string, allowRetryFromError = false) {
  return getDb().prepare(`
    UPDATE orders SET fulfill_status = 'processing', fulfill_started_at = unixepoch()
    WHERE order_no = ? AND payment_status = 'paid'
      AND (
        fulfill_status = 'none'
        OR (? = 1 AND fulfill_status = 'error')
        OR (fulfill_status = 'processing' AND (
          EXISTS (
            SELECT 1 FROM upstream_orders u
            WHERE u.order_no = orders.order_no
              AND u.status IN ('submitting', 'pending_payment', 'paid', 'fulfilling', 'partially_delivered')
              AND u.next_poll_at <= unixepoch()
          )
          OR COALESCE(fulfill_started_at, 0) < unixepoch() - 120
        ))
        OR (daitu_trade_no IS NOT NULL AND (
          fulfill_status = 'error' OR (fulfill_status = 'done'
            AND (deliver_secret IS NULL OR deliver_secret = '已下单，请稍后查单或联系客服'))
        ))
      )
  `).run(orderNo, allowRetryFromError ? 1 : 0).changes === 1;
}

export function markOrderPaid(orderNo: string, paymentTxId?: string | null) {
  getDb()
    .prepare(
      `UPDATE orders SET payment_status = 'paid', paid_at = COALESCE(paid_at, datetime('now')),
       payment_tx_id = COALESCE(?, payment_tx_id) WHERE order_no = ? AND payment_status <> 'paid'`,
    )
    .run(paymentTxId ?? null, orderNo);
  return getOrderByNo(orderNo);
}

export function expireOpenOrders() {
  getDb()
    .prepare(
      `UPDATE orders SET payment_status = 'expired'
       WHERE payment_status IN ('pending', 'confirming')
         AND expires_at IS NOT NULL
         AND expires_at <= datetime('now')`,
    )
    .run();
}

export function markOrderFulfillResult(
  orderNo: string,
  result: {
    fulfill_status: Order["fulfill_status"];
    daitu_trade_no?: string | null;
    deliver_secret?: string | null;
    fulfill_error?: string | null;
  },
) {
  getDb()
    .prepare(
      `UPDATE orders SET
        fulfill_status = ?,
        daitu_trade_no = COALESCE(?, daitu_trade_no),
        deliver_secret = COALESCE(?, deliver_secret),
        fulfill_error = ?,
        fulfill_started_at = unixepoch(),
        fulfilled_at = CASE WHEN ? = 'done' THEN datetime('now') ELSE fulfilled_at END
      WHERE order_no = ?`,
    )
    .run(
      result.fulfill_status,
      result.daitu_trade_no ?? null,
      result.deliver_secret ? encryptOrderSecret(result.deliver_secret, orderNo) : null,
      result.fulfill_error ?? null,
      result.fulfill_status,
      orderNo,
    );
  return getOrderByNo(orderNo);
}
