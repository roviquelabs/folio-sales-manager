import crypto from "node:crypto";
import { signLicenseCode } from "./_cashfree.js";
import { claimOrder, releaseOrder, upsertUserRecord } from "./_store.js";

export const DODO_PLANS = {
  "1m": {
    amount: 199,
    currency: "INR",
    days: 30,
    label: "Folio Pro · 1 Month",
    envKey: "DODO_PRODUCT_ID_1M",
  },
  "1y": {
    amount: 1599,
    currency: "INR",
    days: 365,
    label: "Folio Pro · 1 Year",
    envKey: "DODO_PRODUCT_ID_1Y",
  },
};

export function getDodoConfig() {
  const apiKey = String(
    process.env.DODO_PAYMENTS_API_KEY || process.env.DODO_API_KEY || "",
  ).trim();
  const webhookKey = String(
    process.env.DODO_PAYMENTS_WEBHOOK_KEY || process.env.DODO_WEBHOOK_KEY || "",
  ).trim();
  const envFlag = String(process.env.DODO_ENV || "").trim().toLowerCase();
  const isTest =
    envFlag === "test" ||
    envFlag === "test_mode" ||
    envFlag === "sandbox" ||
    apiKey.startsWith("dodo_test_");
  const baseUrl = isTest
    ? "https://test.dodopayments.com"
    : "https://live.dodopayments.com";
  const productIds = {
    "1m": String(process.env.DODO_PRODUCT_ID_1M || "").trim(),
    "1y": String(process.env.DODO_PRODUCT_ID_1Y || "").trim(),
  };

  return {
    apiKey,
    webhookKey,
    isTest,
    mode: isTest ? "test_mode" : "live_mode",
    baseUrl,
    productIds,
    configured: Boolean(apiKey && (productIds["1m"] || productIds["1y"])),
  };
}

/**
 * Verifies Dodo Payments Standard Webhooks HMAC-SHA256 signature.
 * Spec: HMAC-SHA256(base64_decode(secret without "whsec_"), "${id}.${timestamp}.${rawBody}")
 */
export function verifyDodoWebhookSignature({
  rawBody,
  headers,
  secret,
  nowMs = Date.now(),
  toleranceSec = 300,
}) {
  const cleanSecret = String(secret || "").trim();
  if (!cleanSecret) return { ok: false, error: "Webhook secret is not configured." };

  const id = String(headers?.["webhook-id"] || "").trim();
  const timestamp = String(headers?.["webhook-timestamp"] || "").trim();
  const sigHeader = String(headers?.["webhook-signature"] || "").trim();
  if (!id || !timestamp || !sigHeader) {
    return { ok: false, error: "Missing webhook signature headers." };
  }

  const tsNum = Number(timestamp);
  if (!Number.isFinite(tsNum)) {
    return { ok: false, error: "Invalid webhook timestamp." };
  }
  const ageSec = Math.abs(Math.floor(nowMs / 1000) - tsNum);
  if (ageSec > toleranceSec) {
    return { ok: false, error: "Webhook timestamp outside tolerance." };
  }

  const keyB64 = cleanSecret.startsWith("whsec_")
    ? cleanSecret.slice("whsec_".length)
    : cleanSecret;
  let keyBytes;
  try {
    keyBytes = Buffer.from(keyB64, "base64");
  } catch {
    return { ok: false, error: "Invalid webhook secret format." };
  }
  if (!keyBytes.length) {
    return { ok: false, error: "Invalid webhook secret format." };
  }

  const signedContent = `${id}.${timestamp}.${rawBody}`;
  const expected = crypto
    .createHmac("sha256", keyBytes)
    .update(signedContent, "utf8")
    .digest("base64");
  const expectedBuf = Buffer.from(expected, "utf8");

  const candidates = sigHeader
    .split(/\s+/)
    .map((part) => {
      const idx = part.indexOf(",");
      if (idx === -1) return null;
      const version = part.slice(0, idx);
      const value = part.slice(idx + 1);
      return version === "v1" && value ? value : null;
    })
    .filter(Boolean);

  for (const sig of candidates) {
    const sigBuf = Buffer.from(sig, "utf8");
    if (
      sigBuf.length === expectedBuf.length &&
      crypto.timingSafeEqual(sigBuf, expectedBuf)
    ) {
      return { ok: true, id };
    }
  }

  return { ok: false, error: "Invalid webhook signature." };
}

export async function fetchDodoPayment(cfg, paymentId, fetchImpl = globalThis.fetch) {
  const res = await fetchImpl(
    `${cfg.baseUrl}/payments/${encodeURIComponent(paymentId)}`,
    {
      headers: {
        Authorization: `Bearer ${cfg.apiKey}`,
        "Content-Type": "application/json",
      },
    },
  );
  if (!res.ok) {
    throw new Error(`Dodo payment lookup failed (${res.status})`);
  }
  return res.json();
}

export function resolvePlanFromDodoPayment(payment, cfg, planHint) {
  const metaPlan = String(payment?.metadata?.folio_plan || "").trim().toLowerCase();
  if (metaPlan === "1m" || metaPlan === "1y") return metaPlan;

  const cart = Array.isArray(payment?.product_cart) ? payment.product_cart : [];
  for (const item of cart) {
    const pid = String(item?.product_id || "").trim();
    if (pid && cfg?.productIds?.["1y"] && pid === cfg.productIds["1y"]) return "1y";
    if (pid && cfg?.productIds?.["1m"] && pid === cfg.productIds["1m"]) return "1m";
  }

  const hint = String(planHint || "").trim().toLowerCase();
  if (hint === "1m" || hint === "1y") return hint;
  return null;
}

/**
 * Grants a paid Dodo Payments order exactly once (idempotent).
 * Repeat webhook deliveries or return checks never double-extend the user's plan.
 */
export async function fulfilDodoPayment({ payment, paymentId, cfg, planHint }) {
  const status = String(payment?.status || "").trim().toLowerCase();
  if (status !== "succeeded" && status !== "paid") {
    return { paid: false, paymentId, status: status || "pending" };
  }

  const plan = resolvePlanFromDodoPayment(payment, cfg, planHint);
  if (!plan || !DODO_PLANS[plan]) {
    return { paid: false, paymentId, error: "Payment does not match a Folio plan." };
  }

  const rawEmail = String(
    payment?.customer?.email || payment?.metadata?.folio_email || "",
  )
    .trim()
    .toLowerCase();
  const email = rawEmail && rawEmail.includes("@") ? rawEmail : "";
  const claimKey = `dodo:${paymentId}`;
  const first = await claimOrder(claimKey);

  if (!first && !email) {
    return { paid: false, paymentId, error: "Payment already used. Please contact support." };
  }

  if (first && email) {
    try {
      await upsertUserRecord({
        email,
        name: payment?.customer?.name || "",
        plan,
        source: "dodo",
        amountPaidInr: DODO_PLANS[plan].amount,
        orderId: paymentId,
      });
    } catch (err) {
      await releaseOrder(claimKey);
      throw err;
    }
  }

  let licenseCode;
  try {
    const createdAt = Date.parse(payment?.created_at || "");
    licenseCode = await signLicenseCode({
      plan,
      email: email || undefined,
      redeemWindowDays: 30,
      now: Number.isFinite(createdAt) ? createdAt : Date.now(),
    });
  } catch {
    // Online plan activation still works via /api/entitlement even without signing JWK
  }

  return {
    paid: true,
    paymentId,
    plan,
    amount: DODO_PLANS[plan].amount,
    licenseCode,
  };
}
