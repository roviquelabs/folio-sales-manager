import { DODO_PLANS, getDodoConfig } from "./_dodo.js";
import { applyStrictCors, checkRateLimit, sendSafeError } from "./_security.js";

function resolveSafeReturnOrigin(req, requestedOrigin) {
  const candidate = String(requestedOrigin || req?.headers?.origin || "").trim();
  if (/^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(candidate) && !/^https:\/\/localhost(:\d+)?$/i.test(candidate)) {
    return candidate.replace(/\/+$/, "");
  }
  const host = String(req?.headers?.host || "").trim();
  if (host) {
    const proto = /^localhost|^127\.0\.0\.1/.test(host) ? "http" : "https";
    return `${proto}://${host}`;
  }
  return "https://folio-sales-manager.vercel.app";
}

export default async function handler(req, res) {
  if (applyStrictCors(req, res)) return;
  if (req.method !== "POST") {
    res.status(405).json({ error: "Method not allowed" });
    return;
  }

  const rl = await checkRateLimit(req, "dodo-create-checkout", { limit: 20, windowMs: 60_000 });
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
  body = body || {};

  const plan = String(body.plan || "").trim().toLowerCase();
  if (!Object.hasOwn(DODO_PLANS, plan)) {
    res.status(400).json({ error: "Invalid plan selection." });
    return;
  }

  const cfg = getDodoConfig();
  const productId = cfg.productIds[plan];
  if (!cfg.apiKey || !productId) {
    res.status(503).json({
      error: "Dodo Payments is not configured yet on the server.",
    });
    return;
  }

  const cleanEmail = String(body.email || "").trim().toLowerCase();
  const cleanName = String(body.name || "").trim().slice(0, 80);
  const returnOrigin = resolveSafeReturnOrigin(req, body.returnOrigin);
  const returnUrl = `${returnOrigin}/?dodo_plan=${encodeURIComponent(plan)}${
    cleanEmail ? `&dodo_email=${encodeURIComponent(cleanEmail)}` : ""
  }`;

  const payload = {
    product_cart: [{ product_id: productId, quantity: 1 }],
    return_url: returnUrl,
    metadata: {
      folio_plan: plan,
      ...(cleanEmail ? { folio_email: cleanEmail } : {}),
    },
    ...(cleanEmail || cleanName
      ? {
          customer: {
            ...(cleanEmail ? { email: cleanEmail } : {}),
            ...(cleanName ? { name: cleanName } : {}),
          },
        }
      : {}),
  };

  try {
    const dodoRes = await fetch(`${cfg.baseUrl}/checkouts`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${cfg.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });
    const data = await dodoRes.json().catch(() => ({}));
    if (!dodoRes.ok || !data?.checkout_url) {
      const dodoErr =
        dodoRes.status >= 400 && dodoRes.status < 500
          ? String(data?.message || data?.error || "").trim()
          : "";
      sendSafeError(
        res,
        502,
        dodoErr
          ? `Checkout error: ${dodoErr.slice(0, 140)}`
          : "Unable to start checkout right now. Please try again.",
        data,
      );
      return;
    }

    res.status(200).json({
      checkoutUrl: data.checkout_url,
      sessionId: data.session_id || "",
      mode: cfg.mode,
      plan,
      amount: DODO_PLANS[plan].amount,
      currency: DODO_PLANS[plan].currency,
    });
  } catch (err) {
    sendSafeError(res, 502, "Unable to reach Dodo Payments. Please try again.", err);
  }
}
