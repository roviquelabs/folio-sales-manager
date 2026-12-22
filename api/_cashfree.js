import crypto from "node:crypto";

export const PLANS = {
  "1m": {
    amount: 199,
    currency: "INR",
    days: 30,
    label: "Folio Pro · 1 Month",
  },
  "1y": {
    amount: 1499,
    currency: "INR",
    days: 365,
    label: "Folio Pro · 1 Year",
  },
};

export function getCashfreeConfig() {
  const appId = (process.env.CASHFREE_APP_ID || "").trim();
  const secretKey = (process.env.CASHFREE_SECRET_KEY || "").trim();
  const envFlag = (process.env.CASHFREE_ENV || "").trim().toLowerCase();
  const isSandbox =
    envFlag === "sandbox" ||
    envFlag === "test" ||
    secretKey.includes("_test_");
  const baseUrl = isSandbox
    ? "https://sandbox.cashfree.com/pg"
    : "https://api.cashfree.com/pg";
  return {
    appId,
    secretKey,
    isSandbox,
    mode: isSandbox ? "sandbox" : "production",
    baseUrl,
    configured: Boolean(appId && secretKey),
  };
}

export async function signLicenseCode({
  plan,
  email,
  redeemWindowDays = 30,
  now = Date.now(),
}) {
  const privRaw = (process.env.FOLIO_LICENSE_PRIVATE_JWK || "").trim();
  if (!privRaw) {
    throw new Error("FOLIO_LICENSE_PRIVATE_JWK is not configured on server.");
  }
  const DAY_MS = 24 * 60 * 60 * 1000;
  const redeemUntilMs = now + redeemWindowDays * DAY_MS;
  const planTag = String(plan).toUpperCase();
  const expB36 = redeemUntilMs.toString(36).toUpperCase();

  const cleanEmail = (email || "").trim().toLowerCase();
  let emailTag = "*";
  if (cleanEmail) {
    const digest = crypto.createHash("sha256").update(cleanEmail).digest();
    emailTag = Buffer.from(digest.subarray(0, 4)).toString("hex").toUpperCase();
  }

  const payload = `${planTag}|${expB36}|${emailTag}`;
  const key = await crypto.subtle.importKey(
    "jwk",
    JSON.parse(privRaw),
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
  const sigBuf = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    key,
    new TextEncoder().encode(payload),
  );
  const sig = Buffer.from(sigBuf).toString("base64url");
  return `FOLIO.${planTag}.${expB36}.${emailTag}.${sig}`;
}

export function sanitizePhone(phone) {
  const digits = String(phone || "").replace(/\D+/g, "");
  if (digits.length >= 10) return digits.slice(-10);
  return "9999999999";
}

export function applyCors(req, res) {
  if (typeof res?.setHeader === "function") {
    const origin = String(req?.headers?.origin || "*");
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Methods", "GET,POST,DELETE,OPTIONS");
    res.setHeader(
      "Access-Control-Allow-Headers",
      "Content-Type,x-admin-key,x-admin-email",
    );
  }
  if (req?.method === "OPTIONS") {
    res.status(204).end?.();
    return true;
  }
  return false;
}

export function resolveSafeOrigin(req, requestedOrigin) {
  const candidate = String(requestedOrigin || req?.headers?.origin || "").trim();
  const isPublicHttp =
    /^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(candidate) &&
    !/^https:\/\/localhost(:\d+)?$/i.test(candidate);
  if (isPublicHttp) {
    return candidate;
  }
  const host = String(req?.headers?.host || "").trim();
  if (host) {
    const proto = /^localhost|^127\.0\.0\.1/.test(host) ? "http" : "https";
    return `${proto}://${host}`;
  }
  if (/^http:\/\/[a-z0-9.-]+(:\d+)?$/i.test(candidate)) {
    return candidate;
  }
  return "https://folio-sales-manager.vercel.app";
}
