import crypto from "node:crypto";
import { getCashfreeConfig } from "./_cashfree.js";

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.status(405).json({ error: "Method not allowed" });
    return;
  }

  const cf = getCashfreeConfig();
  const signature = req.headers["x-webhook-signature"];
  const timestamp = req.headers["x-webhook-timestamp"];
  const rawBody =
    typeof req.body === "string" ? req.body : JSON.stringify(req.body || {});

  if (cf.secretKey && signature && timestamp) {
    const computed = crypto
      .createHmac("sha256", cf.secretKey)
      .update(`${timestamp}${rawBody}`)
      .digest("base64");
    if (computed !== signature) {
      res.status(401).json({ error: "Invalid Cashfree webhook signature" });
      return;
    }
  }

  res.status(200).json({ ok: true });
}
