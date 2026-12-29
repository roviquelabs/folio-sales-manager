import {
  applyStrictCors,
  checkRateLimit,
  sendSafeError,
  verifyGoogleToken,
} from "./_security.js";
import { getAdminEmails, resolveEntitlement, StoreUnavailableError } from "./_store.js";

export default async function handler(req, res) {
  if (applyStrictCors(req, res)) return;
  if (req.method !== "GET" && req.method !== "POST") {
    res.status(405).json({ error: "Method not allowed" });
    return;
  }

  const rl = await checkRateLimit(req, "entitlement", { limit: 60, windowMs: 60_000 });
  if (!rl.ok) {
    res.setHeader?.("Retry-After", String(rl.retryAfterSec));
    res.status(429).json({ error: "Too many requests. Please wait a moment and try again." });
    return;
  }

  let body = req.body;
  if (typeof body === "string") {
    try {
      body = JSON.parse(body);
    } catch {
      body = {};
    }
  }
  const src = req.method === "GET" ? req.query || {} : body || {};

  // Always verify Google token on the server and take the email strictly from it
  const auth = await verifyGoogleToken(req, body);
  if (!auth.ok) {
    res.status(auth.status).json({ error: auth.error });
    return;
  }

  try {
    const nowMs = Date.now();
    const out = await resolveEntitlement({
      email: auth.email,
      name: auth.name || src.name,
      businessName: src.businessName,
    });
    res.status(200).json({
      serverNow: new Date(nowMs).toISOString(),
      email: out.user.email,
      plan: out.user.plan,
      status: out.user.subscriptionStatus,
      billingInterval: out.user.billingInterval,
      revoked: Boolean(out.user.revoked || out.user.plan === "revoked"),
      isAdmin: getAdminEmails().includes(auth.email),
      trialStartedAt: out.user.trialStartedAt,
      trialEndsAt: out.user.trialEndsAt,
      activeUntil: out.user.activeUntil,
      currentPeriodStart: out.user.currentPeriodStart,
      currentPeriodEnd: out.user.currentPeriodEnd,
      nextBillingDate: out.user.nextBillingDate,
      cancelAtPeriodEnd: Boolean(out.user.cancelAtPeriodEnd),
      cancelledAt: out.user.cancelledAt,
      gracePeriodEndsAt: out.user.gracePeriodEndsAt,
      providerSubscriptionId: out.user.providerSubscriptionId,
      payments: Array.isArray(out.user.payments) ? out.user.payments : [],
      licenseCode: out.licenseCode,
    });
  } catch (err) {
    if (err instanceof StoreUnavailableError) {
      sendSafeError(res, 503, "Service temporarily unavailable. Please try again.", err);
      return;
    }
    sendSafeError(res, 500, "Unable to check account status. Please try again.", err);
  }
}
