import test from "node:test";
import assert from "node:assert/strict";
import worker from "../worker/index.js";

test("endpoint publik mengembalikan hanya nomor dan status pesanan", async () => {
  const db = {
    prepare(query) {
      assert.match(query, /SELECT order_number, status FROM orders/);
      return {
        bind(orderNumber) {
          assert.equal(orderNumber, "KK-TEST-ORDER");
          return this;
        },
        async first() {
          return { order_number: "KK-TEST-ORDER", status: "LUNAS" };
        },
      };
    },
  };
  const response = await worker.fetch(new Request("https://kedai.test/api/orders/KK-TEST-ORDER"), { DB: db });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { orderNumber: "KK-TEST-ORDER", status: "LUNAS" });
});

test("pesanan bayar di tempat tersimpan tanpa Midtrans dan mengirim tombol Tandai Lunas", async () => {
  const menu = {
    id: "menu-test",
    name: "Menu Tes",
    variants: [{ id: "regular", name: "Reguler", price: 10_000, options: [] }],
  };
  const savedStatements = [];
  const telegramMessages = [];
  const db = {
    prepare(query) {
      const statement = {
        query,
        values: [],
        bind(...values) {
          this.values = values;
          return this;
        },
        async first() {
          if (query.includes("SELECT value_json FROM settings")) {
            return { value_json: JSON.stringify({ ordersOpen: true, paymentMode: "manual" }) };
          }
          if (query.includes("INSERT INTO order_rate_limits")) return { order_count: 1 };
          throw new Error(`Unexpected first query: ${query}`);
        },
        async all() {
          if (query.includes("FROM menu_items")) {
            return { results: [{ id: menu.id, menu_json: JSON.stringify(menu), available: 1 }] };
          }
          if (query.includes("FROM telegram_role_chats")) return { results: [{ chat_id: "12345" }] };
          throw new Error(`Unexpected all query: ${query}`);
        },
      };
      return statement;
    },
    async batch(statements) {
      savedStatements.push(...statements);
      return [];
    },
  };
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (_url, options) => {
    telegramMessages.push(JSON.parse(options.body));
    return new Response(JSON.stringify({ ok: true, result: true }), { status: 200 });
  };
  try {
    const response = await worker.fetch(new Request("https://kedai.test/api/orders", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "https://kedai.test" },
      body: JSON.stringify({
        customerName: "Ana",
        customerPhone: "08123456789",
        serviceMode: "bawa-pulang",
        paymentMethod: "cash",
        website: "",
        items: [{ menuId: menu.id, variantId: "regular", quantity: 1, options: [] }],
      }),
    }), {
      DB: db,
      ORDER_RATE_LIMIT_SECRET: "test-rate-limit-secret-0123456789",
      TELEGRAM_BOT_TOKEN: "test-bot-token",
    });

    assert.equal(response.status, 201);
    const order = await response.json();
    assert.equal(order.paymentMethod, "cash");
    assert.equal(order.snapToken, undefined);
    const insert = savedStatements.find((statement) => statement.query.includes("INSERT INTO orders"));
    assert.ok(insert);
    assert.equal(insert.values[11], 0);
    assert.equal(insert.values[12], "cash");
    assert.equal(telegramMessages.length, 1);
    assert.equal(telegramMessages[0].reply_markup.inline_keyboard[0][0].text, "Tandai Lunas");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("pesanan QRIS manual tersimpan tanpa Midtrans dan mengembalikan gambar QR", async () => {
  const menu = {
    id: "menu-test",
    name: "Menu Tes",
    variants: [{ id: "regular", name: "Reguler", price: 10_000, options: [] }],
  };
  const savedStatements = [];
  const telegramMessages = [];
  const db = {
    prepare(query) {
      const statement = {
        query,
        values: [],
        bind(...values) {
          this.values = values;
          return this;
        },
        async first() {
          if (query.includes("SELECT value_json FROM settings")) {
            return { value_json: JSON.stringify({ ordersOpen: true, paymentMode: "manual", manualQrisUrl: "/qris-manual.png" }) };
          }
          if (query.includes("INSERT INTO order_rate_limits")) return { order_count: 1 };
          throw new Error(`Unexpected first query: ${query}`);
        },
        async all() {
          if (query.includes("FROM menu_items")) {
            return { results: [{ id: menu.id, menu_json: JSON.stringify(menu), available: 1 }] };
          }
          if (query.includes("FROM telegram_role_chats")) return { results: [{ chat_id: "12345" }] };
          throw new Error(`Unexpected all query: ${query}`);
        },
      };
      return statement;
    },
    async batch(statements) {
      savedStatements.push(...statements);
      return [];
    },
  };
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (_url, options) => {
    telegramMessages.push(JSON.parse(options.body));
    return new Response(JSON.stringify({ ok: true, result: true }), { status: 200 });
  };
  try {
    const response = await worker.fetch(new Request("https://kedai.test/api/orders", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "https://kedai.test" },
      body: JSON.stringify({
        customerName: "Ana",
        customerPhone: "08123456789",
        serviceMode: "antar",
        deliveryAddress: "Jl. Argopeni",
        deliveryLocationId: "arah kota",
        deliveryCoordinates: { latitude: -7.362, longitude: 109.9 },
        paymentMethod: "qris",
        website: "",
        items: [{ menuId: menu.id, variantId: "regular", quantity: 3, options: [] }],
      }),
    }), {
      DB: db,
      ORDER_RATE_LIMIT_SECRET: "test-rate-limit-secret-0123456789",
      TELEGRAM_BOT_TOKEN: "test-bot-token",
    });

    assert.equal(response.status, 201);
    const order = await response.json();
    assert.equal(order.paymentMode, "manual");
    assert.equal(order.paymentMethod, "qris");
    assert.equal(order.manualQrisUrl, "/qris-manual.png");
    assert.equal(order.deliveryLatitude, -7.362);
    assert.equal(order.deliveryLongitude, 109.9);
    assert.equal(order.snapToken, undefined);
    const insert = savedStatements.find((statement) => statement.query.includes("INSERT INTO orders"));
    assert.ok(insert);
    assert.equal(insert.values[11], 0);
    assert.equal(insert.values[12], "qris");
    assert.equal(insert.values[16], -7.362);
    assert.equal(insert.values[17], 109.9);
    assert.equal(telegramMessages.length, 1);
    assert.match(telegramMessages[0].text, /Pembayaran: QRIS manual/);
    assert.match(telegramMessages[0].text, /https:\/\/maps\.google\.com\/\?q=-7\.362,109\.9/);
    assert.equal(telegramMessages[0].reply_markup.inline_keyboard[0][0].text, "Tandai Lunas");
  } finally {
    globalThis.fetch = originalFetch;
  }
});
