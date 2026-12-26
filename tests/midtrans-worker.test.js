import test from "node:test";
import assert from "node:assert/strict";
import worker from "../worker/index.js";

test("webhook pembayaran sukses mengubah status dan mengirim notifikasi Telegram", async () => {
  const serverKey = "midtrans-webhook-test-key";
  const notification = {
    order_id: "KK-TEST-PAID",
    status_code: "200",
    gross_amount: "11000.00",
    transaction_status: "settlement",
    fraud_status: "accept",
    transaction_id: "TX-TEST-PAID",
  };
  const signatureSource = `${notification.order_id}${notification.status_code}${notification.gross_amount}${serverKey}`;
  const digest = await crypto.subtle.digest("SHA-512", new TextEncoder().encode(signatureSource));
  notification.signature_key = [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");

  const telegramMessages = [];
  const batchedStatements = [];
  let orderStatus = "MENUNGGU_PEMBAYARAN";
  const db = {
    prepare(query) {
      return {
        values: [],
        bind(...values) {
          this.values = values;
          return this;
        },
        async first() {
          if (query.includes("SELECT order_number, total, status FROM orders")) {
            return { order_number: notification.order_id, total: 11_000, status: orderStatus };
          }
          if (query.includes("SELECT order_number, customer_name")) {
            return {
              order_number: notification.order_id,
              customer_name: "Ana",
              customer_phone: "628123456789",
              service_mode: "bawa-pulang",
              delivery_address: "",
              delivery_location: "",
              items_json: JSON.stringify([{ name: "Menu Tes", variant: "Reguler", quantity: 1, options: [], note: "" }]),
              subtotal: 10_000,
              shipping_fee: 0,
              total: 11_000,
              payment_mode: "manual",
              is_midtrans: 1,
              payment_method: "qris",
              status: orderStatus,
              created_at: "2026-12-25T10:00:00.000Z",
              updated_at: "2026-12-25T10:01:00.000Z",
            };
          }
          throw new Error(`Unexpected first query: ${query}`);
        },
        async all() {
          if (query.includes("FROM telegram_role_chats")) return { results: [{ chat_id: "12345" }] };
          throw new Error(`Unexpected all query: ${query}`);
        },
      };
    },
    async batch(statements) {
      batchedStatements.push(...statements);
      orderStatus = statements[0].values[0];
      return [];
    },
  };
  const originalFetch = globalThis.fetch;
  let telegramAttempt = 0;
  globalThis.fetch = async (_url, options) => {
    telegramMessages.push(JSON.parse(options.body));
    telegramAttempt += 1;
    if (telegramAttempt === 1) {
      return new Response(JSON.stringify({ ok: false, description: "Temporary Telegram error" }), { status: 500 });
    }
    return new Response(JSON.stringify({ ok: true, result: true }), { status: 200 });
  };
  try {
    async function sendNotification() {
      return worker.fetch(new Request("https://kedai.test/api/webhooks/midtrans", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(notification),
      }), {
        DB: db,
        MIDTRANS_SERVER_KEY: serverKey,
        TELEGRAM_BOT_TOKEN: "test-bot-token",
      });
    }

    const failedAttempt = await sendNotification();
    assert.equal(failedAttempt.status, 503);
    const retry = await sendNotification();
    assert.equal(retry.status, 200);
    assert.equal(batchedStatements.length, 2);
    assert.equal(orderStatus, "LUNAS");
    assert.equal(telegramMessages.length, 2);
    assert.match(telegramMessages[1].text, /PEMBAYARAN BERHASIL/);
    assert.match(telegramMessages[1].text, /Status: LUNAS/);
    assert.match(telegramMessages[1].text, /Pembayaran: Midtrans Snap/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("verifikasi dari browser mengecek status Midtrans dan melunasi pesanan", async () => {
  const orderNumber = "KK-TEST-VERIFY";
  const telegramMessages = [];
  const batchedStatements = [];
  let orderStatus = "MENUNGGU_PEMBAYARAN";
  const db = {
    prepare(query) {
      return {
        values: [],
        bind(...values) {
          this.values = values;
          return this;
        },
        async first() {
          if (query.includes("SELECT order_number, total, status, is_midtrans FROM orders")) {
            return { order_number: orderNumber, total: 11_000, status: orderStatus, is_midtrans: 1 };
          }
          if (query.includes("SELECT order_number, total, status FROM orders")) {
            return { order_number: orderNumber, total: 11_000, status: orderStatus };
          }
          if (query.includes("SELECT order_number, customer_name")) {
            return {
              order_number: orderNumber,
              customer_name: "Ana",
              customer_phone: "628123456789",
              service_mode: "bawa-pulang",
              delivery_address: "",
              delivery_location: "",
              items_json: JSON.stringify([{ name: "Menu Tes", variant: "Reguler", quantity: 1, options: [], note: "" }]),
              subtotal: 10_000,
              shipping_fee: 0,
              total: 11_000,
              payment_mode: "manual",
              is_midtrans: 1,
              payment_method: "qris",
              status: orderStatus,
              created_at: "2026-12-25T10:00:00.000Z",
              updated_at: "2026-12-25T10:01:00.000Z",
            };
          }
          throw new Error(`Unexpected first query: ${query}`);
        },
        async all() {
          if (query.includes("FROM telegram_role_chats")) return { results: [{ chat_id: "12345" }] };
          throw new Error(`Unexpected all query: ${query}`);
        },
      };
    },
    async batch(statements) {
      batchedStatements.push(...statements);
      orderStatus = statements[0].values[0];
      return [];
    },
  };
  const originalFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = async (url, options) => {
    requests.push(String(url));
    if (String(url).startsWith("https://api.midtrans.com/")) {
      return new Response(JSON.stringify({
        order_id: orderNumber,
        gross_amount: "11000.00",
        transaction_status: "settlement",
        fraud_status: "accept",
        transaction_id: "TX-TEST-VERIFY",
      }), { status: 200 });
    }
    telegramMessages.push(JSON.parse(options.body));
    return new Response(JSON.stringify({ ok: true, result: true }), { status: 200 });
  };
  try {
    const response = await worker.fetch(new Request(`https://kedai.test/api/orders/${orderNumber}/verify-payment`, {
      method: "POST",
    }), {
      DB: db,
      MIDTRANS_SERVER_KEY: "test-production-server-key",
      MIDTRANS_IS_PRODUCTION: "true",
      TELEGRAM_BOT_TOKEN: "test-bot-token",
    });

    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { status: "LUNAS", notificationWarning: false });
    assert.equal(orderStatus, "LUNAS");
    assert.equal(batchedStatements.length, 2);
    assert.equal(requests[0], `https://api.midtrans.com/v2/${orderNumber}/status`);
    assert.equal(telegramMessages.length, 1);
    assert.match(telegramMessages[0].text, /PEMBAYARAN BERHASIL/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
