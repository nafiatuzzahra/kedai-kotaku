import test from "node:test";
import assert from "node:assert/strict";
import {
  formatOrderMessages,
  getTelegramEvent,
  parseTelegramAction,
  validateTelegramRoleIds,
} from "../worker/telegram.js";

test("menerima update chat privat/grup terdaftar dan memvalidasi callback privat", () => {
  assert.equal(getTelegramEvent({
    message: { chat: { id: 12345, type: "private" }, text: "/start" },
  }).chatId, "12345");
  assert.equal(getTelegramEvent({
    message: { chat: { id: -12345, type: "group" }, text: "/start" },
  }).chatId, "-12345");
  assert.equal(getTelegramEvent({
    callback_query: {
      from: { id: 54321 },
      message: { chat: { id: 12345, type: "private" } },
      data: "pay:KK-ORDER-123",
    },
  }), null);
  assert.equal(getTelegramEvent({
    callback_query: {
      from: { id: 54321 },
      message: { chat: { id: -10012345, type: "supergroup" } },
      data: "pay:KK-ORDER-123",
    },
  }).chatId, "-10012345");
});

test("membatasi format tombol dan daftar role Telegram", () => {
  assert.deepEqual(parseTelegramAction("pay:KK-ORDER-123"), {
    action: "pay",
    orderNumber: "KK-ORDER-123",
  });
  assert.equal(parseTelegramAction("delete:KK-ORDER-123"), null);
  assert.equal(parseTelegramAction("pay:bad/data"), null);
  assert.deepEqual(validateTelegramRoleIds({
    admin: ["123", "123"],
  }), {
    admin: ["123"],
  });
  assert.deepEqual(validateTelegramRoleIds({
    admin: ["-100123"],
  }).admin, ["-100123"]);
  assert.throws(() => validateTelegramRoleIds({ admin: ["0"] }));
});

test("pesan order hanya mendukung admin", () => {
  const order = {
    orderNumber: "KK-ORDER-123",
    status: "LUNAS",
    customerName: "Nama Rahasia",
    customerPhone: "628123456789",
    serviceMode: "antar",
    deliveryLocation: "Kota",
    deliveryAddress: "Alamat Rahasia",
    deliveryLatitude: -7.362,
    deliveryLongitude: 109.9,
    items: [{ name: "Mie Jebew", variant: "Ori", quantity: 1, options: [], note: "" }],
    total: 10_000,
  };
  const adminText = formatOrderMessages(order, "admin").join("\n");
  assert.match(adminText, /628123456789/);
  assert.match(adminText, /https:\/\/maps\.google\.com\/\?q=-7\.362,109\.9/);
  assert.match(adminText, /Mie Jebew/);
  assert.throws(() => formatOrderMessages(order, "kitchen"));
  assert.throws(() => formatOrderMessages(order, "owner"));
});

test("pesan admin menyebutkan metode pembayaran tunai", () => {
  const text = formatOrderMessages({
    orderNumber: "KK-ORDER-123",
    status: "MENUNGGU_PEMBAYARAN",
    customerName: "Ana",
    customerPhone: "628123456789",
    serviceMode: "bawa-pulang",
    paymentMethod: "cash",
    items: [],
    total: 10_000,
  }, "admin").join("\n");
  assert.match(text, /Pembayaran: Tunai di tempat/);
});

test("pesan admin menyebutkan Midtrans Snap untuk pesanan otomatis", () => {
  const text = formatOrderMessages({
    orderNumber: "KK-ORDER-456",
    status: "MENUNGGU_PEMBAYARAN",
    customerName: "Ana",
    customerPhone: "628123456789",
    serviceMode: "bawa-pulang",
    paymentMode: "automatic",
    paymentMethod: "qris",
    items: [],
    total: 10_000,
  }, "admin").join("\n");
  assert.match(text, /Pembayaran: Midtrans Snap/);
});
