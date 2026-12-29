import { getCashfreeConfig } from "./_cashfree.js";
import { fetchOrder, fulfilOrder } from "./_fulfil.js";
import { applyStrictCors, checkRateLimit, sendSafeError } from "./_security.js";

export default async function handler(req, res) {
  if (applyStrictCors(req, res)) return;
  if (req.method !== "GET" && req.method !== "POST") {
    res.status(405).json({ error: "Method not allowed" });
    return;
  }
  const rl = await checkRateLimit(req, "cashfree-verify", { limit: 20 });
  if (!rl.ok) {
    res.status(429).json({ paid: false, error: "Too many requests." });
    return;
  }
  const cf = getCashfreeConfig();
  if (!cf.configured) {
    res.status(503).json({
      paid: false,
      code: "CASHFREE_NOT_CONFIGURED",
      error: "Payments are not configured.",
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
  const source = req.method === "GET" ? req.query || {} : body || {};
  const orderId = String(source.order_id || "").trim();
  if (!/^[a-zA-Z0-9_-]{4,64}$/.test(orderId)) {
    res.status(400).json({ paid: false, error: "Invalid order_id." });
    return;
  }
  try {
    res.status(200).json(await fulfilOrder(await fetchOrder(cf, orderId), orderId));
  } catch (err) {
    sendSafeError(res, 502, "Could not verify payment. Please try again.", err);
  }
}
