import { fetchDodoPayment, fulfilDodoPayment, getDodoConfig } from "./_dodo.js";
import { applyStrictCors, checkRateLimit, sendSafeError } from "./_security.js";

export default async function handler(req, res) {
  if (applyStrictCors(req, res)) return;
  if (req.method !== "GET" && req.method !== "POST") {
    res.status(405).json({ error: "Method not allowed" });
    return;
  }

  const rl = await checkRateLimit(req, "dodo-verify", { limit: 30, windowMs: 60_000 });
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
  const paymentId = String(src.payment_id || src.paymentId || "").trim();
  const planHint = String(src.plan || src.dodo_plan || "").trim().toLowerCase();

  if (!paymentId || !/^[a-zA-Z0-9_-]{6,128}$/.test(paymentId)) {
    res.status(400).json({ error: "Valid payment_id is required." });
    return;
  }

  const cfg = getDodoConfig();
  if (!cfg.apiKey) {
    res.status(503).json({ error: "Dodo Payments is not configured yet on the server." });
    return;
  }

  try {
    const payment = await fetchDodoPayment(cfg, paymentId);
    const out = await fulfilDodoPayment({ payment, paymentId, cfg, planHint });
    res.status(200).json(out);
  } catch (err) {
    sendSafeError(res, 502, "Unable to verify payment right now. Please try again.", err);
  }
}
