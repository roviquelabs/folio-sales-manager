import { PLANS, signLicenseCode } from "./_cashfree.js";
import { claimOrder, releaseOrder, upsertUserRecord } from "./_store.js";

const PLACEHOLDER_EMAIL = "billing@roviquelabs.com";

/** Reads the order from Cashfree, the only trusted source for status, amount and buyer. */
export async function fetchOrder(cf, orderId) {
  const res = await fetch(`${cf.baseUrl}/orders/${encodeURIComponent(orderId)}`, {
    headers: {
      "x-api-version": "2023-08-01",
      "x-client-id": cf.appId,
      "x-client-secret": cf.secretKey,
    },
  });
  if (!res.ok) throw new Error(`Cashfree order lookup failed (${res.status})`);
  return res.json();
}

/** Grants a paid order exactly once. Repeat calls never extend the plan again. */
export async function fulfilOrder(order, orderId) {
  if (order?.order_status !== "PAID") {
    return { paid: false, orderId, status: order?.order_status || "PENDING" };
  }
  const plan = /^folio_(1m|1y)_/.exec(orderId)?.[1];
  if (!plan || Number(order.order_amount) < PLANS[plan].amount) {
    return { paid: false, orderId, error: "Order does not match a Folio plan." };
  }
  const raw = String(order.customer_details?.customer_email || "").trim().toLowerCase();
  const email = raw && raw !== PLACEHOLDER_EMAIL ? raw : "";
  const first = await claimOrder(orderId);
  // A licence with no email works for anyone, so it is issued only once.
  if (!first && !email) {
    return { paid: false, orderId, error: "Order already used. Please contact support." };
  }
  if (first && email) {
    try {
      await upsertUserRecord({
        email,
        name: order.customer_details?.customer_name,
        plan,
        source: "cashfree",
        amountPaidInr: order.order_amount,
        orderId,
      });
    } catch (err) {
      await releaseOrder(orderId);
      throw err;
    }
  }
  const createdAt = Date.parse(order.created_at || "");
  const licenseCode = await signLicenseCode({
    plan,
    email: email || undefined,
    redeemWindowDays: 30,
    now: Number.isFinite(createdAt) ? createdAt : Date.now(),
  });
  return { paid: true, orderId, plan, amount: order.order_amount, licenseCode };
}
