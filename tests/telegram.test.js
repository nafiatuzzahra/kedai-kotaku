import test from "node:test";
import assert from "node:assert/strict";
import {
  formatOrderMessages,
  formatOwnerDailySummary,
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
    kitchen: ["234"],
    owner: [],
  }), {
    admin: ["123"],
    kitchen: ["234"],
    owner: [],
  });
  assert.deepEqual(validateTelegramRoleIds({
    admin: ["-100123"],
    kitchen: [],
    owner: [],
  }).admin, ["-100123"]);
  assert.throws(() => validateTelegramRoleIds({ admin: ["0"], kitchen: [], owner: [] }));
});

test("pesan dapur tidak memuat nama, nomor, atau alamat pelanggan", () => {
  const order = {
    orderNumber: "KK-ORDER-123",
    status: "LUNAS",
    customerName: "Nama Rahasia",
    customerPhone: "628123456789",
    serviceMode: "antar",
    deliveryLocation: "Kota",
    deliveryAddress: "Alamat Rahasia",
    items: [{ name: "Mie Jebew", variant: "Ori", quantity: 1, options: [], note: "" }],
    total: 10_000,
  };
  const adminText = formatOrderMessages(order, "admin").join("\n");
  const kitchenText = formatOrderMessages(order, "kitchen").join("\n");
  assert.match(adminText, /628123456789/);
  assert.doesNotMatch(kitchenText, /Nama Rahasia|628123456789|Alamat Rahasia/);
  assert.match(kitchenText, /Mie Jebew/);
});

test("ringkasan owner hanya berisi agregat penjualan tanpa data pelanggan", () => {
  const text = formatOwnerDailySummary({
    date: "2026-12-22",
    orderCount: 3,
    paidCount: 2,
    salesTotal: 45_000,
  });
  assert.match(text, /45\.000/);
  assert.doesNotMatch(text, /628|Nama/);
});
