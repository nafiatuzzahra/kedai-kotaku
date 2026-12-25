import test from "node:test";
import assert from "node:assert/strict";
import { midtransStatus, verifyMidtransSignature } from "../worker/midtrans.js";

test("memetakan status transaksi Midtrans ke status pesanan", () => {
  assert.equal(midtransStatus("settlement", "accept"), "LUNAS");
  assert.equal(midtransStatus("capture", "accept"), "LUNAS");
  assert.equal(midtransStatus("capture", "challenge"), null);
  assert.equal(midtransStatus("expire", "accept"), "KEDALUWARSA");
  assert.equal(midtransStatus("cancel", "accept"), "BATAL");
  assert.equal(midtransStatus("pending", "accept"), null);
});

test("memverifikasi signature Midtrans", async () => {
  const serverKey = "sandbox-server-key";
  const source = `KK-TEST20012500${serverKey}`;
  const digest = await crypto.subtle.digest("SHA-512", new TextEncoder().encode(source));
  const signature = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  const valid = await verifyMidtransSignature(serverKey, {
    order_id: "KK-TEST",
    status_code: "200",
    gross_amount: "12500",
    signature_key: signature,
  });
  assert.equal(valid, true);
});
