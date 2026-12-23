import test from "node:test";
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { getAccessIdentity, requireAdmin } from "../worker/auth.js";

function base64Url(value) {
  return Buffer.from(value).toString("base64url");
}

test("memverifikasi signature, issuer, audience, dan masa berlaku Cloudflare Access", async (t) => {
  const keyPair = await crypto.subtle.generateKey({
    name: "RSASSA-PKCS1-v1_5",
    modulusLength: 2048,
    publicExponent: new Uint8Array([1, 0, 1]),
    hash: "SHA-256",
  }, true, ["sign", "verify"]);
  const publicJwk = await crypto.subtle.exportKey("jwk", keyPair.publicKey);
  publicJwk.kid = "test-key";
  publicJwk.alg = "RS256";
  const header = base64Url(JSON.stringify({ alg: "RS256", kid: publicJwk.kid, typ: "JWT" }));
  const claims = base64Url(JSON.stringify({
    iss: "https://kotaku.cloudflareaccess.com",
    aud: ["admin-app-audience"],
    email: "ADMIN@example.com",
    exp: Math.floor(Date.now() / 1000) + 60,
  }));
  const content = `${header}.${claims}`;
  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    keyPair.privateKey,
    new TextEncoder().encode(content),
  );
  const token = `${content}.${Buffer.from(signature).toString("base64url")}`;
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });
  globalThis.fetch = async () => new Response(JSON.stringify({ keys: [publicJwk] }), {
    headers: { "content-type": "application/json" },
  });
  const request = new Request("https://example.test/api/admin/orders", {
    headers: { "Cf-Access-Jwt-Assertion": token },
  });
  const env = {
    ACCESS_TEAM_DOMAIN: "kotaku.cloudflareaccess.com",
    ACCESS_AUD: "admin-app-audience",
  };

  assert.deepEqual(await getAccessIdentity(request, env), { email: "admin@example.com" });
  const allowedAdmin = await requireAdmin(request, { ...env, ADMIN_EMAILS: "admin@example.com" });
  assert.equal(allowedAdmin.identity.email, "admin@example.com");
  const deniedAdmin = await requireAdmin(request, { ...env, ADMIN_EMAILS: "other@example.com" });
  assert.equal(deniedAdmin.response.status, 403);

  const wrongAudience = {
    ...env,
    ACCESS_AUD: "different-app-audience",
  };
  assert.equal(await getAccessIdentity(request, wrongAudience), null);
});
