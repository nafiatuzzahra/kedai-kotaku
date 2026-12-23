function decodeBase64Url(value) {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const bytes = Uint8Array.from(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "=")), (char) => char.charCodeAt(0));
  return bytes;
}

function decodeJsonPart(value) {
  return JSON.parse(new TextDecoder().decode(decodeBase64Url(value)));
}

let cachedAccessKeys;
let cachedAccessKeysUntil = 0;

export async function getAccessIdentity(request, env) {
  const teamDomain = env.ACCESS_TEAM_DOMAIN?.trim().replace(/^https?:\/\//, "").replace(/\/$/, "");
  const audience = env.ACCESS_AUD?.trim();
  const assertion = request.headers.get("Cf-Access-Jwt-Assertion");
  if (!teamDomain || !audience || !assertion) return null;

  const parts = assertion.split(".");
  if (parts.length !== 3) return null;
  let header;
  let claims;
  try {
    header = decodeJsonPart(parts[0]);
    claims = decodeJsonPart(parts[1]);
  } catch {
    return null;
  }
  if (header.alg !== "RS256" || typeof header.kid !== "string") return null;
  if (claims.iss !== `https://${teamDomain}` || !Number.isFinite(claims.exp) || claims.exp <= Date.now() / 1000) {
    return null;
  }
  if (Number.isFinite(claims.nbf) && claims.nbf > Date.now() / 1000) return null;
  const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!audiences.includes(audience)) return null;
  if (typeof claims.email !== "string") return null;

  if (!cachedAccessKeys || cachedAccessKeysUntil < Date.now()) {
    let response;
    try {
      response = await fetch(`https://${teamDomain}/cdn-cgi/access/certs`);
    } catch (cause) {
      const error = new Error("Cloudflare Access tidak dapat diverifikasi.");
      error.status = 503;
      error.cause = cause;
      throw error;
    }
    if (!response.ok) {
      const error = new Error("Cloudflare Access tidak dapat diverifikasi.");
      error.status = 503;
      throw error;
    }
    const jwks = await response.json();
    cachedAccessKeys = jwks.keys || [];
    cachedAccessKeysUntil = Date.now() + 5 * 60 * 1000;
  }
  const jwk = cachedAccessKeys.find((key) => key.kid === header.kid && key.kty === "RSA");
  if (!jwk) return null;
  try {
    const publicKey = await crypto.subtle.importKey(
      "jwk",
      jwk,
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["verify"],
    );
    const signature = decodeBase64Url(parts[2]);
    const signedContent = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
    const valid = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", publicKey, signature, signedContent);
    if (!valid) return null;
    return { email: claims.email.toLowerCase() };
  } catch {
    return null;
  }
}

export async function requireAdmin(request, env) {
  const identity = await getAccessIdentity(request, env);
  if (!identity) return { response: json({ error: "Silakan login melalui Cloudflare Access." }, 401) };
  const allowed = (env.ADMIN_EMAILS || "")
    .split(",")
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);
  if (!allowed.includes(identity.email)) {
    return { response: json({ error: "Akun ini tidak memiliki akses admin." }, 403) };
  }
  return { identity };
}

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

export { json };
