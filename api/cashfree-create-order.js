import crypto from "node:crypto";
import {
  PLANS,
  getCashfreeConfig,
  sanitizePhone,
} from "./_cashfree.js";
import {
  applyStrictCors,
  checkRateLimit,
  isOriginAllowed,
  sendSafeError,
} from "./_security.js";

export default async function handler(req, res) {
  if (applyStrictCors(req, res)) return;
  if (req.method !== "POST") {
    res.status(405).json({ error: "Method not allowed" });
    return;
  }

  const rl = await checkRateLimit(req, "cashfree-order", { limit: 10 });
  if (!rl.ok) {
    res.status(429).json({ error: "Too many requests." });
    return;
  }

  const cf = getCashfreeConfig();
  if (!cf.configured) {
    res.status(503).json({
      code: "CASHFREE_NOT_CONFIGURED",
      error: "Add CASHFREE_APP_ID and CASHFREE_SECRET_KEY in Vercel Environment Variables.",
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

  const plan = body.plan === "1m" || body.plan === "1y" ? body.plan : null;
  if (!plan) {
    res.status(400).json({ error: "Invalid subscription plan. Choose 1m or 1y." });
    return;
  }

  const planInfo = PLANS[plan];
  const email = String(body.email || "").trim().toLowerCase();
  const phone = sanitizePhone(body.phone);
  const name = String(body.name || "Folio Customer").trim().slice(0, 60) || "Folio Customer";
  // Never send buyers back to a site we do not control.
  const wanted = String(body.returnOrigin || "").replace(/\/+$/, "");
  const origin =
    wanted.startsWith("https://") && wanted !== "https://localhost" && isOriginAllowed(wanted, req)
      ? wanted
      : String(process.env.VITE_WEB_APP_URL || "https://folio-sales-manager.vercel.app").replace(/\/+$/, "");

  const orderId = `folio_${plan}_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
  const customerId = email
    ? `cust_${crypto.createHash("sha256").update(email).digest("hex").slice(0, 14)}`
    : `cust_${crypto.randomBytes(6).toString("hex")}`;

  const returnParams = new URLSearchParams({
    cf_order_id: "{order_id}",
    plan,
  });
  if (email) returnParams.set("cf_email", email);

  try {
    const cfRes = await fetch(`${cf.baseUrl}/orders`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-version": "2023-08-01",
        "x-client-id": cf.appId,
        "x-client-secret": cf.secretKey,
      },
      body: JSON.stringify({
        order_id: orderId,
        order_amount: planInfo.amount,
        order_currency: planInfo.currency,
        customer_details: {
          customer_id: customerId,
          customer_name: name,
          customer_email: email || "billing@roviquelabs.com",
          customer_phone: phone,
        },
        order_meta: {
          return_url: `${origin}/?cf_order_id={order_id}&plan=${plan}${email ? `&cf_email=${encodeURIComponent(email)}` : ""}`,
          notify_url: `${origin}/api/cashfree-webhook`,
        },
        order_note: `${planInfo.label}${email ? ` · ${email}` : ""}`,
      }),
    });

    const data = await cfRes.json();
    if (!cfRes.ok || !data?.payment_session_id) {
      res.status(cfRes.status || 502).json({
        error: data?.message || "Cashfree failed to create checkout session.",
      });
      return;
    }

    res.status(200).json({
      orderId: data.order_id || orderId,
      paymentSessionId: data.payment_session_id,
      mode: cf.mode,
      amount: planInfo.amount,
      plan,
    });
  } catch (err) {
    sendSafeError(res, 502, "Could not reach the payment gateway.", err);
  }
}
