const sessionCookieName = "kk_admin_session";
const sessionLifetimeSeconds = 12 * 60 * 60;
const passwordIterations = 100_000;
const reservedOperatorUsername = "operasional";

function encodeBase64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function decodeBase64Url(value) {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(
    atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "=")),
    (character) => character.charCodeAt(0),
  );
}

async function digest(value) {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
}

async function constantTimeEqual(left, right) {
  const [leftDigest, rightDigest] = await Promise.all([digest(left), digest(right)]);
  let difference = 0;
  for (let index = 0; index < leftDigest.length; index += 1) {
    difference |= leftDigest[index] ^ rightDigest[index];
  }
  return difference === 0;
}

function sessionSecretConfigured(env) {
  return typeof env.ADMIN_SESSION_SECRET === "string" && env.ADMIN_SESSION_SECRET.length >= 32;
}

function bootstrapCredentialsConfigured(env) {
  return typeof env.ADMIN_USERNAME === "string"
    && env.ADMIN_USERNAME.trim().length > 0
    && env.ADMIN_USERNAME.trim().length <= 100
    && env.ADMIN_USERNAME.trim().toLowerCase() !== reservedOperatorUsername
    && typeof env.ADMIN_PASSWORD === "string"
    && env.ADMIN_PASSWORD.length >= 16
    && env.ADMIN_PASSWORD.length <= 200
    && env.ADMIN_SESSION_SECRET !== env.ADMIN_PASSWORD;
}

function passwordIsValid(password) {
  return typeof password === "string" && password.length >= 16 && password.length <= 200;
}

function requireSessionSecret(env) {
  if (!sessionSecretConfigured(env)) {
    const error = new Error("Login admin belum dikonfigurasi dengan aman.");
    error.status = 503;
    throw error;
  }
}

async function passwordHash(password, salt, iterations) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits({
    name: "PBKDF2",
    salt,
    iterations,
    hash: "SHA-256",
  }, key, 256);
  return new Uint8Array(bits);
}

export async function createPasswordRecord(password) {
  if (!passwordIsValid(password)) {
    const error = new Error("Kata sandi harus terdiri dari 16 sampai 200 karakter.");
    error.status = 400;
    throw error;
  }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await passwordHash(password, salt, passwordIterations);
  return {
    salt: encodeBase64Url(salt),
    hash: encodeBase64Url(hash),
    iterations: passwordIterations,
  };
}

async function verifyPassword(password, salt, hash, iterations) {
  let saltBytes;
  try {
    saltBytes = decodeBase64Url(salt);
  } catch {
    return false;
  }
  if (saltBytes.length !== 16 || !Number.isInteger(iterations) || iterations < 1) return false;
  const candidate = encodeBase64Url(await passwordHash(password, saltBytes, iterations));
  return constantTimeEqual(candidate, hash);
}

function authNotInitialized() {
  const error = new Error("Login admin belum dikonfigurasi dengan aman.");
  error.status = 503;
  return error;
}

async function bootstrapDeveloper(db, username, password, env) {
  const state = await db.prepare("SELECT id FROM admin_auth_state WHERE id = 1").first();
  if (state) return;
  if (!bootstrapCredentialsConfigured(env)) throw authNotInitialized();
  if (
    username !== env.ADMIN_USERNAME.trim()
    || !await constantTimeEqual(password, env.ADMIN_PASSWORD)
  ) return;

  const record = await createPasswordRecord(env.ADMIN_PASSWORD);
  const now = new Date().toISOString();
  await db.batch([
    db.prepare(`
      INSERT INTO admin_accounts (
        username, role, password_salt, password_hash, password_iterations, session_version, enabled, created_at, updated_at
      )
      SELECT ?, 'developer', ?, ?, ?, 0, 1, ?, ?
      WHERE NOT EXISTS (SELECT 1 FROM admin_auth_state WHERE id = 1)
        AND NOT EXISTS (SELECT 1 FROM admin_accounts WHERE role = 'developer')
      ON CONFLICT(role) DO NOTHING
    `).bind(env.ADMIN_USERNAME.trim(), record.salt, record.hash, record.iterations, now, now),
    db.prepare(`
      INSERT INTO admin_auth_state (id, initialized_at)
      SELECT 1, ? WHERE EXISTS (SELECT 1 FROM admin_accounts WHERE role = 'developer')
      ON CONFLICT(id) DO NOTHING
    `).bind(now),
  ]);
}

function cookieOptions(request, maxAge) {
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return `HttpOnly; SameSite=Strict; Path=/api/admin; Max-Age=${maxAge}${secure}`;
}

export async function verifyAdminCredentials(db, username, password, env, expectedRole = null) {
  requireSessionSecret(env);
  if (typeof username !== "string" || username.length > 100 || !passwordIsValid(password)) return null;

  await bootstrapDeveloper(db, username, password, env);
  const account = await db.prepare(`
    SELECT username, role, password_salt, password_hash, password_iterations, session_version, enabled
    FROM admin_accounts WHERE username = ?
  `).bind(username).first();
  if (!account || account.enabled !== 1 || (expectedRole && account.role !== expectedRole)) return null;
  if (!await verifyPassword(
    password,
    account.password_salt,
    account.password_hash,
    account.password_iterations,
  )) return null;
  return {
    username: account.username,
    role: account.role,
    sessionVersion: account.session_version,
  };
}

export async function createAdminSessionCookie(identity, request, env) {
  requireSessionSecret(env);
  const payload = encodeBase64Url(new TextEncoder().encode(JSON.stringify({
    username: identity.username,
    sessionVersion: identity.sessionVersion,
    expiresAt: Math.floor(Date.now() / 1000) + sessionLifetimeSeconds,
  })));
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(env.ADMIN_SESSION_SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload)));
  return `${sessionCookieName}=${payload}.${encodeBase64Url(signature)}; ${cookieOptions(request, sessionLifetimeSeconds)}`;
}

export function clearAdminSessionCookie(request) {
  return `${sessionCookieName}=; ${cookieOptions(request, 0)}`;
}

function getSessionToken(request) {
  const cookie = request.headers.get("cookie") || "";
  const entry = cookie.split(";").map((part) => part.trim())
    .find((part) => part.startsWith(`${sessionCookieName}=`));
  return entry?.slice(sessionCookieName.length + 1) || "";
}

async function getAdminIdentity(request, env, db) {
  requireSessionSecret(env);
  const [payload, signature, extra] = getSessionToken(request).split(".");
  if (!payload || !signature || extra) return null;
  let claims;
  let signatureBytes;
  try {
    claims = JSON.parse(new TextDecoder().decode(decodeBase64Url(payload)));
    signatureBytes = decodeBase64Url(signature);
  } catch {
    return null;
  }
  if (
    typeof claims.username !== "string"
    || !Number.isInteger(claims.sessionVersion)
    || !Number.isInteger(claims.expiresAt)
    || claims.expiresAt <= Math.floor(Date.now() / 1000)
  ) return null;

  let valid;
  try {
    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(env.ADMIN_SESSION_SECRET),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["verify"],
    );
    valid = await crypto.subtle.verify(
      "HMAC",
      key,
      signatureBytes,
      new TextEncoder().encode(payload),
    );
  } catch {
    return null;
  }
  if (!valid) return null;
  const account = await db.prepare(`
    SELECT username, role, session_version, enabled
    FROM admin_accounts WHERE username = ?
  `).bind(claims.username).first();
  if (
    !account
    || account.enabled !== 1
    || account.session_version !== claims.sessionVersion
    || !["developer", "owner", "operator"].includes(account.role)
  ) return null;
  return {
    username: account.username,
    role: account.role,
    sessionVersion: account.session_version,
  };
}

export async function requireAdmin(request, env, db) {
  requireSessionSecret(env);
  const identity = await getAdminIdentity(request, env, db);
  if (!identity) return { response: json({ error: "Silakan login untuk membuka dashboard admin." }, 401) };
  return { identity };
}

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

export { json };
