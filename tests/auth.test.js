import test from "node:test";
import assert from "node:assert/strict";
import {
  createAdminSessionCookie,
  requireAdmin,
  verifyAdminCredentials,
} from "../worker/auth.js";
import worker from "../worker/index.js";

const env = {
  ADMIN_USERNAME: "kedai-admin",
  ADMIN_PASSWORD: "a-secure-local-password-with-32-chars",
  ADMIN_SESSION_SECRET: "a-random-secret-with-at-least-thirty-two-characters",
};

test("login admin memverifikasi kredensial tanpa membedakan username atau password salah", async () => {
  assert.equal(await verifyAdminCredentials("kedai-admin", env.ADMIN_PASSWORD, env), true);
  assert.equal(await verifyAdminCredentials("other-user", env.ADMIN_PASSWORD, env), false);
  assert.equal(await verifyAdminCredentials("kedai-admin", "wrong-password", env), false);
  await assert.rejects(
    verifyAdminCredentials("kedai-admin", "password", { ...env, ADMIN_PASSWORD: "short" }),
    (error) => error.status === 503,
  );
});

test("cookie sesi admin ditandatangani, berakhir, dan menolak perubahan", async () => {
  const loginRequest = new Request("https://kedai.test/api/admin/login");
  const cookie = await createAdminSessionCookie(env.ADMIN_USERNAME, loginRequest, env);
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Strict/);
  assert.match(cookie, /Secure/);
  assert.match(cookie, /Path=\/api\/admin/);

  const cookiePair = cookie.split(";", 1)[0];
  const authorized = await requireAdmin(new Request("https://kedai.test/api/admin/orders", {
    headers: { cookie: cookiePair },
  }), env);
  assert.deepEqual(authorized.identity, { username: "kedai-admin" });

  const [name, token] = cookiePair.split("=");
  const [payload, signature] = token.split(".");
  const tampered = `${name}=${payload}.${`${signature.startsWith("A") ? "B" : "A"}${signature.slice(1)}`}`;
  const rejected = await requireAdmin(new Request("https://kedai.test/api/admin/orders", {
    headers: { cookie: tampered },
  }), env);
  assert.equal(rejected.response.status, 401);
});

test("dashboard API meminta login jika tidak ada sesi admin", async () => {
  const response = await requireAdmin(
    new Request("https://kedai.test/api/admin/orders"),
    env,
  );
  assert.equal(response.response.status, 401);
});

test("endpoint login menerbitkan sesi HttpOnly setelah kredensial valid", async () => {
  const db = {
    prepare(query) {
      return {
        bind() {
          return this;
        },
        async run() {
          return { success: true };
        },
        async first() {
          assert.match(query, /RETURNING attempts/);
          return { attempts: 1 };
        },
      };
    },
  };
  const response = await worker.fetch(new Request("https://kedai.test/api/admin/login", {
    method: "POST",
    headers: {
      origin: "https://kedai.test",
      "content-type": "application/json",
      "CF-Connecting-IP": "192.0.2.10",
    },
    body: JSON.stringify({ username: env.ADMIN_USERNAME, password: env.ADMIN_PASSWORD }),
  }), { ...env, DB: db });
  assert.equal(response.status, 200);
  assert.match(response.headers.get("set-cookie"), /HttpOnly/);
});

test("endpoint login membatasi percobaan berdasarkan alamat IP", async () => {
  let attempts = 0;
  const db = {
    prepare() {
      return {
        bind() {
          return this;
        },
        async run() {
          return { success: true };
        },
        async first() {
          attempts += 1;
          return { attempts };
        },
      };
    },
  };
  for (let attempt = 1; attempt <= 11; attempt += 1) {
    const response = await worker.fetch(new Request("https://kedai.test/api/admin/login", {
      method: "POST",
      headers: {
        origin: "https://kedai.test",
        "content-type": "application/json",
        "CF-Connecting-IP": "192.0.2.11",
      },
      body: JSON.stringify({ username: env.ADMIN_USERNAME, password: "wrong-password" }),
    }), { ...env, DB: db });
    assert.equal(response.status, attempt <= 10 ? 401 : 429);
  }
});
