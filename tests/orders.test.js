import test from "node:test";
import assert from "node:assert/strict";
import { createWhatsAppUrl } from "../src/lib/orders.js";

test("pesanan tunai meminta pembayaran saat diterima tanpa instruksi bukti QRIS", () => {
  const url = new URL(createWhatsAppUrl("628123456789", {
    id: "KK-TEST",
    customerName: "Ana",
    customerPhone: "628123456789",
    serviceMode: "bawa-pulang",
    paymentMethod: "cash",
    items: [{ name: "Minuman", variant: "Regular", options: [], quantity: 1, note: "" }],
    subtotal: 10_000,
    platformFee: 1_000,
    total: 11_000,
  }));
  const message = url.searchParams.get("text");
  assert.match(message, /pembayaran tunai saat pesanan diterima/i);
  assert.doesNotMatch(message, /bukti transfer/i);
});

test("konfirmasi pesanan QRIS manual menyiapkan pesan WhatsApp dan instruksi bukti bayar", () => {
  const url = new URL(createWhatsAppUrl("6285165932721", {
    id: "KK-TEST-QRIS",
    customerName: "Ana",
    customerPhone: "628123456789",
    serviceMode: "bawa-pulang",
    paymentMethod: "qris",
    paymentMode: "manual",
    items: [{ name: "Minuman", variant: "Regular", options: [], quantity: 1, note: "" }],
    subtotal: 10_000,
    platformFee: 1_000,
    total: 11_000,
  }));
  const message = url.searchParams.get("text");
  assert.equal(url.pathname, "/6285165932721");
  assert.match(message, /Pesanan KK-TEST-QRIS/);
  assert.match(message, /Saya sudah membayar menggunakan QRIS/);
  assert.match(message, /Mohon cek pembayaran dan proses pesanan saya/);
  assert.match(message, /Bukti pembayaran akan saya lampirkan/);
  assert.match(message, /Total: Rp 11\.000/);
});

test("pesanan antar menyertakan tautan titik lokasi di WhatsApp", () => {
  const url = new URL(createWhatsAppUrl("6285165932721", {
    id: "KK-TEST-DELIVERY",
    customerName: "Ana",
    customerPhone: "628123456789",
    serviceMode: "antar",
    deliveryLocation: "Kota",
    deliveryAddress: "Jl. Argopeni",
    deliveryLatitude: -7.362,
    deliveryLongitude: 109.9,
    paymentMethod: "cash",
    items: [{ name: "Minuman", variant: "Regular", options: [], quantity: 3, note: "" }],
    subtotal: 30_000,
    shippingFee: 5_000,
    platformFee: 1_000,
    total: 36_000,
  }));
  assert.match(url.searchParams.get("text"), /Titik pengantaran: https:\/\/maps\.google\.com\/\?q=-7\.362,109\.9/);
});
