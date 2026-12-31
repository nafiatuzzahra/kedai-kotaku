import settings from "../src/data/Setting.js";
import {
  clearAdminSessionCookie,
  createPasswordRecord,
  createAdminSessionCookie,
  json,
  requireAdmin,
  verifyAdminCredentials,
} from "./auth.js";
import { calculateOrder, canTransitionOrder, STATUS } from "./domain.js";
import {
  formatOrderMessages,
  getTelegramEvent,
  parseTelegramAction,
  roleNames,
  validateTelegramRoleIds,
} from "./telegram.js";
import {
  createMidtransSnapToken,
  getMidtransTransactionStatus,
  midtransSnapJsUrl,
  midtransStatus,
  verifyMidtransSignature,
} from "./midtrans.js";

const orderWindowSeconds = 600;
const orderLimitPerWindow = 5;
const privilegedAdminRoles = new Set(["developer", "owner"]);

const defaultStoreConfig = {
  ordersOpen: true,
  paymentMode: "manual",
  manualQrisUrl: "/qris-manual.png",
  minimumDeliveryItems: settings.minimumDeliveryItems,
  deliveryLocations: settings.deliveryLocations,
  storeCoordinates: settings.storeCoordinates,
  deliveryBaseFee: settings.deliveryBaseFee,
  deliveryPerKm: settings.deliveryPerKm,
};

function mapOrderRow(row) {
  return {
    orderNumber: row.order_number,
    customerName: row.customer_name,
    customerPhone: row.customer_phone,
    serviceMode: row.service_mode,
    deliveryAddress: row.delivery_address,
    deliveryLocation: row.delivery_location,
    deliveryLatitude: row.delivery_latitude,
    deliveryLongitude: row.delivery_longitude,
    items: JSON.parse(row.items_json),
    subtotal: row.subtotal,
    shippingFee: row.shipping_fee,
    platformFee: row.platform_fee,
    total: row.total,
    paymentMode: row.is_midtrans === 1 ? "automatic" : row.payment_mode,
    paymentMethod: row.payment_method || "qris",
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function telegramApi(env, method, parameters) {
  if (!env.TELEGRAM_BOT_TOKEN) throw new Error("TELEGRAM_BOT_TOKEN belum dikonfigurasi.");
  const response = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(parameters),
  });
  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error(`Telegram ${method} mengembalikan respons yang tidak valid.`);
  }
  if (!response.ok || result.ok !== true) {
    throw new Error(`Telegram ${method} gagal: ${result.description || response.statusText}.`);
  }
  return result.result;
}

async function roleChatIds(db, role) {
  const rows = await db.prepare("SELECT chat_id FROM telegram_role_chats WHERE role = ? ORDER BY chat_id").bind(role).all();
  return rows.results.map((row) => row.chat_id);
}

async function notifyRole(db, env, role, messages, replyMarkup) {
  const chatIds = await roleChatIds(db, role);
  if (!chatIds.length) {
    console.error("Telegram role has no configured chat IDs", { role });
    return { warning: true };
  }
  let warning = false;
  for (const chatId of chatIds) {
    for (let index = 0; index < messages.length; index += 1) {
      try {
        await telegramApi(env, "sendMessage", {
          chat_id: chatId,
          text: messages[index],
          ...(replyMarkup && index === messages.length - 1 ? { reply_markup: replyMarkup } : {}),
        });
      } catch (error) {
        console.error("Telegram notification failed", { role, message: error.message });
        warning = true;
        break;
      }
    }
  }
  return { warning };
}

function orderKeyboard(action, orderNumber, label) {
  return {
    inline_keyboard: [[{
      text: label,
      callback_data: `${action}:${orderNumber}`,
    }]],
  };
}

async function notifyNewOrder(db, env, order) {
  return notifyRole(
    db,
    env,
    "admin",
    formatOrderMessages(order, "admin"),
    order.paymentMode === "manual" && order.status === STATUS.pending
      ? orderKeyboard("pay", order.orderNumber, "Tandai Lunas")
      : undefined,
  );
}

async function notifyOrderStatus(db, env, orderNumber, status) {
  const row = await db.prepare(`
    SELECT order_number, customer_name, customer_phone, service_mode, delivery_address,
      delivery_location, delivery_latitude, delivery_longitude, items_json, subtotal, shipping_fee, total, payment_mode, is_midtrans, payment_method, status,
      created_at, updated_at
    FROM orders WHERE order_number = ?
  `).bind(orderNumber).first();
  if (!row) {
    console.error("Telegram status notification skipped: order not found", { orderNumber });
    return { warning: true };
  }
  const order = mapOrderRow(row);
  order.status = status;
  return notifyRole(db, env, "admin", formatOrderMessages(order, "admin"));
}

function secretsMatch(expected, actual) {
  if (!expected || !actual) return false;
  const expectedBytes = new TextEncoder().encode(expected);
  const actualBytes = new TextEncoder().encode(actual);
  if (expectedBytes.length !== actualBytes.length) return false;
  let difference = 0;
  for (let index = 0; index < expectedBytes.length; index += 1) {
    difference |= expectedBytes[index] ^ actualBytes[index];
  }
  return difference === 0;
}

function isApiPath(pathname) {
  return pathname === "/api" || pathname.startsWith("/api/");
}

async function readJson(request, maxBytes = 20_000) {
  const declaredLength = Number(request.headers.get("content-length") || 0);
  if (declaredLength > maxBytes) {
    const error = new Error("Ukuran data terlalu besar.");
    error.status = 413;
    throw error;
  }
  const text = await request.text();
  if (new TextEncoder().encode(text).byteLength > maxBytes) {
    const error = new Error("Ukuran data terlalu besar.");
    error.status = 413;
    throw error;
  }
  try {
    return JSON.parse(text);
  } catch {
    const error = new Error("Format permintaan tidak valid.");
    error.status = 400;
    throw error;
  }
}

async function rateLimitAdminLogin(db, env, request) {
  if (typeof env.ADMIN_SESSION_SECRET !== "string" || env.ADMIN_SESSION_SECRET.length < 32) {
    const error = new Error("Login admin belum dikonfigurasi dengan aman.");
    error.status = 503;
    throw error;
  }
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(env.ADMIN_SESSION_SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const clientIp = request.headers.get("CF-Connecting-IP") || "local";
  const digest = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(clientIp)));
  const ipHash = [...digest].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  const now = Math.floor(Date.now() / 1000);
  const windowStart = Math.floor(now / 900) * 900;
  await db.prepare("DELETE FROM admin_login_attempts WHERE window_start < ?").bind(now - 86_400).run();
  const result = await db.prepare(`
    INSERT INTO admin_login_attempts (ip_hash, window_start, attempts)
    VALUES (?, ?, 1)
    ON CONFLICT(ip_hash) DO UPDATE SET
      attempts = CASE
        WHEN admin_login_attempts.window_start = excluded.window_start THEN admin_login_attempts.attempts + 1
        ELSE 1
      END,
      window_start = excluded.window_start
    RETURNING attempts
  `).bind(ipHash, windowStart).first();
  if (result.attempts > 10) {
    const error = new Error("Terlalu banyak percobaan login. Tunggu beberapa menit sebelum mencoba lagi.");
    error.status = 429;
    throw error;
  }
}

async function loginAdmin(request, db, env) {
  const origin = request.headers.get("origin");
  if (origin !== new URL(request.url).origin) {
    return json({ error: "Asal permintaan tidak diizinkan." }, 403);
  }
  await rateLimitAdminLogin(db, env, request);
  const body = await readJson(request, 2_000);
  if (
    typeof body.username !== "string"
    || body.username.length > 100
    || typeof body.password !== "string"
    || body.password.length > 200
    || (body.expectedRole !== undefined && !["developer", "owner", "operator"].includes(body.expectedRole))
  ) {
    return json({ error: "Nama pengguna atau kata sandi salah." }, 401);
  }
  const identity = await verifyAdminCredentials(db, body.username, body.password, env, body.expectedRole || null);
  if (!identity) {
    return json({ error: "Nama pengguna atau kata sandi salah." }, 401);
  }
  const response = json({ authenticated: true });
  const headers = new Headers(response.headers);
  headers.set("set-cookie", await createAdminSessionCookie(identity, request, env));
  return new Response(response.body, { status: response.status, headers });
}

function requireSameOrigin(request, url) {
  return request.headers.get("origin") === url.origin;
}

function requireDatabase(env) {
  if (!env.DB) {
    const error = new Error("Layanan pemesanan belum tersedia.");
    error.status = 503;
    throw error;
  }
  return env.DB;
}

async function storeConfig(db) {
  const row = await db.prepare("SELECT value_json FROM settings WHERE key = 'store'").first();
  if (!row) return { ...defaultStoreConfig };
  return { ...defaultStoreConfig, ...JSON.parse(row.value_json) };
}

async function publicMenu(db) {
  const [rows, config] = await Promise.all([
    db.prepare("SELECT id, menu_json, available FROM menu_items ORDER BY rowid").all(),
    storeConfig(db),
  ]);
  if (!rows.results.length) {
    return json({ error: "Katalog sedang disiapkan." }, 503);
  }
  return json({
    items: rows.results.map((row) => ({ ...JSON.parse(row.menu_json), available: row.available === 1 })),
    ordersOpen: config.ordersOpen,
    paymentMode: config.paymentMode,
    manualQrisUrl: config.manualQrisUrl,
    storeCoordinates: config.storeCoordinates,
    deliveryBaseFee: config.deliveryBaseFee,
    deliveryPerKm: config.deliveryPerKm,
  });
}

async function rateLimitOrder(db, env, phone, request) {
  if (!env.ORDER_RATE_LIMIT_SECRET) {
    const error = new Error("Pembatas spam belum dikonfigurasi.");
    error.status = 503;
    throw error;
  }
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(env.ORDER_RATE_LIMIT_SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const windowStart = Math.floor(Date.now() / 1000 / orderWindowSeconds) * orderWindowSeconds;
  const identifiers = [{ value: `phone:${phone}`, limit: orderLimitPerWindow }];
  const clientIp = request.headers.get("CF-Connecting-IP");
  if (clientIp) identifiers.push({ value: `ip:${clientIp}`, limit: 15 });

  for (const identifier of identifiers) {
    const digest = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(identifier.value)));
    const bucketHash = [...digest].map((byte) => byte.toString(16).padStart(2, "0")).join("");
    const result = await db.prepare(`
      INSERT INTO order_rate_limits (phone_hash, window_start, order_count)
      VALUES (?, ?, 1)
      ON CONFLICT(phone_hash) DO UPDATE SET
        order_count = CASE
          WHEN order_rate_limits.window_start = excluded.window_start THEN order_rate_limits.order_count + 1
          ELSE 1
        END,
        window_start = excluded.window_start
      RETURNING order_count
    `).bind(bucketHash, windowStart).first();
    if (result.order_count > identifier.limit) {
      const error = new Error("Terlalu banyak percobaan pemesanan. Coba lagi beberapa saat.");
      error.status = 429;
      throw error;
    }
  }
}

async function createOrder(request, db, env) {
  const body = await readJson(request);
  if (typeof body.website !== "string" || body.website.trim()) {
    const error = new Error("Permintaan tidak dapat diproses.");
    error.status = 400;
    throw error;
  }
  const config = await storeConfig(db);
  if (!config.ordersOpen) {
    const error = new Error("Pemesanan sedang ditutup.");
    error.status = 409;
    throw error;
  }
  const catalogRows = await db.prepare("SELECT id, menu_json, available FROM menu_items").all();
  const catalog = catalogRows.results.map((row) => ({
    data: JSON.parse(row.menu_json),
    available: row.available === 1,
  }));
  const order = calculateOrder(body, catalog, config);
  await rateLimitOrder(db, env, order.customerPhone, request);

  const now = new Date().toISOString();
  const randomPart = crypto.randomUUID().replace(/-/g, "").slice(0, 10).toUpperCase();
  const orderNumber = `KK-${Date.now().toString(36).toUpperCase()}-${randomPart}`;
  const eventId = crypto.randomUUID();
  const isMidtrans = order.paymentMethod !== "cash" && config.paymentMode === "automatic";
  const paymentMode = isMidtrans ? "automatic" : "manual";
  const savedOrder = {
    ...order,
    orderNumber,
    paymentMode,
    status: STATUS.pending,
    createdAt: now,
    manualQrisUrl: config.manualQrisUrl,
  };
  const snap = isMidtrans ? await createMidtransSnapToken(env, savedOrder) : null;
  const statements = [
    db.prepare(`
      INSERT INTO orders (
        order_number, customer_name, customer_phone, service_mode, delivery_address,
        delivery_location, items_json, subtotal, shipping_fee, platform_fee, total, payment_mode, is_midtrans,
        payment_method, status, created_at, updated_at, delivery_latitude, delivery_longitude
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'manual', ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      orderNumber,
      order.customerName,
      order.customerPhone,
      order.serviceMode,
      order.deliveryAddress,
      order.deliveryLocation,
      JSON.stringify(order.items),
      order.subtotal,
      order.shippingFee,
      order.platformFee,
      order.total,
      isMidtrans ? 1 : 0,
      order.paymentMethod,
      STATUS.pending,
      now,
      now,
      order.deliveryLatitude,
      order.deliveryLongitude,
    ),
    db.prepare(`
      INSERT INTO order_events (id, order_number, old_status, new_status, actor, created_at)
      VALUES (?, ?, NULL, ?, 'customer', ?)
    `).bind(eventId, orderNumber, STATUS.pending, now),
  ];
  await db.batch(statements);
  let notificationWarning;
  try {
    notificationWarning = (await notifyNewOrder(db, env, savedOrder)).warning;
  } catch (error) {
    console.error("New order Telegram notification failed", { message: error.message });
    notificationWarning = true;
  }
  return json({
    ...savedOrder,
    ...(snap ? {
      snapToken: snap.snapToken,
      snapRedirectUrl: snap.snapRedirectUrl,
      snapJsUrl: midtransSnapJsUrl(env.MIDTRANS_IS_PRODUCTION === "true"),
      snapClientKey: env.MIDTRANS_CLIENT_KEY,
    } : {}),
    notificationWarning,
  }, 201);
}

async function publicOrderStatus(db, orderNumber) {
  const row = await db.prepare("SELECT order_number, status FROM orders WHERE order_number = ?")
    .bind(orderNumber).first();
  if (!row) return json({ error: "Pesanan tidak ditemukan." }, 404);
  return json({ orderNumber: row.order_number, status: row.status });
}

async function adminOrders(db, identity) {
  const rows = await db.prepare(`
    SELECT order_number, customer_name, customer_phone, service_mode, delivery_address,
      delivery_location, delivery_latitude, delivery_longitude, items_json, subtotal, shipping_fee, platform_fee, total, payment_mode, is_midtrans,
      payment_method, status,
      created_at, updated_at
    FROM orders ORDER BY created_at DESC LIMIT 100
  `).all();
  return json(rows.results.map((row) => ({
    orderNumber: row.order_number,
    customerName: row.customer_name,
    customerPhone: row.customer_phone,
    serviceMode: row.service_mode,
    deliveryAddress: row.delivery_address,
    deliveryLocation: row.delivery_location,
    deliveryLatitude: row.delivery_latitude,
    deliveryLongitude: row.delivery_longitude,
    items: JSON.parse(row.items_json),
    subtotal: row.subtotal,
    shippingFee: row.shipping_fee,
    ...(privilegedAdminRoles.has(identity.role) ? { platformFee: row.platform_fee } : {}),
    total: row.total,
    paymentMode: row.is_midtrans === 1 ? "automatic" : row.payment_mode,
    paymentMethod: row.payment_method || "qris",
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  })));
}

async function adminSummary(db) {
  const todayJakarta = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(new Date());
  const summary = await db.prepare(`
    SELECT COUNT(*) AS order_count,
      COALESCE(SUM(CASE WHEN status IN ('LUNAS', 'SELESAI') THEN total ELSE 0 END), 0) AS sales_total,
      COALESCE(SUM(CASE WHEN status IN ('LUNAS', 'SELESAI') THEN platform_fee ELSE 0 END), 0) AS platform_fee_total
    FROM orders
    WHERE date(created_at, '+7 hours') = ?
  `).bind(todayJakarta).first();
  return json({
    date: todayJakarta,
    orderCount: summary.order_count,
    salesTotal: summary.sales_total,
    platformFeeTotal: summary.platform_fee_total,
  });
}

async function adminMonthlyReport(db, month) {
  if (typeof month !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    return json({ error: "Bulan laporan harus berformat YYYY-MM." }, 400);
  }
  const monthStart = `${month}-01`;
  const rows = await db.prepare(`
    SELECT order_number, created_at, service_mode, total, platform_fee, status
    FROM orders
    WHERE status IN ('LUNAS', 'SELESAI')
      AND date(created_at, '+7 hours') >= ?
      AND date(created_at, '+7 hours') < date(?, '+1 month')
    ORDER BY created_at ASC
  `).bind(monthStart, monthStart).all();
  const orders = rows.results.map((row) => ({
    orderNumber: row.order_number,
    createdAt: row.created_at,
    serviceMode: row.service_mode,
    total: Number(row.total),
    platformFee: Number(row.platform_fee || 0),
    status: row.status,
  }));
  return json({
    month,
    orderCount: orders.length,
    salesTotal: orders.reduce((sum, order) => sum + order.total, 0),
    platformFeeTotal: orders.reduce((sum, order) => sum + order.platformFee, 0),
    orders,
  });
}

async function changeOrderStatus(db, orderNumber, status, actor, allowAlready = false) {
  const current = await db.prepare("SELECT status FROM orders WHERE order_number = ?").bind(orderNumber).first();
  if (!current) {
    const error = new Error("Pesanan tidak ditemukan.");
    error.status = 404;
    throw error;
  }
  if (allowAlready && current.status === status) {
    return { orderNumber, status, updatedAt: null, changed: false };
  }
  if (!canTransitionOrder(current.status, status)) {
    const error = new Error("Perubahan status pesanan tidak diizinkan.");
    error.status = 409;
    throw error;
  }
  const now = new Date().toISOString();
  const [result] = await db.batch([
    db.prepare(`
      UPDATE orders SET status = ?, updated_at = ?
      WHERE order_number = ? AND status = ?
    `).bind(status, now, orderNumber, current.status),
    db.prepare(`
      INSERT INTO order_events (id, order_number, old_status, new_status, actor, created_at)
      SELECT ?, ?, ?, ?, ?, ? WHERE changes() > 0
    `).bind(crypto.randomUUID(), orderNumber, current.status, status, actor, now),
  ]);
  if (!result.meta.changes) {
    const error = new Error("Status pesanan berubah. Muat ulang daftar pesanan.");
    error.status = 409;
    throw error;
  }
  return { orderNumber, status, updatedAt: now, changed: true };
}

async function updateOrderStatus(request, db, env, orderNumber, identity) {
  const { status } = await readJson(request, 2_000);
  if (!Object.values(STATUS).includes(status)) {
    const error = new Error("Status pesanan tidak valid.");
    error.status = 400;
    throw error;
  }
  const roleCanSetStatus = identity.role === "developer"
    || (identity.role === "owner" && status !== STATUS.paid)
    || (identity.role === "operator" && [STATUS.paid, STATUS.cancelled].includes(status));
  if (!roleCanSetStatus) {
    return json({
      error: identity.role === "owner"
        ? "Owner tidak dapat menandai pembayaran lunas."
        : "Operasional hanya dapat menandai lunas atau membatalkan pesanan.",
    }, 403);
  }
  const result = await changeOrderStatus(db, orderNumber, status, identity.username);
  let notificationWarning;
  try {
    notificationWarning = (await notifyOrderStatus(db, env, orderNumber, status)).warning;
  } catch (error) {
    console.error("Order status Telegram notification failed", { message: error.message });
    notificationWarning = true;
  }
  return json({ ...result, notificationWarning });
}

async function adminMenu(db) {
  const rows = await db.prepare("SELECT id, category, menu_json, available FROM menu_items ORDER BY rowid").all();
  return json(rows.results.map((row) => ({
    ...JSON.parse(row.menu_json),
    available: row.available === 1,
  })));
}

async function updateMenuItem(request, db, menuId) {
  const body = await readJson(request, 5_000);
  if (typeof body.available !== "boolean" || !body.prices || typeof body.prices !== "object" || Array.isArray(body.prices)) {
    const error = new Error("Perubahan menu tidak valid.");
    error.status = 400;
    throw error;
  }
  const row = await db.prepare("SELECT menu_json FROM menu_items WHERE id = ?").bind(menuId).first();
  if (!row) {
    const error = new Error("Menu tidak ditemukan.");
    error.status = 404;
    throw error;
  }
  const data = JSON.parse(row.menu_json);
  const validVariantIds = new Set(data.variants.map((variant) => variant.id));
  for (const [variantId, price] of Object.entries(body.prices)) {
    if (!validVariantIds.has(variantId) || !Number.isSafeInteger(price) || price < 0 || price > 10_000_000) {
      const error = new Error("Harga varian tidak valid.");
      error.status = 400;
      throw error;
    }
  }
  data.variants = data.variants.map((variant) => (
    Object.hasOwn(body.prices, variant.id) ? { ...variant, price: body.prices[variant.id] } : variant
  ));
  await db.prepare(`
    UPDATE menu_items SET menu_json = ?, available = ?, updated_at = ? WHERE id = ?
  `).bind(JSON.stringify(data), body.available ? 1 : 0, new Date().toISOString(), menuId).run();
  return json({ ...data, available: body.available });
}

async function updateStoreSettings(request, db) {
  const body = await readJson(request, 5_000);
  if (
    typeof body.ordersOpen !== "boolean"
    || typeof body.manualQrisUrl !== "string"
    || !["manual", "automatic"].includes(body.paymentMode)
  ) {
    const error = new Error("Pengaturan tidak valid.");
    error.status = 400;
    throw error;
  }
  if (
    !body.storeCoordinates
    || typeof body.storeCoordinates.latitude !== "number"
    || typeof body.storeCoordinates.longitude !== "number"
    || body.storeCoordinates.latitude < -90
    || body.storeCoordinates.latitude > 90
    || body.storeCoordinates.longitude < -180
    || body.storeCoordinates.longitude > 180
  ) {
    const error = new Error("Koordinat toko tidak valid.");
    error.status = 400;
    throw error;
  }
  const manualQrisUrl = body.manualQrisUrl.trim();
  if (manualQrisUrl && !manualQrisUrl.startsWith("/")) {
    let parsed;
    try {
      parsed = new URL(manualQrisUrl);
    } catch {
      const error = new Error("URL gambar QRIS tidak valid.");
      error.status = 400;
      throw error;
    }
    if (parsed.protocol !== "https:") {
      const error = new Error("URL gambar QRIS harus menggunakan HTTPS.");
      error.status = 400;
      throw error;
    }
  } else if (manualQrisUrl.startsWith("//")) {
    const error = new Error("URL gambar QRIS tidak valid.");
    error.status = 400;
    throw error;
  }
  const config = {
    ...defaultStoreConfig,
    ordersOpen: body.ordersOpen,
    paymentMode: body.paymentMode,
    manualQrisUrl,
    storeCoordinates: body.storeCoordinates || defaultStoreConfig.storeCoordinates,
    deliveryBaseFee: Number.isFinite(Number(body.deliveryBaseFee))
      ? Math.max(0, Math.round(Number(body.deliveryBaseFee)))
      : defaultStoreConfig.deliveryBaseFee,
    deliveryPerKm: Number.isFinite(Number(body.deliveryPerKm))
      ? Math.max(0, Math.round(Number(body.deliveryPerKm)))
      : defaultStoreConfig.deliveryPerKm,
  };
  await db.prepare(`
    INSERT INTO settings (key, value_json, updated_at) VALUES ('store', ?, ?)
    ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at
  `).bind(JSON.stringify(config), new Date().toISOString()).run();
  return json(config);
}

async function getAdminTelegramRoles(db, env) {
  const rows = await db.prepare("SELECT role, chat_id FROM telegram_role_chats ORDER BY role, chat_id").all();
  const roles = Object.fromEntries(roleNames.map((role) => [role, []]));
  for (const row of rows.results) roles[row.role].push(row.chat_id);
  return json({
    roles,
    credentialsConfigured: Boolean(
      env.TELEGRAM_BOT_TOKEN && isValidTelegramWebhookSecret(env.TELEGRAM_WEBHOOK_SECRET),
    ),
  });
}

async function saveAdminTelegramRoles(request, db) {
  const body = await readJson(request, 10_000);
  let roles;
  try {
    roles = validateTelegramRoleIds(body.roles);
  } catch (error) {
    error.status = 400;
    throw error;
  }
  const statements = [db.prepare("DELETE FROM telegram_role_chats")];
  const createdAt = new Date().toISOString();
  for (const role of roleNames) {
    for (const chatId of roles[role]) {
      statements.push(db.prepare(`
        INSERT INTO telegram_role_chats (chat_id, role, created_at) VALUES (?, ?, ?)
      `).bind(chatId, role, createdAt));
    }
  }
  await db.batch(statements);
  return json({ roles });
}

async function setupTelegramWebhook(request, env) {
  if (!env.TELEGRAM_BOT_TOKEN || !isValidTelegramWebhookSecret(env.TELEGRAM_WEBHOOK_SECRET)) {
    const error = new Error("Secret Telegram belum dikonfigurasi.");
    error.status = 503;
    throw error;
  }
  const webhook = new URL("/api/webhooks/telegram", new URL(request.url).origin);
  if (webhook.protocol !== "https:") {
    const error = new Error("Webhook Telegram hanya dapat dipasang pada URL HTTPS.");
    error.status = 400;
    throw error;
  }
  const url = webhook.toString();
  await telegramApi(env, "setWebhook", {
    url,
    secret_token: env.TELEGRAM_WEBHOOK_SECRET,
    allowed_updates: ["message", "callback_query"],
  });
  return json({ configured: true, webhookUrl: url });
}

async function answerTelegramCallback(env, callback, text) {
  if (!callback?.id) return;
  await telegramApi(env, "answerCallbackQuery", {
    callback_query_id: callback.id,
    text,
    show_alert: false,
  });
}

async function midtransWebhook(request, db, env) {
  if (!env.MIDTRANS_SERVER_KEY) {
    return json({ error: "Midtrans belum dikonfigurasi." }, 503);
  }
  const notification = await readJson(request, 32_000);
  if (!await verifyMidtransSignature(env.MIDTRANS_SERVER_KEY, notification)) {
    return json({ error: "Signature tidak valid." }, 401);
  }
  const result = await applyMidtransNotification(db, env, notification);
  if (result.notificationWarning) {
    return json({ error: "Notifikasi Telegram gagal; Midtrans dapat mencoba ulang." }, 503);
  }
  return json({ ok: true });
}

async function verifyMidtransPayment(db, env, orderNumber) {
  const order = await db.prepare(`
    SELECT order_number, total, status, is_midtrans FROM orders WHERE order_number = ?
  `).bind(orderNumber).first();
  if (!order) return json({ error: "Pesanan tidak ditemukan." }, 404);
  if (Number(order.is_midtrans) !== 1) {
    return json({ error: "Pesanan ini tidak menggunakan Midtrans." }, 400);
  }
  if (order.status === STATUS.paid || order.status === STATUS.complete) {
    return json({ status: order.status });
  }

  const notification = await getMidtransTransactionStatus(env, orderNumber);
  if (notification.order_id !== orderNumber) {
    const error = new Error("Order ID pada respons Midtrans tidak cocok.");
    error.status = 502;
    throw error;
  }
  if (Number(notification.gross_amount) !== Number(order.total)) {
    const error = new Error("Nominal pembayaran Midtrans tidak cocok dengan pesanan.");
    error.status = 502;
    throw error;
  }
  const result = await applyMidtransNotification(db, env, notification);
  return json({
    status: result.status,
    notificationWarning: result.notificationWarning,
  });
}

async function applyMidtransNotification(db, env, notification) {
  const row = await db.prepare(`
    SELECT order_number, total, status FROM orders WHERE order_number = ?
  `).bind(notification.order_id).first();
  if (!row) return { status: null, notificationWarning: false };
  if (Number(notification.gross_amount) !== Number(row.total)) {
    const error = new Error("Nominal pembayaran tidak cocok.");
    error.status = 400;
    throw error;
  }
  const targetStatus = midtransStatus(notification.transaction_status, notification.fraud_status);
  if (!targetStatus) {
    console.log("Midtrans webhook is not a final payment status", {
      orderNumber: row.order_number,
      transactionStatus: notification.transaction_status,
    });
    return { status: row.status, notificationWarning: false };
  }
  const statusChanged = row.status !== targetStatus;
  if (statusChanged) {
    const now = new Date().toISOString();
    await db.batch([
      db.prepare(`
        UPDATE orders
        SET status = ?, midtrans_transaction_id = ?, midtrans_status = ?, updated_at = ?
        WHERE order_number = ?
      `).bind(targetStatus, notification.transaction_id || null, notification.transaction_status, now, row.order_number),
      db.prepare(`
        INSERT INTO order_events (id, order_number, old_status, new_status, actor, created_at)
        VALUES (?, ?, ?, ?, 'midtrans', ?)
      `).bind(crypto.randomUUID(), row.order_number, row.status, targetStatus, now),
    ]);
  }
  if (!statusChanged && targetStatus !== STATUS.paid) {
    return { status: targetStatus, notificationWarning: false };
  }
  const notificationResult = await notifyOrderStatus(db, env, row.order_number, targetStatus);
  if (notificationResult.warning) {
    console.error("Midtrans status notification could not be sent to Telegram", {
      orderNumber: row.order_number,
      status: targetStatus,
    });
  } else {
    console.log("Midtrans status notification sent to Telegram", {
      orderNumber: row.order_number,
      status: targetStatus,
    });
  }
  return { status: targetStatus, notificationWarning: notificationResult.warning };
}

async function telegramWebhook(request, db, env) {
  if (!secretsMatch(env.TELEGRAM_WEBHOOK_SECRET, request.headers.get("X-Telegram-Bot-Api-Secret-Token"))) {
    return json({ error: "Webhook tidak diizinkan." }, 401);
  }
  const update = await readJson(request, 32_000);
  if (!update || typeof update !== "object" || !Number.isSafeInteger(update.update_id)) {
    return json({ error: "Update Telegram tidak valid." }, 400);
  }
  const event = getTelegramEvent(update);
  if (!event) return json({ ok: true });

  if (event.callback) {
    const action = parseTelegramAction(event.callback.data);
    if (!action) {
      await answerTelegramCallback(env, event.callback, "Aksi tidak dikenali.");
      return json({ ok: true });
    }
    const requiredRole = "admin";
    const authorization = await db.prepare(`
      SELECT 1 AS allowed FROM telegram_role_chats WHERE chat_id = ? AND role = ?
    `).bind(event.chatId, requiredRole).first();
    if (!authorization) {
      await answerTelegramCallback(env, event.callback, "Chat ini tidak memiliki izin untuk aksi tersebut.");
      return json({ ok: true });
    }

    const targetStatus = action.action === "pay" ? STATUS.paid : STATUS.complete;
    const orderRow = await db.prepare("SELECT is_midtrans FROM orders WHERE order_number = ?")
      .bind(action.orderNumber).first();
    if (!orderRow) {
      await answerTelegramCallback(env, event.callback, "Pesanan tidak ditemukan.");
      return json({ ok: true });
    }
    if (action.action === "pay" && orderRow?.is_midtrans === 1) {
      await answerTelegramCallback(env, event.callback, "Pembayaran otomatis tidak dapat dilunasi lewat tombol manual.");
      return json({ ok: true });
    }

    let result;
    try {
      result = await changeOrderStatus(db, action.orderNumber, targetStatus, `telegram:${requiredRole}`, true);
    } catch (error) {
      if (error.status === 404 || error.status === 409) {
        await answerTelegramCallback(env, event.callback, error.message);
        return json({ ok: true });
      }
      throw error;
    }
    if (!result.changed) {
      await answerTelegramCallback(env, event.callback, "Status pesanan ini sudah diperbarui.");
      return json({ ok: true });
    }
    let notificationWarning;
    try {
      notificationWarning = (await notifyOrderStatus(db, env, action.orderNumber, targetStatus)).warning;
    } catch (error) {
      console.error("Telegram callback status notification failed", { message: error.message });
      notificationWarning = true;
    }
    await answerTelegramCallback(
      env,
      event.callback,
      notificationWarning ? "Status berubah, tetapi sebagian notifikasi gagal dikirim." : `Pesanan ditandai ${targetStatus}.`,
    );
    return json({ ok: true });
  }

  if (event.text.trim().split(/\s+/, 1)[0] === "/start") {
    await telegramApi(env, "sendMessage", {
      chat_id: event.chatId,
      text: `Chat ID privat Anda: ${event.chatId}`,
    });
  }
  return json({ ok: true });
}

function isValidTelegramWebhookSecret(secret) {
  return typeof secret === "string" && /^[A-Za-z0-9_-]{1,256}$/.test(secret);
}

async function routeApi(request, env) {
  const url = new URL(request.url);
  const { pathname } = url;
  const method = request.method.toUpperCase();
  const db = requireDatabase(env);

  if (pathname === "/api/admin/login" && method === "POST") return loginAdmin(request, db, env);

  if (pathname === "/api/webhooks/telegram" && method === "POST") {
    return telegramWebhook(request, db, env);
  }
  if (pathname === "/api/webhooks/midtrans" && method === "POST") {
    return midtransWebhook(request, db, env);
  }
  if (pathname === "/api/menu" && method === "GET") return publicMenu(db);

  const verifyPaymentMatch = pathname.match(/^\/api\/orders\/([A-Z0-9-]+)\/verify-payment$/);
  if (verifyPaymentMatch && method === "POST") {
    const origin = request.headers.get("origin");
    if (origin && origin !== url.origin) return json({ error: "Asal permintaan tidak diizinkan." }, 403);
    return verifyMidtransPayment(db, env, verifyPaymentMatch[1]);
  }

  const publicOrderMatch = pathname.match(/^\/api\/orders\/([A-Z0-9-]+)$/);
  if (publicOrderMatch && method === "GET") {
    return publicOrderStatus(db, publicOrderMatch[1]);
  }

  if (pathname === "/api/orders" && method === "POST") {
    const origin = request.headers.get("origin");
    if (origin && origin !== url.origin) return json({ error: "Asal permintaan tidak diizinkan." }, 403);
    return createOrder(request, db, env);
  }

  if (pathname.startsWith("/api/admin/")) {
    if (method !== "GET" && !requireSameOrigin(request, url)) {
      return json({ error: "Asal permintaan tidak diizinkan." }, 403);
    }
    if (pathname === "/api/admin/logout" && method === "POST") {
      const response = json({ authenticated: false });
      const headers = new Headers(response.headers);
      headers.set("set-cookie", clearAdminSessionCookie(request));
      return new Response(response.body, { status: response.status, headers });
    }
    const access = await requireAdmin(request, env, db);
    if (access.response) return access.response;
    const adminPath = pathname.slice("/api/admin".length);
    const privilegedOnlyPath = [
      "/summary/today",
      "/telegram/roles",
      "/telegram/setup",
      "/settings",
      "/menu",
      "/reports/monthly",
    ].includes(adminPath)
      || adminPath.startsWith("/menu/");
    if (privilegedOnlyPath && !privilegedAdminRoles.has(access.identity.role)) {
      return json({ error: "Fitur ini hanya tersedia untuk Developer atau Owner." }, 403);
    }

    if (adminPath === "/session" && method === "GET") {
      const operator = privilegedAdminRoles.has(access.identity.role)
        ? await db.prepare("SELECT enabled FROM admin_accounts WHERE role = 'operator'").first()
        : null;
      const session = {
        username: access.identity.username,
        role: access.identity.role,
        operatorConfigured: operator?.enabled === 1,
      };
      if (access.identity.role === "developer") {
        const owner = await db.prepare("SELECT username, enabled FROM admin_accounts WHERE role = 'owner'").first();
        session.ownerConfigured = owner?.enabled === 1;
        session.ownerUsername = owner?.username || "";
      }
      return json(session);
    }
    if (adminPath === "/password" && method === "POST") {
      if (!privilegedAdminRoles.has(access.identity.role)) {
        return json({ error: "Fitur ini hanya tersedia untuk Developer atau Owner." }, 403);
      }
      const body = await readJson(request, 5_000);
      const owner = await verifyAdminCredentials(
        db,
        access.identity.username,
        body.currentPassword,
        env,
        access.identity.role,
      );
      if (!owner) return json({ error: "Kata sandi saat ini salah." }, 401);
      if (body.newPassword === env.ADMIN_SESSION_SECRET) {
        return json({ error: "Password harus berbeda dari secret sesi." }, 400);
      }
      const record = await createPasswordRecord(body.newPassword);
      const updatedAt = new Date().toISOString();
      const result = await db.prepare(`
        UPDATE admin_accounts
        SET password_salt = ?, password_hash = ?, password_iterations = ?,
          session_version = session_version + 1, updated_at = ?
        WHERE username = ? AND role = ? AND session_version = ?
      `).bind(
        record.salt,
        record.hash,
        record.iterations,
        updatedAt,
        access.identity.username,
        access.identity.role,
        access.identity.sessionVersion,
      ).run();
      if (!result.meta.changes) {
        return json({ error: "Sesi berubah. Silakan login kembali." }, 401);
      }
      const response = json({ changed: true });
      const headers = new Headers(response.headers);
      headers.set("set-cookie", await createAdminSessionCookie({
        ...access.identity,
        sessionVersion: access.identity.sessionVersion + 1,
      }, request, env));
      return new Response(response.body, { status: response.status, headers });
    }
    if (adminPath === "/owner/account" && method === "PUT") {
      if (access.identity.role !== "developer") {
        return json({ error: "Hanya Developer yang dapat mengatur akun Owner." }, 403);
      }
      const body = await readJson(request, 5_000);
      const username = typeof body.username === "string" ? body.username.trim() : "";
      if (!username || username.length > 100 || username.toLowerCase() === "operasional") {
        return json({ error: "Username Owner tidak valid." }, 400);
      }
      if (typeof body.newPassword !== "string" || body.newPassword === env.ADMIN_SESSION_SECRET) {
        return json({ error: "Password Owner tidak valid atau harus berbeda dari secret sesi." }, 400);
      }
      const existing = await db.prepare("SELECT role FROM admin_accounts WHERE username = ?").bind(username).first();
      if (existing && existing.role !== "owner") {
        return json({ error: "Username tersebut sudah dipakai akun lain." }, 409);
      }
      const record = await createPasswordRecord(body.newPassword);
      const now = new Date().toISOString();
      await db.prepare(`
        INSERT INTO admin_accounts (
          username, role, password_salt, password_hash, password_iterations, session_version, enabled, created_at, updated_at
        ) VALUES (?, 'owner', ?, ?, ?, 0, 1, ?, ?)
        ON CONFLICT(role) DO UPDATE SET
          username = excluded.username,
          password_salt = excluded.password_salt,
          password_hash = excluded.password_hash,
          password_iterations = excluded.password_iterations,
          session_version = admin_accounts.session_version + 1,
          enabled = 1,
          updated_at = excluded.updated_at
      `).bind(username, record.salt, record.hash, record.iterations, now, now).run();
      return json({ username, configured: true });
    }
    if (adminPath === "/operator/password" && method === "PUT") {
      if (!privilegedAdminRoles.has(access.identity.role)) {
        return json({ error: "Fitur ini hanya tersedia untuk Developer atau Owner." }, 403);
      }
      const body = await readJson(request, 5_000);
      if (body.newPassword === env.ADMIN_SESSION_SECRET) {
        return json({ error: "Password harus berbeda dari secret sesi." }, 400);
      }
      const record = await createPasswordRecord(body.newPassword);
      const now = new Date().toISOString();
      await db.prepare(`
        INSERT INTO admin_accounts (
          username, role, password_salt, password_hash, password_iterations, session_version, enabled, created_at, updated_at
        ) VALUES ('operasional', 'operator', ?, ?, ?, 0, 1, ?, ?)
        ON CONFLICT(role) DO UPDATE SET
          password_salt = excluded.password_salt,
          password_hash = excluded.password_hash,
          password_iterations = excluded.password_iterations,
          session_version = admin_accounts.session_version + 1,
          enabled = 1,
          updated_at = excluded.updated_at
      `).bind(record.salt, record.hash, record.iterations, now, now).run();
      return json({ username: "operasional" });
    }
    if (adminPath === "/orders" && method === "GET") return adminOrders(db, access.identity);
    if (adminPath === "/orders" && method !== "GET") return json({ error: "Metode tidak diizinkan." }, 405);
    if (adminPath === "/summary/today" && method === "GET") return adminSummary(db);
    if (adminPath === "/reports/monthly" && method === "GET") {
      return adminMonthlyReport(db, url.searchParams.get("month"));
    }
    if (adminPath === "/telegram/roles" && method === "GET") return getAdminTelegramRoles(db, env);
    if (adminPath === "/telegram/roles" && method === "PUT") return saveAdminTelegramRoles(request, db);
    if (adminPath === "/telegram/setup" && method === "POST") return setupTelegramWebhook(request, env);

    const statusMatch = adminPath.match(/^\/orders\/([^/]+)\/status$/);
    if (statusMatch && method === "POST") {
      return updateOrderStatus(request, db, env, decodeURIComponent(statusMatch[1]), access.identity);
    }

    if (adminPath === "/menu" && method === "GET") return adminMenu(db);
    const menuMatch = adminPath.match(/^\/menu\/([^/]+)$/);
    if (menuMatch && method === "PATCH") {
      return updateMenuItem(request, db, decodeURIComponent(menuMatch[1]));
    }

    if (adminPath === "/settings" && method === "GET") return json(await storeConfig(db));
    if (adminPath === "/settings" && method === "PATCH") return updateStoreSettings(request, db);
    return json({ error: "Endpoint admin tidak ditemukan." }, 404);
  }

  return json({ error: "Endpoint tidak ditemukan." }, 404);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!isApiPath(url.pathname)) return env.ASSETS.fetch(request);
    try {
      return await routeApi(request, env);
    } catch (error) {
      const status = Number.isInteger(error.status) ? error.status : 500;
      if (status >= 500) console.error("API request failed", { path: url.pathname, message: error.message });
      return json({ error: status >= 500 ? "Layanan sedang bermasalah. Coba lagi atau gunakan WhatsApp." : error.message }, status);
    }
  },
};
