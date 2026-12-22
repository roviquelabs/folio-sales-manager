import { applyCors, signLicenseCode } from "./_cashfree.js";
import {
  BUILTIN_OWNER_EMAILS,
  deleteUserRecord,
  getAllUsers,
  getWhitelistLifetimeEmails,
  upsertUserRecord,
  verifyAdminPasskey,
} from "./_store.js";

export default async function handler(req, res) {
  if (applyCors(req, res)) return;
  const auth = verifyAdminPasskey(req);
  if (!auth.ok) {
    res.status(auth.status).json({ error: auth.error });
    return;
  }

  if (req.method === "GET") {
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
      ownerEmails: BUILTIN_OWNER_EMAILS,
      whitelistEmails: getWhitelistLifetimeEmails(),
    });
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
      res.status(400).json({ error: err?.message || "Failed to update user." });
    }
    return;
  }

  if (req.method === "DELETE") {
    try {
      const email = body.email || req.query?.email;
      const out = await deleteUserRecord(email);
      res.status(200).json(out);
    } catch (err) {
      res.status(400).json({ error: err?.message || "Failed to delete user." });
    }
    return;
  }

  res.status(405).json({ error: "Method not allowed" });
}
