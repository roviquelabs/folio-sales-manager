import crypto from "node:crypto";

const REFRESH_KEY_PREFIX = "folio:google_rt:";
export const SESSION_COOKIE_NAME = "folio_gs";
const SESSION_MAX_AGE_SEC = 180 * 24 * 60 * 60; // 180 days

function getClientId() {
  return String(
    process.env.GOOGLE_CLIENT_ID || process.env.VITE_GOOGLE_CLIENT_ID || "",
  ).trim();
}

function getClientSecret() {
  return String(process.env.GOOGLE_CLIENT_SECRET || "").trim();
}

function getSessionSecret() {
  return String(process.env.SESSION_SECRET || getClientSecret() || "").trim();
}

export function isGoogleOAuthServerConfigured() {
  return Boolean(getClientId() && getClientSecret());
}

function isProductionEnv() {
  return (
    process.env.NODE_ENV === "production" ||
    process.env.VERCEL_ENV === "production"
  );
}

function deriveKey(secret) {
  return crypto.createHash("sha256").update(`folio-google-rt:${secret}`).digest();
}

export function encryptSecret(plainText) {
  const secret = getSessionSecret();
  if (!secret) throw new Error("Server encryption key is not configured.");
  const key = deriveKey(secret);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plainText, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("base64url")}.${tag.toString("base64url")}.${encrypted.toString("base64url")}`;
}

export function decryptSecret(payload) {
  const secret = getSessionSecret();
  if (!secret) throw new Error("Server encryption key is not configured.");
  const parts = String(payload || "").split(".");
  if (parts.length !== 3) throw new Error("Invalid encrypted token format.");
  const [ivB64, tagB64, dataB64] = parts;
  const key = deriveKey(secret);
  const iv = Buffer.from(ivB64, "base64url");
  const tag = Buffer.from(tagB64, "base64url");
  const data = Buffer.from(dataB64, "base64url");
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
}

function signCookieValue(payloadB64) {
  const secret = getSessionSecret();
  return crypto
    .createHmac("sha256", `folio-gs:${secret}`)
    .update(payloadB64)
    .digest("base64url");
}

export function createSessionCookieHeader(email) {
  const payload = {
    email: String(email || "").trim().toLowerCase(),
    iat: Date.now(),
    exp: Date.now() + SESSION_MAX_AGE_SEC * 1000,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = signCookieValue(payloadB64);
  const value = `${payloadB64}.${sig}`;
  const secure = isProductionEnv() ? "; Secure" : "";
  return `${SESSION_COOKIE_NAME}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_MAX_AGE_SEC}${secure}`;
}

export function clearSessionCookieHeader() {
  const secure = isProductionEnv() ? "; Secure" : "";
  return `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`;
}

export function readSessionCookieEmail(req) {
  const secret = getSessionSecret();
  if (!secret) return null;
  const rawCookie = String(req?.headers?.cookie || "");
  if (!rawCookie) return null;
  const pairs = rawCookie.split(";");
  let token = "";
  for (const part of pairs) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    if (k === SESSION_COOKIE_NAME) {
      token = part.slice(idx + 1).trim();
      break;
    }
  }
  if (!token) return null;
  const dot = token.indexOf(".");
  if (dot <= 0) return null;
  const payloadB64 = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expected = signCookieValue(payloadB64);
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8"));
    if (!parsed?.email || typeof parsed.email !== "string") return null;
    if (Number.isFinite(parsed.exp) && parsed.exp < Date.now()) return null;
    return parsed.email.trim().toLowerCase();
  } catch {
    return null;
  }
}

function getKvConfig() {
  const url = (
    process.env.KV_REST_API_URL ||
    process.env.UPSTASH_REDIS_REST_URL ||
    ""
  )
    .trim()
    .replace(/\/+$/, "");
  const token = (
    process.env.KV_REST_API_TOKEN ||
    process.env.UPSTASH_REDIS_REST_TOKEN ||
    ""
  ).trim();
  return { url, token, configured: Boolean(url && token) };
}

function getMemoryRefreshStore() {
  const g = globalThis;
  if (!g.__folioGoogleRefreshMap) g.__folioGoogleRefreshMap = new Map();
  return g.__folioGoogleRefreshMap;
}

export async function saveEncryptedRefreshToken(email, refreshToken) {
  const cleanEmail = String(email || "").trim().toLowerCase();
  if (!cleanEmail || !refreshToken) return;
  const encrypted = encryptSecret(refreshToken);
  const kv = getKvConfig();
  if (!kv.configured) {
    if (isProductionEnv()) {
      throw new Error("Database is not configured.");
    }
    getMemoryRefreshStore().set(cleanEmail, encrypted);
    return;
  }
  const key = `${REFRESH_KEY_PREFIX}${cleanEmail}`;
  const res = await fetch(`${kv.url}/set/${encodeURIComponent(key)}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${kv.token}`,
      "Content-Type": "text/plain; charset=utf-8",
    },
    body: encrypted,
  });
  if (!res.ok) {
    throw new Error("Could not store Google connection securely.");
  }
}

export async function loadRefreshToken(email) {
  const cleanEmail = String(email || "").trim().toLowerCase();
  if (!cleanEmail) return null;
  const kv = getKvConfig();
  let encrypted = null;
  if (!kv.configured) {
    if (isProductionEnv()) {
      throw new Error("Database is not configured.");
    }
    encrypted = getMemoryRefreshStore().get(cleanEmail) || null;
  } else {
    const key = `${REFRESH_KEY_PREFIX}${cleanEmail}`;
    const res = await fetch(`${kv.url}/get/${encodeURIComponent(key)}`, {
      headers: { Authorization: `Bearer ${kv.token}` },
      cache: "no-store",
    });
    if (!res.ok) {
      throw new Error("Database read failed.");
    }
    const data = await res.json();
    encrypted = typeof data?.result === "string" ? data.result : null;
  }
  if (!encrypted) return null;
  return decryptSecret(encrypted);
}

export async function deleteRefreshToken(email) {
  const cleanEmail = String(email || "").trim().toLowerCase();
  if (!cleanEmail) return;
  const kv = getKvConfig();
  if (!kv.configured) {
    getMemoryRefreshStore().delete(cleanEmail);
    return;
  }
  const key = `${REFRESH_KEY_PREFIX}${cleanEmail}`;
  await fetch(`${kv.url}/del/${encodeURIComponent(key)}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${kv.token}` },
  }).catch(() => {});
}

export async function exchangeCodeForTokens(
  code,
  redirectUri = "postmessage",
  fetchImpl = globalThis.fetch,
) {
  const body = new URLSearchParams({
    code: String(code || "").trim(),
    client_id: getClientId(),
    client_secret: getClientSecret(),
    redirect_uri: redirectUri,
    grant_type: "authorization_code",
  });
  const res = await fetchImpl("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.access_token) {
    return {
      ok: false,
      status: res.status || 400,
      error: data?.error_description || data?.error || "Could not complete Google sign-in.",
    };
  }
  return {
    ok: true,
    accessToken: data.access_token,
    refreshToken: data.refresh_token || null,
    expiresIn: Number(data.expires_in) || 3600,
  };
}

export async function refreshGoogleAccessToken(
  refreshToken,
  fetchImpl = globalThis.fetch,
) {
  const body = new URLSearchParams({
    client_id: getClientId(),
    client_secret: getClientSecret(),
    refresh_token: refreshToken,
    grant_type: "refresh_token",
  });
  const res = await fetchImpl("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.access_token) {
    const errCode = String(data?.error || "");
    const revoked =
      errCode === "invalid_grant" ||
      errCode === "unauthorized_client" ||
      res.status === 400 ||
      res.status === 401;
    return {
      ok: false,
      revoked,
      status: res.status || 503,
      error: revoked
        ? "Google authorization has expired or been revoked."
        : "Temporary error refreshing Google access.",
    };
  }
  return {
    ok: true,
    accessToken: data.access_token,
    expiresIn: Number(data.expires_in) || 3600,
  };
}

export async function fetchGoogleUserInfo(accessToken, fetchImpl = globalThis.fetch) {
  const res = await fetchImpl("https://www.googleapis.com/oauth2/v3/userinfo", {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) return null;
  const info = await res.json().catch(() => null);
  if (!info?.email) return null;
  return {
    email: String(info.email).trim().toLowerCase(),
    name: String(info.name || info.email),
    picture: typeof info.picture === "string" ? info.picture : undefined,
  };
}

export async function revokeGoogleToken(token, fetchImpl = globalThis.fetch) {
  if (!token) return;
  try {
    await fetchImpl("https://oauth2.googleapis.com/revoke", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ token }).toString(),
    });
  } catch {
    // Best-effort revocation
  }
}
