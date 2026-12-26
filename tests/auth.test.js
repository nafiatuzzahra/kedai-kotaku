import test from "node:test";
import assert from "node:assert/strict";
import {
  createAdminSessionCookie,
  createPasswordRecord,
  requireAdmin,
  verifyAdminCredentials,
} from "../worker/auth.js";
import worker from "../worker/index.js";

const env = {
  ADMIN_USERNAME: "kedai-admin",
  ADMIN_PASSWORD: "a-secure-local-password-with-32-chars",
  ADMIN_SESSION_SECRET: "a-random-secret-with-at-least-thirty-two-characters",
};
const passwordRecord = await createPasswordRecord(env.ADMIN_PASSWORD);

function encodeBase64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function createLegacyPasswordRecord(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({
    name: "PBKDF2",
    salt,
    iterations: 310_000,
    hash: "SHA-256",
  }, key, 256);
  return {
    salt: encodeBase64Url(salt),
    hash: encodeBase64Url(new Uint8Array(bits)),
    iterations: 310_000,
  };
}

const legacyPasswordRecord = await createLegacyPasswordRecord(env.ADMIN_PASSWORD);

class MemoryAdminDb {
  constructor({
    initialized = false,
    developer = false,
    operator = false,
    ownerPasswordRecord = passwordRecord,
    operatorPasswordRecord = passwordRecord,
  } = {}) {
    this.accounts = new Map();
    this.authInitialized = initialized;
    this.loginAttempts = 0;
    if (initialized) {
      this.accounts.set(env.ADMIN_USERNAME, {
        username: env.ADMIN_USERNAME,
        role: developer ? "developer" : "owner",
        password_salt: ownerPasswordRecord.salt,
        password_hash: ownerPasswordRecord.hash,
        password_iterations: ownerPasswordRecord.iterations,
        session_version: 0,
        enabled: 1,
      });
    }
    if (operator) {
      this.accounts.set("operasional", {
        username: "operasional",
        role: "operator",
        password_salt: operatorPasswordRecord.salt,
        password_hash: operatorPasswordRecord.hash,
        password_iterations: operatorPasswordRecord.iterations,
        session_version: 0,
        enabled: 1,
      });
    }
  }

  prepare(query) {
    const db = this;
    return {
      values: [],
      bind(...values) {
        this.values = values;
        return this;
      },
      first() {
        return db.first(query, this.values);
      },
      run() {
        return db.run(query, this.values);
      },
      all() {
        return db.all(query, this.values);
      },
    };
  }

  async first(query, values) {
    if (query.includes("RETURNING attempts")) {
      this.loginAttempts += 1;
      return { attempts: this.loginAttempts };
    }
    if (query.includes("FROM admin_auth_state")) {
      return this.authInitialized ? { id: 1 } : null;
    }
    if (query.includes("FROM admin_accounts WHERE username = ?")) {
      const account = this.accounts.get(values[0]);
      return account ? { ...account } : null;
    }
    if (query.includes("FROM admin_accounts WHERE role = 'operator'")) {
      const account = [...this.accounts.values()].find((item) => item.role === "operator");
      return account ? { enabled: account.enabled } : null;
    }
    if (query.includes("FROM admin_accounts WHERE role = 'owner'")) {
      const account = [...this.accounts.values()].find((item) => item.role === "owner");
      return account ? { username: account.username, enabled: account.enabled } : null;
    }
    return null;
  }

  async run(query, values) {
    if (query.includes("UPDATE admin_accounts")) {
      const [salt, hash, iterations, updatedAt, username, role, sessionVersion] = values;
      const account = this.accounts.get(username);
      if (!account || account.role !== role || account.session_version !== sessionVersion) {
        return { meta: { changes: 0 } };
      }
      Object.assign(account, {
        password_salt: salt,
        password_hash: hash,
        password_iterations: iterations,
        session_version: account.session_version + 1,
        updated_at: updatedAt,
      });
      return { meta: { changes: 1 } };
    }
    if (query.includes("INSERT INTO admin_accounts") && query.includes("'owner'")) {
      const [username, salt, hash, iterations, createdAt, updatedAt] = values;
      const previous = [...this.accounts.values()].find((item) => item.role === "owner");
      if (previous && previous.username !== username) this.accounts.delete(previous.username);
      this.accounts.set(username, {
        username,
        role: "owner",
        password_salt: salt,
        password_hash: hash,
        password_iterations: iterations,
        session_version: previous ? previous.session_version + 1 : 0,
        enabled: 1,
        created_at: previous?.created_at || createdAt,
        updated_at: updatedAt,
      });
      return { meta: { changes: 1 } };
    }
    if (query.includes("INSERT INTO admin_accounts") && query.includes("'operator'")) {
      const [salt, hash, iterations, createdAt, updatedAt] = values;
      const previous = [...this.accounts.values()].find((item) => item.role === "operator");
      this.accounts.set("operasional", {
        username: "operasional",
        role: "operator",
        password_salt: salt,
        password_hash: hash,
        password_iterations: iterations,
        session_version: previous ? previous.session_version + 1 : 0,
        enabled: 1,
        created_at: previous?.created_at || createdAt,
        updated_at: updatedAt,
      });
      return { meta: { changes: 1 } };
    }
    return { meta: { changes: 1 } };
  }

  async all(query) {
    if (query.includes("FROM orders")) return { results: [] };
    return { results: [] };
  }

  async batch(statements) {
    const createDeveloper = statements[0];
    if (!this.authInitialized && ![...this.accounts.values()].some((item) => item.role === "developer")) {
      const [username, salt, hash, iterations, createdAt, updatedAt] = createDeveloper.values;
      this.accounts.set(username, {
        username,
        role: "developer",
        password_salt: salt,
        password_hash: hash,
        password_iterations: iterations,
        session_version: 0,
        enabled: 1,
        created_at: createdAt,
        updated_at: updatedAt,
      });
    }
    if ([...this.accounts.values()].some((item) => item.role === "developer")) this.authInitialized = true;
    return [];
  }
}

function requestWithCookie(path, cookie, options = {}) {
  return new Request(`https://kedai.test${path}`, {
    ...options,
    headers: { ...(options.headers || {}), cookie },
  });
}

function cookiePair(setCookie) {
  return setCookie.split(";", 1)[0];
}

test("kredensial bootstrap membuat akun Developer dengan hash di D1, sekali saja", async () => {
  const db = new MemoryAdminDb();
  const identity = await verifyAdminCredentials(db, env.ADMIN_USERNAME, env.ADMIN_PASSWORD, env);
  assert.deepEqual(identity, { username: "kedai-admin", role: "developer", sessionVersion: 0 });
  assert.equal(db.authInitialized, true);
  assert.notEqual(db.accounts.get("kedai-admin").password_hash, env.ADMIN_PASSWORD);
  assert.equal(db.accounts.get("kedai-admin").password_iterations, 100_000);

  const oldBootstrapPassword = await verifyAdminCredentials(db, env.ADMIN_USERNAME, "a-different-valid-password", env);
  assert.equal(oldBootstrapPassword, null);
});

test("login tetap memverifikasi hash akun lama dengan jumlah iterasi tersimpan", async () => {
  const db = new MemoryAdminDb({
    initialized: true,
    ownerPasswordRecord: legacyPasswordRecord,
  });
  const identity = await verifyAdminCredentials(db, env.ADMIN_USERNAME, env.ADMIN_PASSWORD, env);
  assert.equal(identity.username, env.ADMIN_USERNAME);
});

test("bootstrap ditolak jika konfigurasi Developer belum memenuhi kebijakan password", async () => {
  const db = new MemoryAdminDb();
  await assert.rejects(
    verifyAdminCredentials(db, "kedai-admin", "a-valid-password-long-enough", {
      ADMIN_SESSION_SECRET: env.ADMIN_SESSION_SECRET,
    }),
    (error) => error.status === 503,
  );
  assert.equal(db.authInitialized, false);
});

test("cookie sesi bertanda tangan terikat ke akun dan session version", async () => {
  const db = new MemoryAdminDb({ initialized: true });
  const identity = { username: env.ADMIN_USERNAME, role: "owner", sessionVersion: 0 };
  const cookie = cookiePair(await createAdminSessionCookie(identity, new Request("https://kedai.test/"), env));
  const authorized = await requireAdmin(requestWithCookie("/api/admin/orders", cookie), env, db);
  assert.deepEqual(authorized.identity, identity);

  const [name, token] = cookie.split("=");
  const [payload, signature] = token.split(".");
  const tampered = `${name}=${payload}.${`${signature.startsWith("A") ? "B" : "A"}${signature.slice(1)}`}`;
  const rejected = await requireAdmin(requestWithCookie("/api/admin/orders", tampered), env, db);
  assert.equal(rejected.response.status, 401);

  db.accounts.get(env.ADMIN_USERNAME).session_version = 1;
  const revoked = await requireAdmin(requestWithCookie("/api/admin/orders", cookie), env, db);
  assert.equal(revoked.response.status, 401);
});

test("login awal memakai bootstrap dan menerbitkan sesi Developer", async () => {
  const db = new MemoryAdminDb();
  const response = await worker.fetch(new Request("https://kedai.test/api/admin/login", {
    method: "POST",
    headers: {
      origin: "https://kedai.test",
      "content-type": "application/json",
      "CF-Connecting-IP": "192.0.2.10",
    },
    body: JSON.stringify({ username: env.ADMIN_USERNAME, password: env.ADMIN_PASSWORD, expectedRole: "developer" }),
  }), { ...env, DB: db });
  assert.equal(response.status, 200);
  assert.match(response.headers.get("set-cookie"), /HttpOnly/);
  assert.equal(db.authInitialized, true);
});

test("Developer membuat akun Owner baru dan role Owner login terpisah", async () => {
  const db = new MemoryAdminDb({ initialized: true, developer: true });
  const developerCookie = cookiePair(await createAdminSessionCookie({
    username: env.ADMIN_USERNAME,
    role: "developer",
    sessionVersion: 0,
  }, new Request("https://kedai.test/"), env));
  const response = await worker.fetch(requestWithCookie("/api/admin/owner/account", developerCookie, {
    method: "PUT",
    headers: { origin: "https://kedai.test", "content-type": "application/json" },
    body: JSON.stringify({
      username: "pemilik-kedai",
      newPassword: "a-secure-owner-password-long-enough",
    }),
  }), { ...env, DB: db });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { username: "pemilik-kedai", configured: true });
  assert.equal(db.accounts.get("pemilik-kedai").role, "owner");
  const session = await worker.fetch(requestWithCookie("/api/admin/session", developerCookie, {
    method: "GET",
  }), { ...env, DB: db });
  assert.deepEqual(await session.json(), {
    username: env.ADMIN_USERNAME,
    role: "developer",
    operatorConfigured: false,
    ownerConfigured: true,
    ownerUsername: "pemilik-kedai",
  });
  const settings = await worker.fetch(requestWithCookie("/api/admin/settings", developerCookie), { ...env, DB: db });
  assert.equal(settings.status, 200);

  const ownerLogin = await worker.fetch(new Request("https://kedai.test/api/admin/login", {
    method: "POST",
    headers: {
      origin: "https://kedai.test",
      "content-type": "application/json",
      "CF-Connecting-IP": "192.0.2.12",
    },
    body: JSON.stringify({
      username: "pemilik-kedai",
      password: "a-secure-owner-password-long-enough",
      expectedRole: "owner",
    }),
  }), { ...env, DB: db });
  assert.equal(ownerLogin.status, 200);
});

test("login membatasi percobaan per alamat IP", async () => {
  const db = new MemoryAdminDb({ initialized: true });
  for (let attempt = 1; attempt <= 11; attempt += 1) {
    const response = await worker.fetch(new Request("https://kedai.test/api/admin/login", {
      method: "POST",
      headers: {
        origin: "https://kedai.test",
        "content-type": "application/json",
        "CF-Connecting-IP": "192.0.2.11",
      },
      body: JSON.stringify({ username: "unknown-user", password: "a-valid-length-password" }),
    }), { ...env, DB: db });
    assert.equal(response.status, attempt <= 10 ? 401 : 429);
  }
});

test("akun Operasional tidak dapat mengakses ringkasan omzet atau pengaturan", async () => {
  const db = new MemoryAdminDb({ initialized: true, operator: true });
  const cookie = cookiePair(await createAdminSessionCookie({
    username: "operasional",
    role: "operator",
    sessionVersion: 0,
  }, new Request("https://kedai.test/"), env));

  const session = await worker.fetch(requestWithCookie("/api/admin/session", cookie), { ...env, DB: db });
  assert.deepEqual(await session.json(), {
    username: "operasional",
    role: "operator",
    operatorConfigured: false,
  });
  const orders = await worker.fetch(requestWithCookie("/api/admin/orders", cookie), { ...env, DB: db });
  assert.equal(orders.status, 200);
  const summary = await worker.fetch(requestWithCookie("/api/admin/summary/today", cookie), { ...env, DB: db });
  assert.equal(summary.status, 403);
  const settings = await worker.fetch(requestWithCookie("/api/admin/settings", cookie), { ...env, DB: db });
  assert.equal(settings.status, 403);
  const ownerAccount = await worker.fetch(requestWithCookie("/api/admin/owner/account", cookie, {
    method: "PUT",
    headers: { origin: "https://kedai.test", "content-type": "application/json" },
    body: JSON.stringify({ username: "pemilik-kedai", newPassword: "a-secure-owner-password-long-enough" }),
  }), { ...env, DB: db });
  assert.equal(ownerAccount.status, 403);
});

test("akses laporan dan perubahan status dibatasi sesuai peran", async () => {
  const db = new MemoryAdminDb({ initialized: true, operator: true });
  const makeCookie = (username, role) => createAdminSessionCookie({
    username,
    role,
    sessionVersion: 0,
  }, new Request("https://kedai.test/"), env).then(cookiePair);
  const ownerCookie = await makeCookie(env.ADMIN_USERNAME, "owner");
  const operatorCookie = await makeCookie("operasional", "operator");

  const report = await worker.fetch(requestWithCookie("/api/admin/reports/monthly?month=2026-06", ownerCookie), {
    ...env,
    DB: db,
  });
  assert.equal(report.status, 200);
  assert.deepEqual(await report.json(), {
    month: "2026-06",
    orderCount: 0,
    salesTotal: 0,
    platformFeeTotal: 0,
    orders: [],
  });

  const operatorReport = await worker.fetch(requestWithCookie("/api/admin/reports/monthly?month=2026-06", operatorCookie), {
    ...env,
    DB: db,
  });
  assert.equal(operatorReport.status, 403);

  const markPaid = (cookie, status) => worker.fetch(requestWithCookie(
    "/api/admin/orders/KOTAKU-123/status",
    cookie,
    {
      method: "POST",
      headers: { origin: "https://kedai.test", "content-type": "application/json" },
      body: JSON.stringify({ status }),
    },
  ), { ...env, DB: db });
  assert.equal((await markPaid(ownerCookie, "LUNAS")).status, 403);
  assert.equal((await markPaid(operatorCookie, "SELESAI")).status, 403);
});

test("Owner dapat mengganti password dan sesi lama langsung dicabut", async () => {
  const db = new MemoryAdminDb({ initialized: true });
  const cookie = cookiePair(await createAdminSessionCookie({
    username: env.ADMIN_USERNAME,
    role: "owner",
    sessionVersion: 0,
  }, new Request("https://kedai.test/"), env));
  const response = await worker.fetch(requestWithCookie("/api/admin/password", cookie, {
    method: "POST",
    headers: { origin: "https://kedai.test", "content-type": "application/json" },
    body: JSON.stringify({
      currentPassword: env.ADMIN_PASSWORD,
      newPassword: "a-new-owner-password-long-enough",
    }),
  }), { ...env, DB: db });
  assert.equal(response.status, 200);
  assert.match(response.headers.get("set-cookie"), /HttpOnly/);
  const oldSession = await requireAdmin(requestWithCookie("/api/admin/session", cookie), env, db);
  assert.equal(oldSession.response.status, 401);
  assert.equal(await verifyAdminCredentials(
    db,
    env.ADMIN_USERNAME,
    "a-new-owner-password-long-enough",
    env,
    "owner",
  ).then(Boolean), true);
});

test("Owner dapat mengatur password Operasional dan rotasi mencabut sesi lama", async () => {
  const db = new MemoryAdminDb({ initialized: true });
  const ownerCookie = cookiePair(await createAdminSessionCookie({
    username: env.ADMIN_USERNAME,
    role: "owner",
    sessionVersion: 0,
  }, new Request("https://kedai.test/"), env));
  const setPassword = (newPassword) => worker.fetch(requestWithCookie(
    "/api/admin/operator/password",
    ownerCookie,
    {
      method: "PUT",
      headers: { origin: "https://kedai.test", "content-type": "application/json" },
      body: JSON.stringify({ newPassword }),
    },
  ), { ...env, DB: db });
  const firstSet = await setPassword("a-shared-operator-password-16");
  assert.equal(firstSet.status, 200);
  assert.notEqual(db.accounts.get("operasional").password_hash, "a-shared-operator-password-16");

  const operatorCookie = cookiePair(await createAdminSessionCookie({
    username: "operasional",
    role: "operator",
    sessionVersion: 0,
  }, new Request("https://kedai.test/"), env));
  const stillAuthorized = await requireAdmin(
    requestWithCookie("/api/admin/orders", operatorCookie),
    env,
    db,
  );
  assert.equal(stillAuthorized.identity.role, "operator");

  const secondSet = await setPassword("a-new-shared-operator-password-17");
  assert.equal(secondSet.status, 200);
  const revoked = await requireAdmin(
    requestWithCookie("/api/admin/orders", operatorCookie),
    env,
    db,
  );
  assert.equal(revoked.response.status, 401);
});
