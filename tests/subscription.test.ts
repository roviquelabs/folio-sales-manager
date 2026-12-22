import assert from "node:assert/strict";
import test from "node:test";
import { isLifetimeFreeEmail } from "../src/core/appMeta.ts";
import {
  DAY_MS,
  TRIAL_DAYS,
  evaluateSubscription,
  getCashfreeCheckoutInfo,
  issueActivationCode,
  loadOrStartSubscription,
  syncAccountEntitlement,
  verifyAndActivateCode,
  verifyCashfreeOrderReturn,
} from "../src/core/subscription.ts";

function installMockStorage() {
  const map = new Map<string, string>();
  (globalThis as Record<string, unknown>).localStorage = {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => map.set(k, v),
    removeItem: (k: string) => map.delete(k),
    clear: () => map.clear(),
  };
}

test("7-day free trial starts once, anchors locally, and expires after 7 days", () => {
  installMockStorage();
  const t0 = Date.UTC(2026, 11, 22, 10, 0, 0);
  const sub = loadOrStartSubscription(undefined, t0);
  assert.equal(sub.plan, "trial");

  const day1 = evaluateSubscription(sub, t0 + 1 * DAY_MS);
  assert.equal(day1.state, "active-trial");
  assert.equal(day1.daysLeft, TRIAL_DAYS - 1);

  const day7End = evaluateSubscription(sub, t0 + TRIAL_DAYS * DAY_MS);
  assert.equal(day7End.state, "expired");
  assert.equal(day7End.daysLeft, 0);

  // Removing per-scope key cannot reset device anchor trial start
  localStorage.removeItem("folioSub:local");
  const restarted = loadOrStartSubscription(undefined, t0 + 10 * DAY_MS);
  assert.equal(evaluateSubscription(restarted, t0 + 10 * DAY_MS).state, "expired");
});

test("ECDSA P-256 activation codes unlock 1-Month and 1-Year plans and reject tampered/wrong-email codes", async () => {
  installMockStorage();
  const kp = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"],
  );
  const privJwk = await crypto.subtle.exportKey("jwk", kp.privateKey);
  const pubJwk = await crypto.subtle.exportKey("jwk", kp.publicKey);

  const t0 = Date.UTC(2026, 11, 22, 10, 0, 0);
  const expiredSub = loadOrStartSubscription("owner@roviquelabs.com", t0);
  const expiredNow = t0 + 8 * DAY_MS;
  assert.equal(evaluateSubscription(expiredSub, expiredNow).state, "expired");

  // Issue 1-Month code bound to owner@roviquelabs.com
  const code1m = await issueActivationCode({
    plan: "1m",
    privateKeyJwk: privJwk,
    email: "owner@roviquelabs.com",
    redeemWindowDays: 14,
    now: expiredNow,
  });

  // Wrong email must fail
  await assert.rejects(
    () =>
      verifyAndActivateCode({
        code: code1m,
        record: expiredSub,
        email: "other@gmail.com",
        publicKeyJwk: pubJwk,
        now: expiredNow,
      }),
    /different Google account/,
  );

  // Tampered code must fail signature check
  const parts = code1m.split(".");
  parts[1] = "1Y";
  await assert.rejects(
    () =>
      verifyAndActivateCode({
        code: parts.join("."),
        record: expiredSub,
        email: "owner@roviquelabs.com",
        publicKeyJwk: pubJwk,
        now: expiredNow,
      }),
    /Invalid activation code signature/,
  );

  // Valid redemption unlocks 30 days
  const active1m = await verifyAndActivateCode({
    code: code1m,
    record: expiredSub,
    email: "owner@roviquelabs.com",
    publicKeyJwk: pubJwk,
    now: expiredNow,
  });
  const s1m = evaluateSubscription(active1m, expiredNow);
  assert.equal(s1m.state, "active-paid");
  assert.equal(s1m.plan, "1m");
  assert.equal(s1m.daysLeft, 30);

  // Stacking a universal 1-Year code adds 365 days onto existing activeUntil
  const code1y = await issueActivationCode({
    plan: "1y",
    privateKeyJwk: privJwk,
    now: expiredNow,
  });
  const active1y = await verifyAndActivateCode({
    code: code1y,
    record: active1m,
    email: "owner@roviquelabs.com",
    publicKeyJwk: pubJwk,
    now: expiredNow,
  });
  const s1y = evaluateSubscription(active1y, expiredNow);
  assert.equal(s1y.state, "active-paid");
  assert.equal(s1y.plan, "1y");
  assert.equal(s1y.daysLeft, 395);
});

test("Cashfree checkout URL builder and optional return verification endpoint work cleanly", async () => {
  installMockStorage();
  const cf1m = getCashfreeCheckoutInfo("1m", {
    email: "owner@example.com",
    businessName: "Odour Elixirs",
    url1mOverride: "https://payments.cashfree.com/links/folio1m",
  });
  assert.equal(cf1m.configured, true);
  assert.equal(cf1m.plan.priceInr, 199);
  assert.ok(cf1m.url.startsWith("https://payments.cashfree.com/links/folio1m?"));
  assert.ok(cf1m.url.includes("plan=1m"));

  const cf1yFallback = getCashfreeCheckoutInfo("1y", {
    email: "owner@example.com",
    url1yOverride: "",
  });
  assert.equal(cf1yFallback.configured, false);
  assert.equal(cf1yFallback.plan.priceInr, 1499);
  assert.ok(cf1yFallback.url.startsWith("mailto:roviquelabs@gmail.com"));

  // Mock server verification returning invalid code should reject cleanly, or unconfigured returns null
  const sub = loadOrStartSubscription("owner@example.com");
  const unconfigured = await verifyCashfreeOrderReturn({
    orderId: "cf_order_1",
    plan: "1m",
    record: sub,
    verifyUrlOverride: "",
  });
  assert.equal(unconfigured, null);
});

test("Cashfree serverless create-order and verify APIs enforce server pricing and auto-issue licenses", async () => {
  installMockStorage();
  const kp = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"],
  );
  const privJwk = await crypto.subtle.exportKey("jwk", kp.privateKey);
  const pubJwk = await crypto.subtle.exportKey("jwk", kp.publicKey);

  process.env.CASHFREE_APP_ID = "TEST_APP_ID";
  process.env.CASHFREE_SECRET_KEY = "cfsk_ma_test_secret";
  process.env.CASHFREE_ENV = "sandbox";
  process.env.FOLIO_LICENSE_PRIVATE_JWK = JSON.stringify(privJwk);

  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    const u = String(url);
    if (u.endsWith("/pg/orders") && init?.method === "POST") {
      const sent = JSON.parse(String(init.body));
      assert.equal(sent.order_amount, 1499);
      assert.equal(sent.order_currency, "INR");
      return new Response(
        JSON.stringify({
          order_id: sent.order_id,
          payment_session_id: "session_test_1y_xyz",
        }),
        { status: 200 },
      );
    }
    return new Response(
      JSON.stringify({
        order_id: "folio_1y_123",
        order_status: "PAID",
        order_amount: 1499,
        customer_details: { customer_email: "saas@business.com" },
      }),
      { status: 200 },
    );
  }) as unknown as typeof fetch;

  try {
    type ApiHandler = (
      req: Record<string, unknown>,
      res: Record<string, unknown>,
    ) => Promise<void>;
    const createMod = (await import(
      "../api/cashfree-create-order.js" as string
    )) as { default: ApiHandler };
    const verifyMod = (await import(
      "../api/cashfree-verify.js" as string
    )) as { default: ApiHandler };

    const createOut: { status?: number; json?: Record<string, unknown> } = {};
    await createMod.default(
      {
        method: "POST",
        headers: { host: "folio.vercel.app" },
        body: {
          plan: "1y",
          email: "saas@business.com",
          phone: "+91 9876543210",
          returnOrigin: "https://folio.vercel.app",
        },
      },
      {
        status: (code: number) => ({
          json: (payload: Record<string, unknown>) => {
            createOut.status = code;
            createOut.json = payload;
          },
        }),
      },
    );
    assert.equal(createOut.status, 200);
    assert.equal(createOut.json?.paymentSessionId, "session_test_1y_xyz");
    assert.equal(createOut.json?.mode, "sandbox");
    assert.equal(createOut.json?.amount, 1499);

    const verifyOut: { status?: number; json?: Record<string, unknown> } = {};
    await verifyMod.default(
      {
        method: "GET",
        query: { order_id: "folio_1y_123", plan: "1y", email: "saas@business.com" },
      },
      {
        status: (code: number) => ({
          json: (payload: Record<string, unknown>) => {
            verifyOut.status = code;
            verifyOut.json = payload;
          },
        }),
      },
    );
    assert.equal(verifyOut.status, 200);
    assert.equal(verifyOut.json?.paid, true);
    const issuedCode = String(verifyOut.json?.licenseCode || "");
    assert.ok(issuedCode.startsWith("FOLIO.1Y."));

    const sub = loadOrStartSubscription("saas@business.com");
    const activated = await verifyAndActivateCode({
      code: issuedCode,
      record: sub,
      email: "saas@business.com",
      publicKeyJwk: pubJwk,
    });
    assert.equal(evaluateSubscription(activated).state, "active-paid");
    assert.equal(evaluateSubscription(activated).plan, "1y");
  } finally {
    globalThis.fetch = origFetch;
    delete process.env.CASHFREE_APP_ID;
    delete process.env.CASHFREE_SECRET_KEY;
    delete process.env.CASHFREE_ENV;
    delete process.env.FOLIO_LICENSE_PRIVATE_JWK;
  }
});

test("Owner emails get automatic Lifetime Free and Admin Portal grants/revokes work via /api/admin-users", async () => {
  installMockStorage();
  assert.equal(isLifetimeFreeEmail("khatrimkashif@gmail.com"), true);
  assert.equal(isLifetimeFreeEmail("roviquelabs@gmail.com"), true);
  assert.equal(isLifetimeFreeEmail("randomuser@gmail.com"), false);

  const ownerSub = loadOrStartSubscription("khatrimkashif@gmail.com");
  const ownerStatus = evaluateSubscription(ownerSub);
  assert.equal(ownerStatus.state, "active-lifetime");
  assert.equal(ownerStatus.plan, "lifetime");

  const kp = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"],
  );
  const privJwk = await crypto.subtle.exportKey("jwk", kp.privateKey);
  const pubJwk = await crypto.subtle.exportKey("jwk", kp.publicKey);

  // Offline Lifetime Free token issuance & redemption
  const friendSub = loadOrStartSubscription("bestfriend@gmail.com");
  const ltCode = await issueActivationCode({
    plan: "lifetime",
    privateKeyJwk: privJwk,
    email: "bestfriend@gmail.com",
  });
  assert.ok(ltCode.startsWith("FOLIO.LT."));
  const unlockedLt = await verifyAndActivateCode({
    code: ltCode,
    record: friendSub,
    email: "bestfriend@gmail.com",
    publicKeyJwk: pubJwk,
  });
  assert.equal(evaluateSubscription(unlockedLt).state, "active-lifetime");

  // Admin Portal APIs + /api/entitlement sync
  process.env.ADMIN_PORTAL_KEY = "super-secret-admin-pass";
  process.env.FOLIO_LICENSE_PRIVATE_JWK = JSON.stringify(privJwk);
  try {
    type ApiHandler = (
      req: Record<string, unknown>,
      res: Record<string, unknown>,
    ) => Promise<void>;
    const adminMod = (await import("../api/admin-users.js" as string)) as {
      default: ApiHandler;
    };
    const entMod = (await import("../api/entitlement.js" as string)) as {
      default: ApiHandler;
    };

    // Wrong passkey rejected
    const badAuth: { status?: number; json?: Record<string, unknown> } = {};
    await adminMod.default(
      { method: "GET", headers: { "x-admin-key": "wrong" } },
      {
        status: (code: number) => ({
          json: (p: Record<string, unknown>) => {
            badAuth.status = code;
            badAuth.json = p;
          },
        }),
      },
    );
    assert.equal(badAuth.status, 403);

    // Grant lifetime free to friend
    const grantRes: { status?: number; json?: Record<string, unknown> } = {};
    await adminMod.default(
      {
        method: "POST",
        headers: { "x-admin-key": "super-secret-admin-pass" },
        body: {
          action: "grant",
          email: "vipfriend@gmail.com",
          plan: "lifetime",
          notes: "Close friend",
        },
      },
      {
        status: (code: number) => ({
          json: (p: Record<string, unknown>) => {
            grantRes.status = code;
            grantRes.json = p;
          },
        }),
      },
    );
    assert.equal(grantRes.status, 200);
    assert.ok(String(grantRes.json?.licenseCode || "").startsWith("FOLIO.LT."));

    // Directory lists owner + vipfriend
    const listRes: { status?: number; json?: { users?: Array<{ email: string; plan: string }>; stats?: { lifetime: number } } } = {};
    await adminMod.default(
      { method: "GET", headers: { "x-admin-key": "super-secret-admin-pass" } },
      {
        status: (code: number) => ({
          json: (p: typeof listRes.json) => {
            listRes.status = code;
            listRes.json = p;
          },
        }),
      },
    );
    assert.equal(listRes.status, 200);
    assert.ok(
      listRes.json?.users?.some(
        (u) => u.email === "vipfriend@gmail.com" && u.plan === "lifetime",
      ),
    );

    // Entitlement lookup returns lifetime for vipfriend@gmail.com & syncAccountEntitlement updates local record
    const entRes: { status?: number; json?: Record<string, unknown> } = {};
    await entMod.default(
      {
        method: "POST",
        body: { email: "vipfriend@gmail.com", name: "Vip Friend" },
      },
      {
        status: (code: number) => ({
          json: (p: Record<string, unknown>) => {
            entRes.status = code;
            entRes.json = p;
          },
        }),
      },
    );
    assert.equal(entRes.status, 200);
    assert.equal(entRes.json?.plan, "lifetime");

    const vipLocal = loadOrStartSubscription("vipfriend@gmail.com");
    const synced = await syncAccountEntitlement({
      email: "vipfriend@gmail.com",
      record: vipLocal,
      fetchImpl: (async () =>
        new Response(
          JSON.stringify({
            email: "vipfriend@gmail.com",
            plan: "lifetime",
            revoked: false,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        )) as unknown as typeof fetch,
    });
    assert.ok(synced);
    assert.equal(evaluateSubscription(synced).state, "active-lifetime");
  } finally {
    delete process.env.ADMIN_PORTAL_KEY;
    delete process.env.FOLIO_LICENSE_PRIVATE_JWK;
  }
});
