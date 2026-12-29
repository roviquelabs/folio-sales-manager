import crypto from "node:crypto";
import { getCashfreeConfig } from "./_cashfree.js";
import { fetchOrder, fulfilOrder } from "./_fulfil.js";
import { sendSafeError } from "./_security.js";

async function readRawBody(req) {
  if (typeof req[Symbol.asyncIterator] === "function") {
    const chunks = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    if (chunks.length) return Buffer.concat(chunks).toString("utf8");
  }
  return typeof req.body === "string" ? req.body : JSON.stringify(req.body || {});
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.status(405).json({ error: "Method not allowed" });
    return;
  }
  const cf = getCashfreeConfig();
  if (!cf.configured) {
    res.status(503).json({ error: "Payments are not configured." });
    return;
  }
  const signature = String(req.headers["x-webhook-signature"] || "");
  const timestamp = String(req.headers["x-webhook-timestamp"] || "");
  const raw = await readRawBody(req);
  const expected = crypto
    .createHmac("sha256", cf.secretKey)
    .update(`${timestamp}${raw}`)
    .digest("base64");
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (!timestamp || a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    res.status(401).json({ error: "Invalid Cashfree webhook signature" });
    return;
  }
  try {
    const orderId = String(JSON.parse(raw)?.data?.order?.order_id || "");
    if (/^folio_[a-zA-Z0-9_]{4,58}$/.test(orderId)) {
      await fulfilOrder(await fetchOrder(cf, orderId), orderId);
    }
    res.status(200).json({ ok: true });
  } catch (err) {
    // A non-200 reply makes Cashfree retry.
    sendSafeError(res, 500, "Webhook processing failed.", err);
  }
}
