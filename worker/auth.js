const sessionCookieName = "kk_admin_session";
const sessionLifetimeSeconds = 12 * 60 * 60;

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

function configured(env) {
  return typeof env.ADMIN_USERNAME === "string"
    && env.ADMIN_USERNAME.trim().length > 0
    && typeof env.ADMIN_PASSWORD === "string"
    && env.ADMIN_PASSWORD.length >= 16
    && typeof env.ADMIN_SESSION_SECRET === "string"
    && env.ADMIN_SESSION_SECRET.length >= 32;
}

function cookieOptions(request, maxAge) {
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return `HttpOnly; SameSite=Strict; Path=/api/admin; Max-Age=${maxAge}${secure}`;
}

export async function verifyAdminCredentials(username, password, env) {
  if (!configured(env)) {
    const error = new Error("Login admin belum dikonfigurasi dengan aman.");
    error.status = 503;
    throw error;
  }
  const [validUsername, validPassword] = await Promise.all([
    constantTimeEqual(username, env.ADMIN_USERNAME.trim()),
    constantTimeEqual(password, env.ADMIN_PASSWORD),
  ]);
  return validUsername && validPassword;
}

export async function createAdminSessionCookie(username, request, env) {
  if (!configured(env)) {
    const error = new Error("Login admin belum dikonfigurasi dengan aman.");
    error.status = 503;
    throw error;
  }
  const payload = encodeBase64Url(new TextEncoder().encode(JSON.stringify({
    username,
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

async function getAdminIdentity(request, env) {
  if (!configured(env)) return null;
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
    || claims.username !== env.ADMIN_USERNAME.trim()
    || !Number.isInteger(claims.expiresAt)
    || claims.expiresAt <= Math.floor(Date.now() / 1000)
  ) return null;

  try {
    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(env.ADMIN_SESSION_SECRET),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["verify"],
    );
    const valid = await crypto.subtle.verify(
      "HMAC",
      key,
      signatureBytes,
      new TextEncoder().encode(payload),
    );
    return valid ? { username: claims.username } : null;
  } catch {
    return null;
  }
}

export async function requireAdmin(request, env) {
  if (!configured(env)) {
    return { response: json({ error: "Login admin belum dikonfigurasi dengan aman." }, 503) };
  }
  const identity = await getAdminIdentity(request, env);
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
