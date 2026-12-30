import { cancelDodoSubscription, getDodoConfig } from "./_dodo.js";
import {
  clearSessionCookieHeader,
  deleteRefreshToken,
  loadRefreshToken,
  revokeGoogleToken,
} from "./_googleAuth.js";
import {
  applyStrictCors,
  checkRateLimit,
  extractGoogleToken,
  sendSafeError,
  verifyGoogleToken,
} from "./_security.js";
import {
  deleteUserRecord,
  getOwnerEmails,
  resolveEntitlement,
  StoreUnavailableError,
} from "./_store.js";

export default async function handler(req, res) {
  if (applyStrictCors(req, res)) return;
  if (req.method !== "POST") {
    res.status(405).json({ error: "Method not allowed" });
    return;
  }

  const rl = await checkRateLimit(req, "account-delete", { limit: 5, windowMs: 60_000 });
  if (!rl.ok) {
    res.setHeader?.("Retry-After", String(rl.retryAfterSec));
    res.status(429).json({ error: "Too many requests. Please wait a moment and try again." });
    return;
  }

  const body =
    typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};

  if (String(body.confirmation || "").trim() !== "DELETE ACCOUNT") {
    res.status(400).json({ error: 'Please type "DELETE ACCOUNT" to confirm.' });
    return;
  }

  const auth = await verifyGoogleToken(req, body);
  if (!auth.ok) {
    res.status(auth.status).json({ error: auth.error });
    return;
  }

  if (getOwnerEmails().includes(auth.email)) {
    res.status(403).json({ error: "Owner accounts cannot be deleted." });
    return;
  }

  try {
    // 1. Cancel any active recurring Dodo subscription BEFORE deleting the account.
    //    If cancellation fails, abort deletion so the user is never billed after deleting.
    let cancelledSubscription = false;
    const current = await resolveEntitlement({ email: auth.email });
    const subId = current?.user?.providerSubscriptionId;
    const subStatus = String(current?.user?.subscriptionStatus || "").toLowerCase();
    const needsCancel =
      Boolean(subId) &&
      subStatus !== "cancelled" &&
      subStatus !== "expired" &&
      !current?.user?.cancelAtPeriodEnd;

    if (needsCancel) {
      const cfg = getDodoConfig();
      if (!cfg.apiKey) {
        res.status(503).json({
          error:
            "Could not cancel your active subscription right now because billing is unavailable. Your account was not deleted.",
        });
        return;
      }
      try {
        await cancelDodoSubscription(cfg, subId);
        cancelledSubscription = true;
      } catch (cancelErr) {
        sendSafeError(
          res,
          502,
          "Could not cancel your active Pro subscription. Your account was not deleted so you are not charged again. Please try again shortly.",
          cancelErr,
        );
        return;
      }
    }

    // 2. Delete server-side Folio account & entitlement records (Drive backup is NEVER touched)
    await deleteUserRecord(auth.email);

    // 3. Remove stored encrypted refresh token & revoke Google OAuth token (never deletes Drive files)
    try {
      const rt = await loadRefreshToken(auth.email);
      if (rt) await revokeGoogleToken(rt);
      const tokens = extractGoogleToken(req, body);
      if (tokens?.accessToken) await revokeGoogleToken(tokens.accessToken);
      await deleteRefreshToken(auth.email);
    } catch {
      // Best-effort revocation; account deletion already completed
    }

    res.setHeader?.("Set-Cookie", clearSessionCookieHeader());
    res.status(200).json({
      deleted: true,
      cancelledSubscription,
      driveBackupPreserved: true,
    });
  } catch (err) {
    if (err instanceof StoreUnavailableError) {
      sendSafeError(res, 503, "Service temporarily unavailable. Please try again.", err);
      return;
    }
    sendSafeError(res, 500, "Could not delete account right now. Please try again.", err);
  }
}
