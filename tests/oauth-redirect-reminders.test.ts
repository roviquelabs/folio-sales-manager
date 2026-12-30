import assert from "node:assert/strict";
import { describe, it } from "node:test";
// @ts-expect-error JS serverless module without .d.ts
import { createAndSaveOAuthState, createOAuthStateCookieHeader, OAUTH_STATE_COOKIE, saveEncryptedRefreshToken, loadRefreshToken, deleteRefreshToken, createSessionCookieHeader } from "../api/_googleAuth.js";
// @ts-expect-error JS serverless module without .d.ts
import { handleCallback, handleRefresh } from "../api/auth-google.js";
import { restoreGoogleSessionWithRetry } from "../src/storage/drive.ts";
import { computeDueReminders, buildPaymentReminderUrl } from "../src/core/reports.ts";
import { createBook } from "../src/core/ledger.ts";

function mockRes() {
  const headers: Record<string, string | string[]> = {};
  let statusCode = 200;
  let body: unknown = null;
  let redirectTo = "";
  const res = {
    setHeader(k: string, v: string | string[]) {
      headers[k.toLowerCase()] = v;
    },
    status(code: number) {
      statusCode = code;
      return res;
    },
    json(payload: unknown) {
      body = payload;
      return res;
    },
    redirect(code: number, url: string) {
      statusCode = code;
      redirectTo = url;
      return res;
    },
    end() {
      return res;
    },
  };
  return {
    res,
    getStatus: () => statusCode,
    getBody: () => body as Record<string, unknown>,
    getHeader: (k: string) => headers[k.toLowerCase()],
    getRedirect: () => redirectTo,
  };
}

describe("Task 1: Web redirect OAuth, CSRF state, silent restore & 5xx retry", () => {
  it("silently restores session via /api/auth-google?action=refresh", async () => {
    const res = await restoreGoogleSessionWithRetry(async () =>
      new Response(
        JSON.stringify({
          ok: true,
          configured: true,
          accessToken: "ya29.restored",
          user: { email: "shop@example.com", name: "Shop" },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    assert.equal(res.state, "ok");
    if (res.state === "ok") {
      assert.equal(res.session.token, "ya29.restored");
      assert.equal(res.session.user.email, "shop@example.com");
    }
  });

  it("retries 5xx errors with backoff and never returns needs_auth", async () => {
    let attempts = 0;
    const res = await restoreGoogleSessionWithRetry(
      async () => {
        attempts += 1;
        if (attempts < 3) {
          return new Response(JSON.stringify({ error: "temporary outage" }), { status: 503 });
        }
        return new Response(
          JSON.stringify({
            ok: true,
            configured: true,
            accessToken: "ya29.recovered",
            user: { email: "shop@example.com", name: "Shop" },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      },
      [5, 5],
    );
    assert.equal(attempts, 3);
    assert.equal(res.state, "ok");
    if (res.state === "ok") {
      assert.equal(res.session.token, "ya29.recovered");
    }

    // All attempts 5xx -> returns transient, never logs user out
    const allFail = await restoreGoogleSessionWithRetry(
      async () => new Response(JSON.stringify({ error: "down" }), { status: 502 }),
      [5, 5],
    );
    assert.equal(allFail.state, "transient");
  });

  it("revoked refresh token clears KV token and cookie and returns needsAuth + revoked", async () => {
    const prevId = process.env.GOOGLE_CLIENT_ID;
    const prevSecret = process.env.GOOGLE_CLIENT_SECRET;
    const prevFetch = globalThis.fetch;
    process.env.GOOGLE_CLIENT_ID = "cid.apps.googleusercontent.com";
    process.env.GOOGLE_CLIENT_SECRET = "test-secret";
    try {
      await saveEncryptedRefreshToken("gone@example.com", "rt-gone");
      const cookie = createSessionCookieHeader("gone@example.com").split(";")[0];
      globalThis.fetch = (async () =>
        new Response(JSON.stringify({ error: "invalid_grant" }), {
          status: 400,
          headers: { "Content-Type": "application/json" },
        })) as typeof fetch;

      const m = mockRes();
      await handleRefresh({ method: "POST", headers: { cookie } }, m.res);
      assert.equal(m.getStatus(), 200);
      assert.equal(m.getBody().revoked, true);
      assert.equal(m.getBody().needsAuth, true);
      assert.equal(await loadRefreshToken("gone@example.com"), null);
    } finally {
      globalThis.fetch = prevFetch;
      await deleteRefreshToken("gone@example.com").catch(() => {});
      if (prevId === undefined) delete process.env.GOOGLE_CLIENT_ID;
      else process.env.GOOGLE_CLIENT_ID = prevId;
      if (prevSecret === undefined) delete process.env.GOOGLE_CLIENT_SECRET;
      else process.env.GOOGLE_CLIENT_SECRET = prevSecret;
    }
  });

  it("rejects mismatched or replayed single-use OAuth state on callback", async () => {
    const validState = await createAndSaveOAuthState("/");
    const cookieHeader = createOAuthStateCookieHeader(validState);
    const cookiePair = cookieHeader.split(";")[0];

    // Bad state must be rejected with 400
    const mBad = mockRes();
    await handleCallback(
      {
        method: "GET",
        query: { state: "forged-state", code: "abc" },
        headers: { cookie: cookiePair },
      },
      mBad.res,
    );
    assert.equal(mBad.getStatus(), 400);

    // First legitimate check consumes state (fail later on missing code exchange)
    const mReplay1 = mockRes();
    await handleCallback(
      {
        method: "GET",
        query: { state: validState, code: "" },
        headers: { cookie: `${OAUTH_STATE_COOKIE}=${encodeURIComponent(validState)}` },
      },
      mReplay1.res,
    );

    // Replay of the exact same state must be rejected with 400
    const mReplay2 = mockRes();
    await handleCallback(
      {
        method: "GET",
        query: { state: validState, code: "abc" },
        headers: { cookie: `${OAUTH_STATE_COOKIE}=${encodeURIComponent(validState)}` },
      },
      mReplay2.res,
    );
    assert.equal(mReplay2.getStatus(), 400);
  });
});

describe("Task 3: Part-paid payment due reminders", () => {
  it("computes due amount as total minus paid and excludes returned sales", () => {
    const book = createBook({ name: "Demo Shop", currency: "INR" });
    book.transactions = [
      {
        id: "t1",
        type: "Sale",
        number: "INV-001",
        date: "2026-12-20",
        partyName: "Asha",
        partyPhone: "9876543210",
        lines: [],
        subtotalMinor: 100_000,
        discountMinor: 0,
        taxMinor: 0,
        shippingChargedMinor: 0,
        courierCostMinor: 0,
        commissionMinor: 0,
        packagingCostMinor: 0,
        totalMinor: 100_000,
        paidMinor: 40_000,
        cogsMinor: 0,
        account: "Cash",
        status: "Partial",
        note: "",
        createdAt: "2026-12-20T00:00:00Z",
        updatedAt: "2026-12-20T00:00:00Z",
      },
      {
        id: "t2",
        type: "Sale",
        number: "INV-002",
        date: "2026-12-21",
        partyName: "Returned Buyer",
        partyPhone: "9876543211",
        lines: [],
        subtotalMinor: 50_000,
        discountMinor: 0,
        taxMinor: 0,
        shippingChargedMinor: 0,
        courierCostMinor: 0,
        commissionMinor: 0,
        packagingCostMinor: 0,
        totalMinor: 50_000,
        paidMinor: 0,
        cogsMinor: 0,
        account: "Cash",
        status: "Returned",
        note: "",
        createdAt: "2026-12-21T00:00:00Z",
        updatedAt: "2026-12-21T00:00:00Z",
      },
    ];

    const rows = computeDueReminders(book, "2026-12-30");
    assert.equal(rows.length, 1);
    assert.equal(rows[0].customerName, "Asha");
    assert.equal(rows[0].dueMinor, 60_000); // 1000 - 400 = 600
    assert.deepEqual(rows[0].invoiceNumbers, ["INV-001"]);

    const url = buildPaymentReminderUrl(
      rows[0].phone!,
      "INR",
      "Hi Asha, ₹600.00 is due for invoice INV-001. Please pay. - Demo Shop",
    );
    assert.match(url, /^https:\/\/wa\.me\/919876543210\?text=/);
  });
});
