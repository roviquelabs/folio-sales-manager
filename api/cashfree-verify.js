import {
  PLANS,
  applyCors,
  getCashfreeConfig,
  signLicenseCode,
} from "./_cashfree.js";
import { upsertUserRecord } from "./_store.js";

export default async function handler(req, res) {
  if (applyCors(req, res)) return;
  if (req.method !== "GET" && req.method !== "POST") {
    res.status(405).json({ error: "Method not allowed" });
    return;
  }

  const cf = getCashfreeConfig();
  if (!cf.configured) {
    res.status(503).json({
      paid: false,
      code: "CASHFREE_NOT_CONFIGURED",
      error: "Cashfree server keys are not configured.",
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
  const planParam = String(source.plan || "").trim();
  const email = String(source.email || "").trim().toLowerCase();

  if (!orderId || !/^[a-zA-Z0-9_-]{4,64}$/.test(orderId)) {
    res.status(400).json({ paid: false, error: "Invalid order_id." });
    return;
  }

  try {
    const cfRes = await fetch(
      `${cf.baseUrl}/orders/${encodeURIComponent(orderId)}`,
      {
        method: "GET",
        headers: {
          "x-api-version": "2023-08-01",
          "x-client-id": cf.appId,
          "x-client-secret": cf.secretKey,
        },
      },
    );

    const order = await cfRes.json();
    if (!cfRes.ok) {
      res.status(cfRes.status || 502).json({
        paid: false,
        error: order?.message || "Could not verify Cashfree order.",
      });
      return;
    }

    if (order.order_status !== "PAID") {
      res.status(200).json({
        paid: false,
        orderId,
        status: order.order_status || "PENDING",
      });
      return;
    }

    const inferredPlan =
      planParam === "1m" || planParam === "1y"
        ? planParam
        : Number(order.order_amount) >= PLANS["1y"].amount
          ? "1y"
          : "1m";
    const expectedAmount = PLANS[inferredPlan].amount;
    if (Number(order.order_amount) < expectedAmount) {
      res.status(400).json({
        paid: false,
        error: "Paid amount does not match selected plan.",
      });
      return;
    }

    const licenseEmail =
      email ||
      (order.customer_details?.customer_email &&
      order.customer_details.customer_email !== "billing@roviquelabs.com"
        ? order.customer_details.customer_email
        : "");

    const licenseCode = await signLicenseCode({
      plan: inferredPlan,
      email: licenseEmail || undefined,
      redeemWindowDays: 30,
    });

    if (licenseEmail) {
      try {
        await upsertUserRecord({
          email: licenseEmail,
          name: order.customer_details?.customer_name,
          plan: inferredPlan,
          source: "cashfree",
          amountPaidInr: order.order_amount,
          orderId,
        });
      } catch {
        // Do not fail payment unlock if store logging fails
      }
    }

    res.status(200).json({
      paid: true,
      orderId,
      plan: inferredPlan,
      amount: order.order_amount,
      licenseCode,
    });
  } catch (err) {
    res.status(502).json({
      paid: false,
      error: err?.message || "Cashfree verification failed.",
    });
  }
}
