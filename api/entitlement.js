import { applyCors } from "./_cashfree.js";
import { resolveEntitlement } from "./_store.js";

export default async function handler(req, res) {
  if (applyCors(req, res)) return;
  if (req.method !== "GET" && req.method !== "POST") {
    res.status(405).json({ error: "Method not allowed" });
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
  const email = String(src.email || "").trim().toLowerCase();
  if (!email || !email.includes("@")) {
    res.status(400).json({ error: "Valid email is required." });
    return;
  }

  try {
    const out = await resolveEntitlement({
      email,
      name: src.name,
      businessName: src.businessName,
    });
    res.status(200).json({
      email: out.user.email,
      plan: out.user.plan,
      revoked: Boolean(out.user.revoked || out.user.plan === "revoked"),
      trialStartedAt: out.user.trialStartedAt,
      trialEndsAt: out.user.trialEndsAt,
      activeUntil: out.user.activeUntil,
      licenseCode: out.licenseCode,
    });
  } catch (err) {
    res.status(500).json({ error: err?.message || "Entitlement lookup failed." });
  }
}
