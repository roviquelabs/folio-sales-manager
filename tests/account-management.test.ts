import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  deleteAccountOnServer,
  restorePurchase,
  type SubscriptionRecord,
} from "../src/core/subscription.ts";
import { checkDriveBackupExists } from "../src/storage/drive.ts";
// @ts-expect-error JS serverless module without .d.ts
import deleteHandler from "../api/account-delete.js";
// @ts-expect-error JS serverless module without .d.ts
import { upsertUserRecord, getAllUsers, deleteUserRecord } from "../api/_store.js";
// @ts-expect-error JS serverless module without .d.ts
import { saveEncryptedRefreshToken, loadRefreshToken, deleteRefreshToken } from "../api/_googleAuth.js";

function baseRecord(scope = "user@example.com"): SubscriptionRecord {
  const now = new Date();
  const trialEnds = new Date(now.getTime() + 7 * 86_400_000);
  return {
    scope,
    trialStartedAt: now.toISOString(),
    trialEndsAt: trialEnds.toISOString(),
    plan: "trial",
    updatedAt: now.toISOString(),
  };
}

function mockRes() {
  const headers: Record<string, string | string[]> = {};
  let statusCode = 200;
  let body: unknown = null;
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
    end() {
      return res;
    },
  };
  return {
    res,
    getStatus: () => statusCode,
    getBody: () => body as Record<string, unknown>,
    getHeader: (k: string) => headers[k.toLowerCase()],
  };
}

describe("Restore Purchase", () => {
  it("restores active monthly Pro and yearly Pro subscriptions from verified server response", async () => {
    const future = new Date(Date.now() + 30 * 86_400_000).toISOString();
    const monthly = await restorePurchase({
      email: "m@example.com",
      googleToken: "tok",
      record: baseRecord("m@example.com"),
      entitlementUrlOverride: "https://example.test/api/entitlement",
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            email: "m@example.com",
            status: "paid",
            plan: "1m",
            subscriptionStatus: "active",
            activeUntil: future,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
    });
    assert.equal(monthly.status, "restored");
    assert.equal(monthly.message, "Pro subscription restored.");

    const yearlyFuture = new Date(Date.now() + 365 * 86_400_000).toISOString();
    const yearly = await restorePurchase({
      email: "y@example.com",
      googleToken: "tok",
      record: baseRecord("y@example.com"),
      entitlementUrlOverride: "https://example.test/api/entitlement",
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            email: "y@example.com",
            status: "paid",
            plan: "1y",
            subscriptionStatus: "active",
            activeUntil: yearlyFuture,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
    });
    assert.equal(yearly.status, "restored");
  });

  it("reports none for expired subscription and error when verification fails", async () => {
    const past = new Date(Date.now() - 86_400_000).toISOString();
    const expired = await restorePurchase({
      email: "e@example.com",
      googleToken: "tok",
      record: baseRecord("e@example.com"),
      entitlementUrlOverride: "https://example.test/api/entitlement",
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            email: "e@example.com",
            status: "expired",
            plan: "trial",
            trialEndsAt: past,
            activeUntil: past,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
    });
    assert.equal(expired.status, "none");
    assert.equal(expired.message, "No active subscription found.");

    const failed = await restorePurchase({
      email: "f@example.com",
      googleToken: "tok",
      record: baseRecord("f@example.com"),
      entitlementUrlOverride: "https://example.test/api/entitlement",
      fetchImpl: async () =>
        new Response(JSON.stringify({ error: "down" }), { status: 503 }),
    });
    assert.equal(failed.status, "error");
    assert.equal(failed.message, "Subscription verification failed. Please try again.");
  });
});

describe("Delete Account (Preserve Google Drive Backup)", () => {
  it("checkDriveBackupExists is strictly read-only and detects existing vs missing backups", async () => {
    const existsRes = await checkDriveBackupExists("tok", {
      listFiles: async () => [
        { id: "f1", name: "Folio Sync v2 - Shop (b1).lgz", modifiedTime: "2026-12-30T10:00:00Z" },
      ],
      upsertFile: async () => {
        throw new Error("should not write");
      },
      downloadBytes: async () => new Uint8Array(),
    });
    assert.equal(existsRes.exists, true);
    assert.equal(existsRes.fileCount, 1);

    const emptyRes = await checkDriveBackupExists("tok", {
      listFiles: async () => [],
      upsertFile: async () => {
        throw new Error("should not write");
      },
      downloadBytes: async () => new Uint8Array(),
    });
    assert.equal(emptyRes.exists, false);
    assert.equal(emptyRes.fileCount, 0);
  });

  it("deleteAccountOnServer requires confirmation and handles server errors", async () => {
    const res = await deleteAccountOnServer({
      googleToken: "tok",
      confirmation: "wrong",
      deleteUrlOverride: "https://example.test/api/account-delete",
      fetchImpl: async () =>
        new Response(
          JSON.stringify({ error: 'Please type "DELETE ACCOUNT" to confirm.' }),
          { status: 400, headers: { "Content-Type": "application/json" } },
        ),
    });
    assert.equal(res.ok, false);
  });

  it("POST /api/account-delete rejects wrong confirmation and aborts if Dodo cancel fails", async () => {
    const prevId = process.env.GOOGLE_CLIENT_ID;
    const prevSecret = process.env.GOOGLE_CLIENT_SECRET;
    const prevDodo = process.env.DODO_PAYMENTS_API_KEY;
    const prevFetch = globalThis.fetch;
    process.env.GOOGLE_CLIENT_ID = "cid.apps.googleusercontent.com";
    process.env.GOOGLE_CLIENT_SECRET = "test-secret";
    process.env.DODO_PAYMENTS_API_KEY = "dodo_test_key";
    try {
      await upsertUserRecord({
        email: "cancel-fail@example.com",
        source: "dodo",
        subscriptionStatus: "active",
        providerSubscriptionId: "sub_fail_1",
      });

      const mBad = mockRes();
      await deleteHandler(
        { method: "POST", headers: {}, body: { confirmation: "NOPE" } },
        mBad.res,
      );
      assert.equal(mBad.getStatus(), 400);

      globalThis.fetch = (async (url: string | URL | Request) => {
        const u = String(url);
        if (u.includes("tokeninfo")) {
          return new Response(
            JSON.stringify({
              aud: "cid.apps.googleusercontent.com",
              email: "cancel-fail@example.com",
              email_verified: "true",
              expires_in: "3600",
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (u.includes("dodopayments.com")) {
          return new Response(JSON.stringify({ error: "gateway error" }), { status: 500 });
        }
        return new Response("", { status: 200 });
      }) as typeof fetch;

      const mFail = mockRes();
      await deleteHandler(
        {
          method: "POST",
          headers: { authorization: "Bearer valid-token" },
          body: { confirmation: "DELETE ACCOUNT" },
        },
        mFail.res,
      );
      assert.equal(mFail.getStatus(), 502);
      const { users } = await getAllUsers();
      assert.ok(users.some((u: { email: string }) => u.email === "cancel-fail@example.com"));
    } finally {
      globalThis.fetch = prevFetch;
      await deleteUserRecord("cancel-fail@example.com").catch(() => {});
      if (prevId === undefined) delete process.env.GOOGLE_CLIENT_ID;
      else process.env.GOOGLE_CLIENT_ID = prevId;
      if (prevSecret === undefined) delete process.env.GOOGLE_CLIENT_SECRET;
      else process.env.GOOGLE_CLIENT_SECRET = prevSecret;
      if (prevDodo === undefined) delete process.env.DODO_PAYMENTS_API_KEY;
      else process.env.DODO_PAYMENTS_API_KEY = prevDodo;
    }
  });

  it("POST /api/account-delete cancels Dodo sub, deletes only target user, preserves Drive files & other users", async () => {
    const prevId = process.env.GOOGLE_CLIENT_ID;
    const prevSecret = process.env.GOOGLE_CLIENT_SECRET;
    const prevDodo = process.env.DODO_PAYMENTS_API_KEY;
    const prevFetch = globalThis.fetch;
    process.env.GOOGLE_CLIENT_ID = "cid.apps.googleusercontent.com";
    process.env.GOOGLE_CLIENT_SECRET = "test-secret";
    process.env.DODO_PAYMENTS_API_KEY = "dodo_test_key";
    const calledUrls: string[] = [];
    try {
      await upsertUserRecord({
        email: "victim@example.com",
        source: "dodo",
        subscriptionStatus: "active",
        providerSubscriptionId: "sub_ok_1",
      });
      await upsertUserRecord({
        email: "other@example.com",
        source: "manual",
      });
      await saveEncryptedRefreshToken("victim@example.com", "rt-victim");

      globalThis.fetch = (async (url: string | URL | Request) => {
        const u = String(url);
        calledUrls.push(u);
        if (u.includes("tokeninfo")) {
          return new Response(
            JSON.stringify({
              aud: "cid.apps.googleusercontent.com",
              email: "victim@example.com",
              email_verified: "true",
              expires_in: "3600",
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response(JSON.stringify({ status: "cancelled" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }) as typeof fetch;

      const m = mockRes();
      await deleteHandler(
        {
          method: "POST",
          headers: { authorization: "Bearer valid-token" },
          body: { confirmation: "DELETE ACCOUNT" },
        },
        m.res,
      );
      assert.equal(m.getStatus(), 200);
      assert.equal(m.getBody().deleted, true);
      assert.equal(m.getBody().cancelledSubscription, true);
      assert.equal(m.getBody().driveBackupPreserved, true);
      assert.match(String(m.getHeader("set-cookie")), /Max-Age=0/i);

      // Must NEVER call Google Drive file delete/trash endpoints
      assert.equal(
        calledUrls.some((u) => u.includes("googleapis.com/drive")),
        false,
      );
      // Victim deleted, other user untouched
      const { users } = await getAllUsers();
      assert.equal(users.some((u: { email: string }) => u.email === "victim@example.com"), false);
      assert.equal(users.some((u: { email: string }) => u.email === "other@example.com"), true);
      assert.equal(await loadRefreshToken("victim@example.com"), null);
    } finally {
      globalThis.fetch = prevFetch;
      await deleteUserRecord("other@example.com").catch(() => {});
      await deleteRefreshToken("victim@example.com").catch(() => {});
      if (prevId === undefined) delete process.env.GOOGLE_CLIENT_ID;
      else process.env.GOOGLE_CLIENT_ID = prevId;
      if (prevSecret === undefined) delete process.env.GOOGLE_CLIENT_SECRET;
      else process.env.GOOGLE_CLIENT_SECRET = prevSecret;
      if (prevDodo === undefined) delete process.env.DODO_PAYMENTS_API_KEY;
      else process.env.DODO_PAYMENTS_API_KEY = prevDodo;
    }
  });
});
