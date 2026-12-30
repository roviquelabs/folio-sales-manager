import crypto from "node:crypto";
import { signLicenseCode } from "./_cashfree.js";
import { claimOrder, releaseOrder, upsertUserRecord } from "./_store.js";

export const GRACE_PERIOD_DAYS = 3;
const DAY_MS = 24 * 60 * 60 * 1000;

export const DODO_PLANS = {
  "1m": {
    amount: 249,
    currency: "INR",
    days: 30,
    interval: "monthly",
    label: "Folio · Monthly",
    envKey: "DODO_PRODUCT_ID_1M",
  },
  "1y": {
    amount: 1999,
    currency: "INR",
    days: 365,
    interval: "yearly",
    label: "Folio · Yearly",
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

export async function cancelDodoSubscription(
  cfg,
  subscriptionId,
  fetchImpl = globalThis.fetch,
) {
  const res = await fetchImpl(
    `${cfg.baseUrl}/subscriptions/${encodeURIComponent(subscriptionId)}`,
    {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${cfg.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ cancel_at_next_billing_date: true }),
    },
  );
  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    const detail = String(errBody?.message || errBody?.error || "").trim();
    const err = new Error(
      detail
        ? `Dodo cancellation failed (${res.status}): ${detail.slice(0, 140)}`
        : `Dodo cancellation failed (${res.status})`,
    );
    err.status = res.status;
    err.detail = detail;
    throw err;
  }
  return res.json();
}

export function resolvePlanFromDodoPayment(data, cfg, planHint) {
  const metaPlan = String(data?.metadata?.folio_plan || "").trim().toLowerCase();
  if (metaPlan === "1m" || metaPlan === "1y") return metaPlan;

  const pidDirect = String(data?.product_id || "").trim();
  if (pidDirect) {
    if (cfg?.productIds?.["1y"] && pidDirect === cfg.productIds["1y"]) return "1y";
    if (cfg?.productIds?.["1m"] && pidDirect === cfg.productIds["1m"]) return "1m";
  }

  const cart = Array.isArray(data?.product_cart) ? data.product_cart : [];
  for (const item of cart) {
    const pid = String(item?.product_id || "").trim();
    if (pid && cfg?.productIds?.["1y"] && pid === cfg.productIds["1y"]) return "1y";
    if (pid && cfg?.productIds?.["1m"] && pid === cfg.productIds["1m"]) return "1m";
  }

  const interval = String(data?.payment_frequency_interval || "").trim().toLowerCase();
  if (interval === "year") return "1y";
  if (interval === "month") return "1m";

  const hint = String(planHint || "").trim().toLowerCase();
  if (hint === "1m" || hint === "1y") return hint;
  return null;
}

/**
 * Grants a paid Dodo Payments order exactly once (idempotent).
 * Repeat webhook deliveries or return checks never double-extend the user's plan.
 */
export async function fulfilDodoPayment({ payment, paymentId, cfg, planHint, now = Date.now() }) {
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
    const nowIso = new Date(now).toISOString();
    const periodEndIso =
      payment?.next_billing_date ||
      new Date(now + DODO_PLANS[plan].days * DAY_MS).toISOString();
    try {
      await upsertUserRecord({
        email,
        name: payment?.customer?.name || "",
        plan,
        source: "dodo",
        amountPaidInr: DODO_PLANS[plan].amount,
        orderId: paymentId,
        subscriptionStatus: "active",
        billingInterval: DODO_PLANS[plan].interval,
        providerCustomerId: payment?.customer?.customer_id || undefined,
        providerSubscriptionId: payment?.subscription_id || undefined,
        currentPeriodStart: nowIso,
        currentPeriodEnd: periodEndIso,
        nextBillingDate: periodEndIso,
        cancelAtPeriodEnd: false,
        cancelledAt: null,
        gracePeriodEndsAt: null,
        paymentEntry: {
          id: paymentId,
          amountInr: DODO_PLANS[plan].amount,
          currency: "INR",
          status: "succeeded",
          plan,
          date: nowIso,
        },
        now,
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
      now: Number.isFinite(createdAt) ? createdAt : now,
    });
  } catch {
    // Online plan activation works via /api/entitlement even without signing JWK
  }

  return {
    paid: true,
    paymentId,
    plan,
    amount: DODO_PLANS[plan].amount,
    licenseCode,
  };
}

/**
 * Handles Dodo Payments subscription lifecycle events idempotently:
 * subscription.active, subscription.renewed, subscription.on_hold,
 * payment.failed, subscription.cancelled, subscription.expired.
 */
export async function applyDodoLifecycleEvent({
  type,
  data,
  webhookId,
  cfg,
  now = Date.now(),
}) {
  const eventType = String(type || "").trim().toLowerCase();
  const rawEmail = String(
    data?.customer?.email || data?.metadata?.folio_email || "",
  )
    .trim()
    .toLowerCase();
  if (!rawEmail || !rawEmail.includes("@")) {
    return { handled: false, ignored: "missing customer email" };
  }

  if (webhookId) {
    const firstEvent = await claimOrder(`dodo:evt:${webhookId}`);
    if (!firstEvent) {
      return { handled: true, duplicate: true };
    }
  }

  const nowIso = new Date(now).toISOString();
  const plan = resolvePlanFromDodoPayment(data, cfg);
  const subId = data?.subscription_id || undefined;
  const custId = data?.customer?.customer_id || undefined;

  if (eventType === "subscription.active" || eventType === "subscription.renewed") {
    const effectivePlan = plan || "1m";
    const nextEnd =
      data?.next_billing_date ||
      new Date(now + DODO_PLANS[effectivePlan].days * DAY_MS).toISOString();
    const out = await upsertUserRecord({
      email: rawEmail,
      name: data?.customer?.name || "",
      plan: effectivePlan,
      source: "dodo",
      orderId: data?.payment_id || subId,
      subscriptionStatus: "active",
      billingInterval: DODO_PLANS[effectivePlan].interval,
      providerCustomerId: custId,
      providerSubscriptionId: subId,
      currentPeriodStart: data?.previous_billing_date || nowIso,
      currentPeriodEnd: nextEnd,
      nextBillingDate: nextEnd,
      activeUntilOverride: nextEnd,
      cancelAtPeriodEnd: false,
      cancelledAt: null,
      gracePeriodEndsAt: null,
      now,
    });
    return { handled: true, status: "active", user: out.user };
  }

  if (eventType === "payment.failed" || eventType === "subscription.on_hold") {
    const graceEnd = new Date(now + GRACE_PERIOD_DAYS * DAY_MS).toISOString();
    const paymentId = data?.payment_id || data?.id || webhookId || `fail_${now}`;
    const out = await upsertUserRecord({
      email: rawEmail,
      source: "dodo",
      subscriptionStatus: "past_due",
      providerCustomerId: custId,
      providerSubscriptionId: subId,
      gracePeriodEndsAt: graceEnd,
      paymentEntry: {
        id: paymentId,
        amountInr: plan ? DODO_PLANS[plan].amount : undefined,
        currency: "INR",
        status: "failed",
        plan: plan || undefined,
        date: nowIso,
      },
      now,
    });
    return { handled: true, status: "past_due", gracePeriodEndsAt: graceEnd, user: out.user };
  }

  if (eventType === "subscription.cancelled") {
    const out = await upsertUserRecord({
      email: rawEmail,
      source: "dodo",
      subscriptionStatus: "cancelled",
      providerCustomerId: custId,
      providerSubscriptionId: subId,
      cancelAtPeriodEnd: true,
      cancelledAt: data?.cancelled_at || nowIso,
      now,
    });
    return { handled: true, status: "cancelled", user: out.user };
  }

  if (eventType === "subscription.expired") {
    const out = await upsertUserRecord({
      email: rawEmail,
      source: "dodo",
      subscriptionStatus: "expired",
      providerCustomerId: custId,
      providerSubscriptionId: subId,
      activeUntilOverride: nowIso,
      nextBillingDate: null,
      gracePeriodEndsAt: null,
      now,
    });
    return { handled: true, status: "expired", user: out.user };
  }

  return { handled: false, ignored: eventType };
}
