const NATIVE_ORIGINS = [
  "https://localhost", // Android Capacitor (androidScheme: "https")
  "capacitor://localhost", // iOS Capacitor
];

const ELECTRON_LOOPBACK_RE = /^http:\/\/127\.0\.0\.1:\d{1,5}$/;

const DEV_ORIGINS = [
  "http://localhost:5173",
  "http://127.0.0.1:5173",
  "http://localhost:4173",
  "http://127.0.0.1:4173",
  "http://localhost:4188",
  "http://127.0.0.1:4188",
];

function isProductionEnv() {
  return (
    process.env.NODE_ENV === "production" ||
    process.env.VERCEL_ENV === "production"
  );
}

function parseList(raw) {
  return String(raw || "")
    .split(/[,\s;]+/)
    .map((s) => s.trim().replace(/\/+$/, ""))
    .filter(Boolean);
}

export function getAllowedOrigins() {
  const configured = parseList(process.env.ALLOWED_ORIGINS);
  const webUrl = String(process.env.VITE_WEB_APP_URL || "")
    .trim()
    .replace(/\/+$/, "");
  const out = new Set([...configured, ...NATIVE_ORIGINS]);
  if (webUrl) out.add(webUrl);
  if (!isProductionEnv()) {
    for (const o of DEV_ORIGINS) out.add(o);
  }
  return Array.from(out);
}

export function isSameOriginRequest(origin, req) {
  if (!origin || !req?.headers) return false;
  let originHost = "";
  try {
    originHost = new URL(origin).host.toLowerCase();
  } catch {
    return false;
  }
  const forwardedHost = String(req.headers["x-forwarded-host"] || "")
    .split(",")[0]
    .trim()
    .toLowerCase();
  const host = String(req.headers.host || "")
    .trim()
    .toLowerCase();
  return Boolean(
    originHost && ((forwardedHost && originHost === forwardedHost) || (host && originHost === host)),
  );
}

export function isOriginAllowed(origin, req) {
  if (!origin) return false;
  if (isSameOriginRequest(origin, req)) return true;
  if (getAllowedOrigins().includes(origin)) return true;
  // Electron desktop build serves dist/ on http://127.0.0.1:4179 (or ephemeral port if busy)
  if (ELECTRON_LOOPBACK_RE.test(origin)) return true;
  return false;
}

/**
 * Strict CORS middleware for non-Cashfree API routes.
 * Never falls back to "*" when an Origin header is present.
 * Returns true if the response has already been ended (OPTIONS or rejected origin).
 */
export function applyStrictCors(req, res) {
  const originHeader = String(req?.headers?.origin || "")
    .trim()
    .replace(/\/+$/, "");

  if (typeof res?.setHeader === "function") {
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Methods", "GET,POST,DELETE,OPTIONS");
    res.setHeader(
      "Access-Control-Allow-Headers",
      "Content-Type,Authorization,x-admin-key,x-admin-email",
    );
  }

  if (originHeader) {
    if (!isOriginAllowed(originHeader, req)) {
      res.status(403).json({ error: "Request origin is not allowed." });
      return true;
    }
    if (typeof res?.setHeader === "function") {
      res.setHeader("Access-Control-Allow-Origin", originHeader);
      res.setHeader("Access-Control-Allow-Credentials", "true");
    }
  }

  if (req?.method === "OPTIONS") {
    res.status(204).end?.();
    return true;
  }

  return false;
}

function getClientIp(req) {
  const fwd = String(req?.headers?.["x-forwarded-for"] || "");
  if (fwd) return fwd.split(",")[0].trim() || "unknown";
  const realIp = String(req?.headers?.["x-real-ip"] || "").trim();
  return realIp || "unknown";
}

function getRateStore() {
  const g = globalThis;
  if (!g.__folioRateLimitMap) {
    g.__folioRateLimitMap = new Map();
  }
  return g.__folioRateLimitMap;
}

/**
 * Sliding-window rate limiter per client IP + route key.
 * Returns { ok: true } or { ok: false, status: 429, retryAfterSec }.
 */
export async function checkRateLimit(
  req,
  routeKey,
  { limit = 60, windowMs = 60_000 } = {},
) {
  const ip = getClientIp(req);
  const bucketKey = `${routeKey}:${ip}`;
  const now = Date.now();
  const store = getRateStore();

  // Keep memory bounded if many unique IPs hit a single warm instance
  if (store.size > 5000) {
    for (const [k, entry] of store.entries()) {
      if (entry.resetAt <= now) store.delete(k);
    }
    if (store.size > 5000) store.clear();
  }

  let entry = store.get(bucketKey);
  if (!entry || entry.resetAt <= now) {
    entry = { count: 0, resetAt: now + windowMs };
    store.set(bucketKey, entry);
  }

  entry.count += 1;
  if (entry.count > limit) {
    const retryAfterSec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
    return { ok: false, status: 429, retryAfterSec };
  }

  return { ok: true };
}

export function extractGoogleToken(req, body) {
  const auth = String(req?.headers?.authorization || "").trim();
  const match = /^Bearer\s+(.+)$/i.exec(auth);
  if (match && match[1].trim()) {
    return { accessToken: match[1].trim() };
  }
  if (body?.idToken && typeof body.idToken === "string" && body.idToken.trim()) {
    return { idToken: body.idToken.trim() };
  }
  if (
    body?.accessToken &&
    typeof body.accessToken === "string" &&
    body.accessToken.trim()
  ) {
    return { accessToken: body.accessToken.trim() };
  }
  return null;
}

/**
 * Verifies a Google access token or ID token with Google's tokeninfo endpoint,
 * ensures it was issued for this app (aud/azp matches GOOGLE_CLIENT_ID),
 * and ensures the email is verified.
 */
export async function verifyGoogleToken(req, body, fetchImpl = globalThis.fetch) {
  const expectedClientId = String(
    process.env.GOOGLE_CLIENT_ID || process.env.VITE_GOOGLE_CLIENT_ID || "",
  ).trim();

  if (!expectedClientId) {
    return {
      ok: false,
      status: 503,
      error: "Authentication service is not configured.",
    };
  }

  const tokens = extractGoogleToken(req, body);
  if (!tokens) {
    return {
      ok: false,
      status: 401,
      error: "Valid Google sign-in token is required.",
    };
  }

  const url = tokens.idToken
    ? `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(tokens.idToken)}`
    : `https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(tokens.accessToken)}`;

  let info;
  try {
    const res = await fetchImpl(url, { cache: "no-store" });
    if (!res.ok) {
      return {
        ok: false,
        status: 401,
        error: "Google sign-in token is invalid or expired.",
      };
    }
    info = await res.json();
  } catch {
    return {
      ok: false,
      status: 503,
      error: "Unable to verify sign-in right now. Please try again.",
    };
  }

  const aud = String(info?.aud || "").trim();
  const azp = String(info?.azp || "").trim();
  if (aud !== expectedClientId && azp !== expectedClientId) {
    return {
      ok: false,
      status: 403,
      error: "Sign-in token was not issued for this app.",
    };
  }

  const expiresIn = info?.expires_in !== undefined ? Number(info.expires_in) : NaN;
  const exp = info?.exp !== undefined ? Number(info.exp) : NaN;
  if (Number.isFinite(expiresIn) && expiresIn <= 0) {
    return { ok: false, status: 401, error: "Google sign-in token has expired." };
  }
  if (Number.isFinite(exp) && exp * 1000 <= Date.now()) {
    return { ok: false, status: 401, error: "Google sign-in token has expired." };
  }

  const emailVerified =
    info?.email_verified === true ||
    String(info?.email_verified || "").toLowerCase() === "true";
  const email = String(info?.email || "")
    .trim()
    .toLowerCase();

  if (!email || !email.includes("@") || !emailVerified) {
    return {
      ok: false,
      status: 403,
      error: "A verified Google email address is required.",
    };
  }

  return {
    ok: true,
    email,
    name: typeof info?.name === "string" ? info.name.trim() : "",
  };
}

/**
 * Sends a safe, generic error message to clients without leaking stack traces
 * or internal service errors.
 */
export function sendSafeError(res, status = 500, publicMessage = "Unable to complete request. Please try again.", err) {
  if (err) {
    console.error("[folio-api]", status, err instanceof Error ? err.message : String(err));
  }
  res.status(status).json({ error: publicMessage });
}
