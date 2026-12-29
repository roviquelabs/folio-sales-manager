import {
  applyDodoLifecycleEvent,
  fulfilDodoPayment,
  getDodoConfig,
  verifyDodoWebhookSignature,
} from "./_dodo.js";
import { sendSafeError } from "./_security.js";

export const config = {
  api: {
    bodyParser: false,
  },
};

async function readRawBody(req) {
  if (typeof req.rawBody === "string") return req.rawBody;
  if (Buffer.isBuffer(req.body)) return req.body.toString("utf8");
  if (typeof req.body === "string") return req.body;
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.status(405).json({ error: "Method not allowed" });
    return;
  }

  const cfg = getDodoConfig();
  if (!cfg.webhookKey) {
    res.status(503).json({ error: "Webhook signing key is not configured." });
    return;
  }

  let rawBody = "";
  try {
    rawBody = await readRawBody(req);
  } catch (err) {
    sendSafeError(res, 400, "Could not read webhook body.", err);
    return;
  }

  const check = verifyDodoWebhookSignature({
    rawBody,
    headers: req.headers,
    secret: cfg.webhookKey,
  });
  if (!check.ok) {
    res.status(401).json({ error: check.error || "Invalid webhook signature." });
    return;
  }

  let event;
  try {
    event = JSON.parse(rawBody);
  } catch {
    res.status(400).json({ error: "Invalid JSON payload." });
    return;
  }

  const type = String(event?.type || "").trim().toLowerCase();
  const data = event?.data || {};
  const webhookId = check.id;

  try {
    if (type === "payment.succeeded") {
      const paymentId = String(data.payment_id || data.id || "").trim();
      if (!paymentId) {
        res.status(200).json({ received: true, ignored: "missing payment_id" });
        return;
      }
      const out = await fulfilDodoPayment({ payment: data, paymentId, cfg });
      res.status(200).json({ received: true, ...out });
      return;
    }

    const lifecycle = await applyDodoLifecycleEvent({
      type,
      data,
      webhookId,
      cfg,
    });
    res.status(200).json({ received: true, ...lifecycle });
  } catch (err) {
    sendSafeError(res, 500, "Webhook processing failed.", err);
  }
}
