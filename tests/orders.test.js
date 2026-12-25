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
