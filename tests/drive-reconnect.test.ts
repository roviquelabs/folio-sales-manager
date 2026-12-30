import assert from "node:assert/strict";
import { describe, it } from "node:test";
// @ts-expect-error JS serverless module without .d.ts
import { clearSessionCookieHeader, createSessionCookieHeader, decryptSecret, encryptSecret, readSessionCookieEmail, saveEncryptedRefreshToken, loadRefreshToken, deleteRefreshToken } from "../api/_googleAuth.js";
// @ts-expect-error JS serverless module without .d.ts
import refreshHandler from "../api/auth-google-refresh.js";
// @ts-expect-error JS serverless module without .d.ts
import logoutHandler from "../api/auth-google-logout.js";
import { restoreGoogleSessionSilently } from "../src/storage/drive.ts";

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

describe("Google OAuth persistent session & auto-reconnect", () => {
  it("encrypts and decrypts refresh tokens with AES-256-GCM and rejects tampering", () => {
    const prev = process.env.GOOGLE_CLIENT_SECRET;
    process.env.GOOGLE_CLIENT_SECRET = "test-secret-key-for-unit-tests";
    try {
      const enc = encryptSecret("1//0g_sample_refresh_token");
      assert.notEqual(enc, "1//0g_sample_refresh_token");
      assert.equal(decryptSecret(enc), "1//0g_sample_refresh_token");
      assert.throws(() => decryptSecret(`${enc}x`));
    } finally {
      if (prev === undefined) delete process.env.GOOGLE_CLIENT_SECRET;
      else process.env.GOOGLE_CLIENT_SECRET = prev;
    }
  });

  it("creates, verifies, and clears HttpOnly signed session cookies", () => {
    const prev = process.env.GOOGLE_CLIENT_SECRET;
    process.env.GOOGLE_CLIENT_SECRET = "test-cookie-secret";
    try {
      const header = createSessionCookieHeader("Owner@Example.com");
      assert.match(header, /HttpOnly/i);
      assert.match(header, /SameSite=Lax/i);
      const cookiePair = header.split(";")[0];
      assert.equal(
        readSessionCookieEmail({ headers: { cookie: cookiePair } }),
        "owner@example.com",
      );
      // Tampered cookie must be rejected
      assert.equal(
        readSessionCookieEmail({ headers: { cookie: `${cookiePair}z` } }),
        null,
      );
      assert.match(clearSessionCookieHeader(), /Max-Age=0/i);
    } finally {
      if (prev === undefined) delete process.env.GOOGLE_CLIENT_SECRET;
      else process.env.GOOGLE_CLIENT_SECRET = prev;
    }
  });

  it("restoreGoogleSessionSilently restores directly from server refresh endpoint", async () => {
    const mockFetch = async () =>
      new Response(
        JSON.stringify({
          ok: true,
          configured: true,
          accessToken: "ya29.fresh_token",
          expiresIn: 3600,
          user: { email: "owner@example.com", name: "Owner" },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    const session = await restoreGoogleSessionSilently("owner@example.com", mockFetch);
    assert.ok(session);
    assert.equal(session.token, "ya29.fresh_token");
    assert.equal(session.user.email, "owner@example.com");
  });

  it("restoreGoogleSessionSilently returns null cleanly on empty hint, needsAuth, or transient error", async () => {
    assert.equal(await restoreGoogleSessionSilently(""), null);
    assert.equal(
      await restoreGoogleSessionSilently("owner@example.com", async () =>
        new Response(
          JSON.stringify({ ok: false, configured: true, revoked: true, needsAuth: true }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      ),
      null,
    );
    assert.equal(
      await restoreGoogleSessionSilently("owner@example.com", async () =>
        new Response(JSON.stringify({ error: "unavailable" }), { status: 503 }),
      ),
      null,
    );
  });

  it("auth-google-refresh handles revoked grant by deleting token and clearing cookie", async () => {
    const prevId = process.env.GOOGLE_CLIENT_ID;
    const prevSecret = process.env.GOOGLE_CLIENT_SECRET;
    const prevFetch = globalThis.fetch;
    process.env.GOOGLE_CLIENT_ID = "test-client-id.apps.googleusercontent.com";
    process.env.GOOGLE_CLIENT_SECRET = "test-secret";
    try {
      await saveEncryptedRefreshToken("revoked@example.com", "rt-revoked");
      assert.equal(await loadRefreshToken("revoked@example.com"), "rt-revoked");

      const cookiePair = createSessionCookieHeader("revoked@example.com").split(";")[0];
      globalThis.fetch = (async () =>
        new Response(JSON.stringify({ error: "invalid_grant" }), {
          status: 400,
          headers: { "Content-Type": "application/json" },
        })) as typeof fetch;

      const m = mockRes();
      await refreshHandler(
        { method: "POST", headers: { cookie: cookiePair } },
        m.res,
      );
      assert.equal(m.getStatus(), 200);
      assert.equal(m.getBody().revoked, true);
      assert.equal(m.getBody().needsAuth, true);
      assert.match(String(m.getHeader("set-cookie")), /Max-Age=0/i);
      assert.equal(await loadRefreshToken("revoked@example.com"), null);
    } finally {
      globalThis.fetch = prevFetch;
      await deleteRefreshToken("revoked@example.com");
      if (prevId === undefined) delete process.env.GOOGLE_CLIENT_ID;
      else process.env.GOOGLE_CLIENT_ID = prevId;
      if (prevSecret === undefined) delete process.env.GOOGLE_CLIENT_SECRET;
      else process.env.GOOGLE_CLIENT_SECRET = prevSecret;
    }
  });

  it("auth-google-refresh returns fresh accessToken and logout removes stored token", async () => {
    const prevId = process.env.GOOGLE_CLIENT_ID;
    const prevSecret = process.env.GOOGLE_CLIENT_SECRET;
    const prevFetch = globalThis.fetch;
    process.env.GOOGLE_CLIENT_ID = "test-client-id.apps.googleusercontent.com";
    process.env.GOOGLE_CLIENT_SECRET = "test-secret";
    try {
      await saveEncryptedRefreshToken("active@example.com", "rt-active");
      const cookiePair = createSessionCookieHeader("active@example.com").split(";")[0];

      globalThis.fetch = (async (url: string | URL | Request) => {
        const u = String(url);
        if (u.includes("oauth2.googleapis.com/token")) {
          return new Response(
            JSON.stringify({ access_token: "ya29.renewed", expires_in: 3600 }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (u.includes("userinfo")) {
          return new Response(
            JSON.stringify({ email: "active@example.com", name: "Active User" }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response("", { status: 200 });
      }) as typeof fetch;

      const m1 = mockRes();
      await refreshHandler(
        { method: "POST", headers: { cookie: cookiePair } },
        m1.res,
      );
      assert.equal(m1.getStatus(), 200);
      assert.equal(m1.getBody().ok, true);
      assert.equal(m1.getBody().accessToken, "ya29.renewed");

      const m2 = mockRes();
      await logoutHandler(
        { method: "POST", headers: { cookie: cookiePair } },
        m2.res,
      );
      assert.equal(m2.getStatus(), 200);
      assert.match(String(m2.getHeader("set-cookie")), /Max-Age=0/i);
      assert.equal(await loadRefreshToken("active@example.com"), null);
    } finally {
      globalThis.fetch = prevFetch;
      await deleteRefreshToken("active@example.com");
      if (prevId === undefined) delete process.env.GOOGLE_CLIENT_ID;
      else process.env.GOOGLE_CLIENT_ID = prevId;
      if (prevSecret === undefined) delete process.env.GOOGLE_CLIENT_SECRET;
      else process.env.GOOGLE_CLIENT_SECRET = prevSecret;
    }
  });
});
