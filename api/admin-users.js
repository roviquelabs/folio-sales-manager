import { signLicenseCode } from "./_cashfree.js";
import { applyStrictCors, checkRateLimit, sendSafeError } from "./_security.js";
import {
  deleteUserRecord,
  getAllUsers,
  getOwnerEmails,
  getWhitelistLifetimeEmails,
  StoreUnavailableError,
  upsertUserRecord,
  verifyAdminPasskey,
} from "./_store.js";

export default async function handler(req, res) {
  if (applyStrictCors(req, res)) return;

  const rl = await checkRateLimit(req, "admin-users", { limit: 30, windowMs: 60_000 });
  if (!rl.ok) {
    res.setHeader?.("Retry-After", String(rl.retryAfterSec));
    res.status(429).json({ error: "Too many requests. Please wait a moment and try again." });
    return;
  }

  const auth = verifyAdminPasskey(req);
  if (!auth.ok) {
    res.status(auth.status).json({ error: auth.error });
    return;
  }

  if (req.method === "GET") {
    try {
      const { users, persistence } = await getAllUsers();
      const now = Date.now();
      const stats = {
        total: users.length,
        lifetime: users.filter((u) => u.plan === "lifetime" && !u.revoked).length,
        paid: users.filter(
          (u) =>
            (u.plan === "1m" || u.plan === "1y") &&
            !u.revoked &&
            u.activeUntil &&
            Date.parse(u.activeUntil) > now,
        ).length,
        trial: users.filter(
          (u) =>
            u.plan === "trial" &&
            !u.revoked &&
            u.trialEndsAt &&
            Date.parse(u.trialEndsAt) > now,
        ).length,
        revenueInr: users.reduce((sum, u) => sum + (Number(u.amountPaidInr) || 0), 0),
      };
      res.status(200).json({
        users,
        stats,
        persistence,
        ownerEmails: getOwnerEmails(),
        whitelistEmails: getWhitelistLifetimeEmails(),
      });
    } catch (err) {
      if (err instanceof StoreUnavailableError) {
        sendSafeError(res, 503, "Service temporarily unavailable. Please try again.", err);
        return;
      }
      sendSafeError(res, 500, "Unable to load users. Please try again.", err);
    }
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
  body = body || {};

  if (req.method === "POST") {
    try {
      if (body.action === "issue_code") {
        const plan =
          body.plan === "lifetime" || body.plan === "lt"
            ? "lt"
            : body.plan === "1y"
              ? "1y"
              : "1m";
        const licenseCode = await signLicenseCode({
          plan,
          email: body.email ? String(body.email).trim().toLowerCase() : undefined,
          redeemWindowDays: plan === "lt" ? 3650 : 30,
        });
        res.status(200).json({ licenseCode, plan });
        return;
      }

      const plan = body.plan;
      if (!["lifetime", "1y", "1m", "trial", "revoked"].includes(plan)) {
        res.status(400).json({ error: "Invalid plan selection." });
        return;
      }

      const out = await upsertUserRecord({
        email: body.email,
        name: body.name,
        businessName: body.businessName,
        plan,
        notes: body.notes,
        source: plan === "lifetime" ? "admin-vip" : "admin",
      });
      res.status(200).json(out);
    } catch (err) {
      if (err instanceof StoreUnavailableError) {
        sendSafeError(res, 503, "Service temporarily unavailable. Please try again.", err);
        return;
      }
      sendSafeError(res, 400, "Unable to update user. Please check the details and try again.", err);
    }
    return;
  }

  if (req.method === "DELETE") {
    try {
      const email = body.email || req.query?.email;
      const out = await deleteUserRecord(email);
      res.status(200).json(out);
    } catch (err) {
      if (err instanceof StoreUnavailableError) {
        sendSafeError(res, 503, "Service temporarily unavailable. Please try again.", err);
        return;
      }
      sendSafeError(res, 400, "Unable to remove user. Please try again.", err);
    }
    return;
  }

  res.status(405).json({ error: "Method not allowed" });
}
