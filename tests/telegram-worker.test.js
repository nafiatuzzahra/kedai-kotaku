import test from "node:test";
import assert from "node:assert/strict";
import worker from "../worker/index.js";

const webhookSecret = "telegram_test_secret_123";

async function postUpdate(update, secret) {
  return worker.fetch(new Request("https://kedai.test/api/webhooks/telegram", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(secret ? { "X-Telegram-Bot-Api-Secret-Token": secret } : {}),
    },
    body: JSON.stringify(update),
  }), {
    DB: {},
    TELEGRAM_WEBHOOK_SECRET: webhookSecret,
  });
}

test("Telegram webhook menolak secret yang tidak cocok", async () => {
  const response = await postUpdate({ update_id: 1 }, "secret-salah");
  assert.equal(response.status, 401);
});

test("Telegram webhook mengabaikan update dari channel meskipun secret benar", async () => {
  const response = await postUpdate({
    update_id: 2,
    message: {
      chat: { id: -10012345, type: "channel" },
      text: "/start",
    },
  }, webhookSecret);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true });
});

test("tombol Telegram untuk chat yang tidak terdaftar tidak mengubah status order", async () => {
  const statements = [];
  const db = {
    prepare(query) {
      return {
        bind(...values) {
          statements.push({ query, values });
          return this;
        },
        async first() {
          return null;
        },
      };
    },
    async batch() {
      throw new Error("Chat tidak berwenang tidak boleh mengubah order.");
    },
  };
  const originalFetch = globalThis.fetch;
  const telegramCalls = [];
  globalThis.fetch = async (url, options) => {
    telegramCalls.push({ url: String(url), body: JSON.parse(options.body) });
    return new Response(JSON.stringify({ ok: true, result: true }), { status: 200 });
  };
  try {
    const response = await worker.fetch(new Request("https://kedai.test/api/webhooks/telegram", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "X-Telegram-Bot-Api-Secret-Token": webhookSecret,
      },
      body: JSON.stringify({
        update_id: 3,
        callback_query: {
          id: "callback-1",
          from: { id: 12345 },
          message: { chat: { id: 12345, type: "private" } },
          data: "pay:KK-ORDER-123",
        },
      }),
    }), {
      DB: db,
      TELEGRAM_BOT_TOKEN: "test-token",
      TELEGRAM_WEBHOOK_SECRET: webhookSecret,
    });
    assert.equal(response.status, 200);
    assert.equal(statements.length, 1);
    assert.match(statements[0].query, /telegram_role_chats/);
    assert.equal(telegramCalls.length, 1);
    assert.match(telegramCalls[0].url, /answerCallbackQuery$/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
