import assert from "node:assert/strict";
import crypto from "node:crypto";
import { test } from "node:test";
import { SUBSCRIPTION_PLANS } from "../src/core/subscription.ts";

type ApiRes = {
  statusCode: number;
  headers: Record<string, string>;
  body: Record<string, unknown> | null;
  setHeader: (k: string, v: string) => void;
  status: (code: number) => ApiRes;
  json: (payload: Record<string, unknown>) => ApiRes;
  end: () => ApiRes;
};

function makeRes(): ApiRes {
  const res: ApiRes = {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(k, v) {
      this.headers[k.toLowerCase()] = v;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
    end() {
      return this;
    },
  };
  return res;
}

function signStandardWebhook(secret: string, id: string, timestamp: string, rawBody: string) {
  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  const sig = crypto
    .createHmac("sha256", key)
    .update(`${id}.${timestamp}.${rawBody}`, "utf8")
    .digest("base64");
  return `v1,${sig}`;
}

test("Dodo Payments: Monthly ₹249 and Yearly ₹1999 on client and server", async () => {
  assert.equal(SUBSCRIPTION_PLANS["1y"].priceInr, 1999);
  assert.equal(SUBSCRIPTION_PLANS["1m"].priceInr, 249);
  const dodo = (await import("../api/_dodo.js" as string)) as {
    DODO_PLANS: Record<string, { amount: number }>;
  };
  assert.equal(dodo.DODO_PLANS["1y"].amount, 1999);
  assert.equal(dodo.DODO_PLANS["1m"].amount, 249);
});

test("Dodo Payments: webhook HMAC-SHA256 verification accepts valid signature and rejects tampering", async () => {
  const dodo = (await import("../api/_dodo.js" as string)) as {
    verifyDodoWebhookSignature: (opts: {
      rawBody: string;
      headers: Record<string, string>;
      secret: string;
      nowMs?: number;
    }) => { ok: boolean; error?: string };
  };

  const secret = `whsec_${crypto.randomBytes(24).toString("base64")}`;
  const nowSec = Math.floor(Date.now() / 1000);
  const rawBody = JSON.stringify({ type: "payment.succeeded", data: { payment_id: "pay_12345" } });
  const id = "msg_test_1";
  const ts = String(nowSec);
  const sig = signStandardWebhook(secret, id, ts, rawBody);

  assert.equal(
    dodo.verifyDodoWebhookSignature({
      rawBody,
      headers: { "webhook-id": id, "webhook-timestamp": ts, "webhook-signature": sig },
      secret,
      nowMs: nowSec * 1000,
    }).ok,
    true,
  );

  // Tampered body must fail
  assert.equal(
    dodo.verifyDodoWebhookSignature({
      rawBody: rawBody.replace("pay_12345", "pay_99999"),
      headers: { "webhook-id": id, "webhook-timestamp": ts, "webhook-signature": sig },
      secret,
      nowMs: nowSec * 1000,
    }).ok,
    false,
  );

  // Stale timestamp must fail
  assert.equal(
    dodo.verifyDodoWebhookSignature({
      rawBody,
      headers: { "webhook-id": id, "webhook-timestamp": String(nowSec - 600), "webhook-signature": sig },
      secret,
      nowMs: nowSec * 1000,
    }).ok,
    false,
  );
});

test("Dodo Payments: fulfilDodoPayment is idempotent and grants 1y ₹1999 only once", async () => {
  const dodo = (await import("../api/_dodo.js" as string)) as {
    fulfilDodoPayment: (opts: {
      payment: Record<string, unknown>;
      paymentId: string;
      cfg: Record<string, unknown>;
    }) => Promise<{ paid: boolean; plan?: string; amount?: number }>;
  };
  const store = (await import("../api/_store.js" as string)) as {
    getAllUsers: () => Promise<{ users: Array<{ email: string; plan: string; amountPaidInr?: number }> }>;
  };

  const payment = {
    payment_id: "pay_dodo_idem_1",
    status: "succeeded",
    customer: { email: "dodo-buyer@example.com", name: "Demo Buyer" },
    product_cart: [{ product_id: "pdt_yearly_test", quantity: 1 }],
    metadata: { folio_plan: "1y" },
  };
  const cfg = { productIds: { "1m": "pdt_monthly_test", "1y": "pdt_yearly_test" } };

  const first = await dodo.fulfilDodoPayment({ payment, paymentId: "pay_dodo_idem_1", cfg });
  const second = await dodo.fulfilDodoPayment({ payment, paymentId: "pay_dodo_idem_1", cfg });
  assert.equal(first.paid, true);
  assert.equal(first.plan, "1y");
  assert.equal(first.amount, 1999);
  assert.equal(second.paid, true);

  const { users } = await store.getAllUsers();
  const buyer = users.find((u) => u.email === "dodo-buyer@example.com");
  assert.ok(buyer);
  assert.equal(buyer.plan, "1y");
  assert.equal(buyer.amountPaidInr, 1999);
});

test("Dodo Payments: unsigned webhook returns 401 and signed webhook returns 200", async () => {
  const secret = `whsec_${crypto.randomBytes(24).toString("base64")}`;
  const prevSecret = process.env.DODO_PAYMENTS_WEBHOOK_KEY;
  process.env.DODO_PAYMENTS_WEBHOOK_KEY = secret;
  try {
    const webhookMod = (await import("../api/dodo-webhook.js" as string)) as {
      default: (req: Record<string, unknown>, res: ApiRes) => Promise<void>;
    };

    const rawBody = JSON.stringify({
      type: "payment.succeeded",
      data: {
        payment_id: "pay_dodo_wh_1",
        status: "succeeded",
        customer: { email: "wh-buyer@example.com" },
        metadata: { folio_plan: "1m" },
      },
    });

    const rUnsigned = makeRes();
    await webhookMod.default({ method: "POST", headers: {}, rawBody }, rUnsigned);
    assert.equal(rUnsigned.statusCode, 401);

    const ts = String(Math.floor(Date.now() / 1000));
    const sig = signStandardWebhook(secret, "msg_wh_1", ts, rawBody);
    const rSigned = makeRes();
    await webhookMod.default(
      {
        method: "POST",
        headers: { "webhook-id": "msg_wh_1", "webhook-timestamp": ts, "webhook-signature": sig },
        rawBody,
      },
      rSigned,
    );
    assert.equal(rSigned.statusCode, 200);
    assert.equal(rSigned.body?.paid, true);
  } finally {
    if (prevSecret === undefined) delete process.env.DODO_PAYMENTS_WEBHOOK_KEY;
    else process.env.DODO_PAYMENTS_WEBHOOK_KEY = prevSecret;
  }
});

test("Subscription lifecycle: past_due grace, cancelled keeps period access, expired locks, server clock prevents tamper", async () => {
  const { evaluateSubscription, formatTrialCountdown } = await import("../src/core/subscription.ts");
  const dodo = (await import("../api/_dodo.js" as string)) as {
    applyDodoLifecycleEvent: (opts: {
      type: string;
      data: Record<string, unknown>;
      webhookId: string;
      cfg: Record<string, unknown>;
      now?: number;
    }) => Promise<{ handled: boolean; status?: string; duplicate?: boolean; user?: { subscriptionStatus?: string; gracePeriodEndsAt?: string } }>;
  };

  assert.equal(formatTrialCountdown(7), "7 days remaining");
  assert.equal(formatTrialCountdown(1), "1 day remaining");
  assert.equal(formatTrialCountdown(0), "Trial expires today");

  const t0 = Date.parse("2026-12-01T00:00:00.000Z");
  const cfg = { productIds: { "1m": "pdt_m", "1y": "pdt_y" } };

  // Active renewal
  const rActive = await dodo.applyDodoLifecycleEvent({
    type: "subscription.renewed",
    webhookId: "evt_life_1",
    data: {
      subscription_id: "sub_life_1",
      customer: { email: "life@example.com" },
      metadata: { folio_plan: "1m" },
    },
    cfg,
    now: t0,
  });
  assert.equal(rActive.status, "active");

  // Duplicate webhook id is ignored
  const rDup = await dodo.applyDodoLifecycleEvent({
    type: "subscription.renewed",
    webhookId: "evt_life_1",
    data: { subscription_id: "sub_life_1", customer: { email: "life@example.com" } },
    cfg,
    now: t0,
  });
  assert.equal(rDup.duplicate, true);

  // Payment failed -> past_due with 3-day grace period
  const rFail = await dodo.applyDodoLifecycleEvent({
    type: "payment.failed",
    webhookId: "evt_life_2",
    data: { subscription_id: "sub_life_1", customer: { email: "life@example.com" } },
    cfg,
    now: t0,
  });
  assert.equal(rFail.status, "past_due");
  assert.ok(rFail.user?.gracePeriodEndsAt);

  // Cancelled
  const rCancel = await dodo.applyDodoLifecycleEvent({
    type: "subscription.cancelled",
    webhookId: "evt_life_3",
    data: { subscription_id: "sub_life_1", customer: { email: "life@example.com" } },
    cfg,
    now: t0,
  });
  assert.equal(rCancel.status, "cancelled");

  // Expired
  const rExp = await dodo.applyDodoLifecycleEvent({
    type: "subscription.expired",
    webhookId: "evt_life_4",
    data: { subscription_id: "sub_life_1", customer: { email: "life@example.com" } },
    cfg,
    now: t0,
  });
  assert.equal(rExp.status, "expired");

  // Server clock offset defeats device clock rolled back by 10 days
  const trialRec = {
    scope: "tamper@example.com",
    plan: "trial" as const,
    trialStartedAt: "2026-12-01T00:00:00.000Z",
    trialEndsAt: "2026-12-08T00:00:00.000Z",
    serverClockOffsetMs: 10 * 24 * 60 * 60 * 1000, // server is 10 days ahead of tampered device clock
    updatedAt: "2026-12-01T00:00:00.000Z",
  };
  const status = evaluateSubscription(trialRec);
  assert.equal(status.state, "expired");
});
