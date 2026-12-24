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

class MemoryAdminDb {
  constructor({ initialized = false, operator = false } = {}) {
    this.accounts = new Map();
    this.authInitialized = initialized;
    this.loginAttempts = 0;
    if (initialized) {
      this.accounts.set(env.ADMIN_USERNAME, {
        username: env.ADMIN_USERNAME,
        role: "owner",
        password_salt: passwordRecord.salt,
        password_hash: passwordRecord.hash,
        session_version: 0,
        enabled: 1,
      });
    }
    if (operator) {
      this.accounts.set("operasional", {
        username: "operasional",
        role: "operator",
        password_salt: passwordRecord.salt,
        password_hash: passwordRecord.hash,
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
    return null;
  }

  async run(query, values) {
    if (query.includes("UPDATE admin_accounts")) {
      const [salt, hash, updatedAt, username, sessionVersion] = values;
      const account = this.accounts.get(username);
      if (!account || account.session_version !== sessionVersion) return { meta: { changes: 0 } };
      Object.assign(account, {
        password_salt: salt,
        password_hash: hash,
        session_version: account.session_version + 1,
        updated_at: updatedAt,
      });
      return { meta: { changes: 1 } };
    }
    if (query.includes("INSERT INTO admin_accounts") && query.includes("'operator'")) {
      const [salt, hash, createdAt, updatedAt] = values;
      const previous = [...this.accounts.values()].find((item) => item.role === "operator");
      this.accounts.set("operasional", {
        username: "operasional",
        role: "operator",
        password_salt: salt,
        password_hash: hash,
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
    const createOwner = statements[0];
    if (!this.authInitialized && ![...this.accounts.values()].some((item) => item.role === "owner")) {
      const [username, salt, hash, createdAt, updatedAt] = createOwner.values;
      this.accounts.set(username, {
        username,
        role: "owner",
        password_salt: salt,
        password_hash: hash,
        session_version: 0,
        enabled: 1,
        created_at: createdAt,
        updated_at: updatedAt,
      });
    }
    if ([...this.accounts.values()].some((item) => item.role === "owner")) this.authInitialized = true;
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

test("kredensial bootstrap membuat akun Owner dengan hash di D1, sekali saja", async () => {
  const db = new MemoryAdminDb();
  const identity = await verifyAdminCredentials(db, env.ADMIN_USERNAME, env.ADMIN_PASSWORD, env);
  assert.deepEqual(identity, { username: "kedai-admin", role: "owner", sessionVersion: 0 });
  assert.equal(db.authInitialized, true);
  assert.notEqual(db.accounts.get("kedai-admin").password_hash, env.ADMIN_PASSWORD);

  const oldBootstrapPassword = await verifyAdminCredentials(db, env.ADMIN_USERNAME, "a-different-valid-password", env);
  assert.equal(oldBootstrapPassword, null);
});

test("bootstrap ditolak jika konfigurasi Owner belum memenuhi kebijakan password", async () => {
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

test("login awal memakai bootstrap dan menerbitkan sesi Owner", async () => {
  const db = new MemoryAdminDb();
  const response = await worker.fetch(new Request("https://kedai.test/api/admin/login", {
    method: "POST",
    headers: {
      origin: "https://kedai.test",
      "content-type": "application/json",
      "CF-Connecting-IP": "192.0.2.10",
    },
    body: JSON.stringify({ username: env.ADMIN_USERNAME, password: env.ADMIN_PASSWORD, expectedRole: "owner" }),
  }), { ...env, DB: db });
  assert.equal(response.status, 200);
  assert.match(response.headers.get("set-cookie"), /HttpOnly/);
  assert.equal(db.authInitialized, true);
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
