import test from "node:test";
import assert from "node:assert/strict";
import {
  createMidtransSnapToken,
  getMidtransTransactionStatus,
  midtransStatus,
  verifyMidtransSignature,
} from "../worker/midtrans.js";

test("Midtrans Snap memakai semua metode pembayaran yang aktif di akun", async () => {
  const originalFetch = globalThis.fetch;
  let requestBody;
  globalThis.fetch = async (_url, options) => {
    requestBody = JSON.parse(options.body);
    return new Response(JSON.stringify({ token: "snap-token", redirect_url: "https://example.test/snap" }), {
      status: 201,
      headers: { "content-type": "application/json" },
    });
  };
  try {
    const result = await createMidtransSnapToken({
      MIDTRANS_SERVER_KEY: "test-server-key",
      MIDTRANS_CLIENT_KEY: "test-client-key",
    }, {
      orderNumber: "KK-TEST",
      total: 11_000,
      customerName: "Ana",
      customerPhone: "628123456789",
      items: [{ menuId: "MENU", unitPrice: 10_000, quantity: 1, name: "Minuman" }],
      shippingFee: 0,
      platformFee: 1_000,
    });
    assert.equal(result.snapToken, "snap-token");
    assert.equal("enabled_payments" in requestBody, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("pembuatan token mensyaratkan Client Key untuk memuat Snap.js", async () => {
  await assert.rejects(
    createMidtransSnapToken({ MIDTRANS_SERVER_KEY: "test-server-key" }, {}),
    (error) => error.status === 503 && /MIDTRANS_CLIENT_KEY/.test(error.message),
  );
});

test("status transaksi Midtrans memakai API sesuai mode dan Server Key", async () => {
  const originalFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = async (url, options) => {
    requests.push({ url: String(url), authorization: options.headers.authorization });
    return new Response(JSON.stringify({ order_id: "KK-TEST" }), { status: 200 });
  };
  try {
    await getMidtransTransactionStatus({
      MIDTRANS_SERVER_KEY: "test-server-key",
      MIDTRANS_IS_PRODUCTION: "true",
    }, "KK-TEST");
    await getMidtransTransactionStatus({
      MIDTRANS_SERVER_KEY: "test-server-key",
      MIDTRANS_IS_PRODUCTION: "false",
    }, "KK-TEST");
    assert.deepEqual(requests, [
      {
        url: "https://api.midtrans.com/v2/KK-TEST/status",
        authorization: "Basic dGVzdC1zZXJ2ZXIta2V5Og==",
      },
      {
        url: "https://api.sandbox.midtrans.com/v2/KK-TEST/status",
        authorization: "Basic dGVzdC1zZXJ2ZXIta2V5Og==",
      },
    ]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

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
