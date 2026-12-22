import crypto from "node:crypto";
import {
  PLANS,
  applyCors,
  getCashfreeConfig,
  resolveSafeOrigin,
  sanitizePhone,
} from "./_cashfree.js";

export default async function handler(req, res) {
  if (applyCors(req, res)) return;
  if (req.method !== "POST") {
    res.status(405).json({ error: "Method not allowed" });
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
  const origin = resolveSafeOrigin(req, body.returnOrigin);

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
    res.status(502).json({
      error: err?.message || "Could not reach Cashfree Payment Gateway.",
    });
  }
}
