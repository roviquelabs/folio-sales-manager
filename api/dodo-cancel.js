import { cancelDodoSubscription, getDodoConfig } from "./_dodo.js";
import {
  applyStrictCors,
  checkRateLimit,
  sendSafeError,
  verifyGoogleToken,
} from "./_security.js";
import {
  resolveEntitlement,
  StoreUnavailableError,
  upsertUserRecord,
} from "./_store.js";

export default async function handler(req, res) {
  if (applyStrictCors(req, res)) return;
  if (req.method !== "POST") {
    res.status(405).json({ error: "Method not allowed" });
    return;
  }

  const rl = await checkRateLimit(req, "dodo-cancel", { limit: 10, windowMs: 60_000 });
  if (!rl.ok) {
    res.setHeader?.("Retry-After", String(rl.retryAfterSec));
    res.status(429).json({ error: "Too many requests. Please wait a moment and try again." });
    return;
  }

  const auth = await verifyGoogleToken(req, req.body);
  if (!auth.ok) {
    res.status(auth.status).json({ error: auth.error });
    return;
  }

  try {
    const current = await resolveEntitlement({ email: auth.email });
    const subId = current?.user?.providerSubscriptionId;
    if (!subId) {
      res.status(400).json({ error: "No active recurring subscription found for this account." });
      return;
    }

    const cfg = getDodoConfig();
    if (!cfg.apiKey) {
      res.status(503).json({ error: "Dodo Payments is not configured on the server." });
      return;
    }

    let alreadyGone = false;
    if (String(subId).startsWith("sub_")) {
      try {
        await cancelDodoSubscription(cfg, subId);
      } catch (cancelErr) {
        if (cancelErr?.status === 404) {
          // Subscription no longer exists on Dodo (deleted or from test mode) — no future renewal can happen.
          alreadyGone = true;
        } else {
          throw cancelErr;
        }
      }
    } else {
      // Non-recurring payment ID stored — no auto-renewal exists to cancel on Dodo.
      alreadyGone = true;
    }

    const nowIso = new Date().toISOString();
    const updated = await upsertUserRecord({
      email: auth.email,
      source: "dodo",
      subscriptionStatus: "cancelled",
      cancelAtPeriodEnd: true,
      cancelledAt: nowIso,
    });

    res.status(200).json({
      cancelled: true,
      alreadyGone,
      status: "cancelled",
      activeUntil: updated.user.activeUntil,
      cancelledAt: updated.user.cancelledAt,
    });
  } catch (err) {
    if (err instanceof StoreUnavailableError) {
      sendSafeError(res, 503, "Service temporarily unavailable. Please try again.", err);
      return;
    }
    const detail = err?.detail ? `: ${String(err.detail).slice(0, 140)}` : "";
    const statusHint = err?.status ? ` (${err.status})` : "";
    sendSafeError(
      res,
      502,
      `Unable to cancel subscription${statusHint}${detail}. Please try again.`,
      err,
    );
  }
}
