import assert from "node:assert/strict";
import test from "node:test";

type MockRes = {
  statusCode: number;
  headers: Record<string, string>;
  body: Record<string, unknown> | null;
  ended: boolean;
  setHeader: (k: string, v: string) => void;
  status: (code: number) => {
    json: (p: Record<string, unknown>) => void;
    end: () => void;
  };
  end: () => void;
};

function makeRes(): MockRes {
  const res: MockRes = {
    statusCode: 0,
    headers: {},
    body: null,
    ended: false,
    setHeader(k, v) {
      res.headers[k.toLowerCase()] = String(v);
    },
    status(code) {
      res.statusCode = code;
      return {
        json(p) {
          res.body = p;
          res.ended = true;
        },
        end() {
          res.ended = true;
        },
      };
    },
    end() {
      res.ended = true;
    },
  };
  return res;
}

type ApiHandler = (
  req: Record<string, unknown>,
  res: Record<string, unknown>,
) => Promise<void>;

test("Phase 2A.1: /api/entitlement rejects missing, invalid, wrong-audience, and unverified Google tokens", async () => {
  const origFetch = globalThis.fetch;
  const origClientId = process.env.GOOGLE_CLIENT_ID;
  const origOrigins = process.env.ALLOWED_ORIGINS;
  process.env.GOOGLE_CLIENT_ID = "test-client-id.apps.googleusercontent.com";
  process.env.ALLOWED_ORIGINS = "https://folio.example.com";

  try {
    const entMod = (await import("../api/entitlement.js" as string)) as {
      default: ApiHandler;
    };

    // Missing token -> 401
    const rMissing = makeRes();
    await entMod.default(
      {
        method: "POST",
        headers: { origin: "https://folio.example.com", "x-forwarded-for": "10.0.0.1" },
        body: { email: "spoof@example.com" },
      },
      rMissing,
    );
    assert.equal(rMissing.statusCode, 401);

    // Invalid token (Google returns 400) -> 401
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ error: "invalid_token" }), {
        status: 400,
      })) as typeof fetch;
    const rInvalid = makeRes();
    await entMod.default(
      {
        method: "POST",
        headers: {
          origin: "https://folio.example.com",
          authorization: "Bearer bad-token",
          "x-forwarded-for": "10.0.0.2",
        },
        body: { email: "spoof@example.com" },
      },
      rInvalid,
    );
    assert.equal(rInvalid.statusCode, 401);

    // Wrong audience -> 403
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          aud: "other-app.apps.googleusercontent.com",
          email: "real@example.com",
          email_verified: "true",
          expires_in: "3500",
        }),
        { status: 200 },
      )) as typeof fetch;
    const rWrongAud = makeRes();
    await entMod.default(
      {
        method: "POST",
        headers: {
          origin: "https://folio.example.com",
          authorization: "Bearer wrong-aud-token",
          "x-forwarded-for": "10.0.0.3",
        },
        body: { email: "real@example.com" },
      },
      rWrongAud,
    );
    assert.equal(rWrongAud.statusCode, 403);

    // Unverified email -> 403
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          aud: "test-client-id.apps.googleusercontent.com",
          email: "unverified@example.com",
          email_verified: "false",
          expires_in: "3500",
        }),
        { status: 200 },
      )) as typeof fetch;
    const rUnverified = makeRes();
    await entMod.default(
      {
        method: "POST",
        headers: {
          origin: "https://folio.example.com",
          authorization: "Bearer unverified-token",
          "x-forwarded-for": "10.0.0.4",
        },
        body: { email: "unverified@example.com" },
      },
      rUnverified,
    );
    assert.equal(rUnverified.statusCode, 403);

    // Valid token ignores spoofed email in body and returns token email
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          aud: "test-client-id.apps.googleusercontent.com",
          email: "verified@example.com",
          email_verified: "true",
          expires_in: "3500",
        }),
        { status: 200 },
      )) as typeof fetch;
    const rValid = makeRes();
    await entMod.default(
      {
        method: "POST",
        headers: {
          origin: "https://folio.example.com",
          authorization: "Bearer good-token",
          "x-forwarded-for": "10.0.0.5",
        },
        body: { email: "spoofed-vip@example.com" },
      },
      rValid,
    );
    assert.equal(rValid.statusCode, 200);
    assert.equal(rValid.body?.email, "verified@example.com");
  } finally {
    globalThis.fetch = origFetch;
    if (origClientId === undefined) delete process.env.GOOGLE_CLIENT_ID;
    else process.env.GOOGLE_CLIENT_ID = origClientId;
    if (origOrigins === undefined) delete process.env.ALLOWED_ORIGINS;
    else process.env.ALLOWED_ORIGINS = origOrigins;
  }
});

test("Phase 2A.2: api/_store.js fails on KV read failure, requires DB in production, and stores users under individual keys", async () => {
  const origFetch = globalThis.fetch;
  const origKvUrl = process.env.KV_REST_API_URL;
  const origKvTok = process.env.KV_REST_API_TOKEN;
  const origNodeEnv = process.env.NODE_ENV;
  const origOwners = process.env.OWNER_EMAILS;

  try {
    const store = (await import("../api/_store.js" as string)) as {
      getAllUsers: () => Promise<{ users: Array<{ email: string }>; persistence: string }>;
      upsertUserRecord: (input: { email: string; plan: string }) => Promise<unknown>;
      getOwnerEmails?: () => string[];
      StoreUnavailableError?: new (msg?: string) => Error;
    };

    // Owner emails come strictly from env vars (no hardcoded studio emails)
    delete process.env.OWNER_EMAILS;
    assert.equal(typeof store.getOwnerEmails, "function");
    assert.deepEqual(store.getOwnerEmails!(), []);
    process.env.OWNER_EMAILS = "owner-test@example.com";
    assert.deepEqual(store.getOwnerEmails!(), ["owner-test@example.com"]);

    // Require DB in production when KV env vars are missing
    delete process.env.KV_REST_API_URL;
    delete process.env.KV_REST_API_TOKEN;
    process.env.NODE_ENV = "production";
    await assert.rejects(() => store.getAllUsers(), /Database is not configured|unavailable/i);

    // KV read failure throws instead of falling back to memory
    process.env.KV_REST_API_URL = "https://kv.test.local";
    process.env.KV_REST_API_TOKEN = "test-kv-token";
    globalThis.fetch = (async () =>
      new Response("upstream error", { status: 500 })) as typeof fetch;
    await assert.rejects(() => store.getAllUsers(), /unavailable|read failed/i);
    await assert.rejects(
      () => store.upsertUserRecord({ email: "a@example.com", plan: "trial" }),
      /unavailable|read failed/i,
    );

    // Per-user keys + one-time lazy read migration from legacy users blob
    const kvData = new Map<string, string>();
    kvData.set(
      "folio:saas:users:v1",
      JSON.stringify({
        "legacy@example.com": {
          email: "legacy@example.com",
          plan: "1y",
          createdAt: "2026-12-01T00:00:00.000Z",
          updatedAt: "2026-12-01T00:00:00.000Z",
        },
      }),
    );

    globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
      const u = String(url);
      if (u.includes("/get/")) {
        const key = decodeURIComponent(u.split("/get/")[1]);
        const val = kvData.get(key);
        return new Response(JSON.stringify({ result: val ?? null }), { status: 200 });
      }
      if (u.includes("/set/")) {
        const key = decodeURIComponent(u.split("/set/")[1]);
        const raw = init?.body ? JSON.parse(String(init.body)) : "";
        kvData.set(key, typeof raw === "string" ? raw : JSON.stringify(raw));
        return new Response(JSON.stringify({ result: "OK" }), { status: 200 });
      }
      if (u.includes("/del/")) {
        const key = decodeURIComponent(u.split("/del/")[1]);
        kvData.delete(key);
        return new Response(JSON.stringify({ result: 1 }), { status: 200 });
      }
      return new Response("not found", { status: 404 });
    }) as typeof fetch;

    const all = await store.getAllUsers();
    assert.equal(all.persistence, "kv");
    assert.ok(all.users.some((u) => u.email === "legacy@example.com"));
    // Legacy blob must remain intact for safe rollback
    assert.ok(kvData.has("folio:saas:users:v1"));

    // Writing a new user stores under its own per-user key
    await store.upsertUserRecord({ email: "fresh@example.com", plan: "trial" });
    assert.ok(kvData.has("folio:saas:user:fresh@example.com"));
    assert.ok(kvData.has("folio:saas:user_index"));
  } finally {
    globalThis.fetch = origFetch;
    if (origKvUrl === undefined) delete process.env.KV_REST_API_URL;
    else process.env.KV_REST_API_URL = origKvUrl;
    if (origKvTok === undefined) delete process.env.KV_REST_API_TOKEN;
    else process.env.KV_REST_API_TOKEN = origKvTok;
    if (origNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = origNodeEnv;
    if (origOwners === undefined) delete process.env.OWNER_EMAILS;
    else process.env.OWNER_EMAILS = origOwners;
  }
});

test("Phase 2A.3: /api/admin-users requires both passkey and admin email, enforces strict CORS and generic errors", async () => {
  const origKey = process.env.ADMIN_PORTAL_KEY;
  const origAdmins = process.env.ADMIN_EMAILS;
  const origOwners = process.env.OWNER_EMAILS;
  const origOrigins = process.env.ALLOWED_ORIGINS;

  process.env.ADMIN_PORTAL_KEY = "test-admin-key-2a";
  process.env.ADMIN_EMAILS = "admin-test@example.com";
  process.env.OWNER_EMAILS = "owner-test@example.com";
  process.env.ALLOWED_ORIGINS = "https://allowed.example.com";

  try {
    const adminMod = (await import("../api/admin-users.js" as string)) as {
      default: ApiHandler;
    };

    // Unknown origin rejected (no Access-Control-Allow-Origin set to evil origin)
    const rCors = makeRes();
    await adminMod.default(
      {
        method: "OPTIONS",
        headers: { origin: "https://evil.example.com", "x-forwarded-for": "10.0.1.1" },
      },
      rCors,
    );
    assert.equal(rCors.statusCode, 403);
    assert.equal(rCors.headers["access-control-allow-origin"], undefined);

    // Missing x-admin-email rejected even with valid passkey
    const rNoEmail = makeRes();
    await adminMod.default(
      {
        method: "GET",
        headers: {
          origin: "https://allowed.example.com",
          "x-admin-key": "test-admin-key-2a",
          "x-forwarded-for": "10.0.1.2",
        },
      },
      rNoEmail,
    );
    assert.ok(rNoEmail.statusCode === 401 || rNoEmail.statusCode === 403);

    // Valid key + unauthorized email rejected
    const rBadEmail = makeRes();
    await adminMod.default(
      {
        method: "GET",
        headers: {
          origin: "https://allowed.example.com",
          "x-admin-key": "test-admin-key-2a",
          "x-admin-email": "not-admin@example.com",
          "x-forwarded-for": "10.0.1.3",
        },
      },
      rBadEmail,
    );
    assert.equal(rBadEmail.statusCode, 403);

    // Valid key + authorized admin email succeeds and sets allowed CORS header
    const rOk = makeRes();
    await adminMod.default(
      {
        method: "GET",
        headers: {
          origin: "https://allowed.example.com",
          "x-admin-key": "test-admin-key-2a",
          "x-admin-email": "admin-test@example.com",
          "x-forwarded-for": "10.0.1.4",
        },
      },
      rOk,
    );
    assert.equal(rOk.statusCode, 200);
    assert.equal(rOk.headers["access-control-allow-origin"], "https://allowed.example.com");
  } finally {
    if (origKey === undefined) delete process.env.ADMIN_PORTAL_KEY;
    else process.env.ADMIN_PORTAL_KEY = origKey;
    if (origAdmins === undefined) delete process.env.ADMIN_EMAILS;
    else process.env.ADMIN_EMAILS = origAdmins;
    if (origOwners === undefined) delete process.env.OWNER_EMAILS;
    else process.env.OWNER_EMAILS = origOwners;
    if (origOrigins === undefined) delete process.env.ALLOWED_ORIGINS;
    else process.env.ALLOWED_ORIGINS = origOrigins;
  }
});

test("Phase 2A.4: rate limiter returns 429 on excessive requests", async () => {
  const sec = (await import("../api/_security.js" as string)) as {
    checkRateLimit: (
      req: Record<string, unknown>,
      routeKey: string,
      opts?: { limit?: number; windowMs?: number },
    ) => Promise<{ ok: boolean; status?: number; retryAfterSec?: number }>;
  };

  const ip = `198.51.100.${Math.floor(Math.random() * 200) + 1}`;
  const req = { headers: { "x-forwarded-for": ip } };
  const opts = { limit: 3, windowMs: 60_000 };

  assert.equal((await sec.checkRateLimit(req, "test-rl", opts)).ok, true);
  assert.equal((await sec.checkRateLimit(req, "test-rl", opts)).ok, true);
  assert.equal((await sec.checkRateLimit(req, "test-rl", opts)).ok, true);
  const blocked = await sec.checkRateLimit(req, "test-rl", opts);
  assert.equal(blocked.ok, false);
  assert.equal(blocked.status, 429);
});

test("Phase 2A.5: production CORS allows Android/iOS/Electron origins safely without '*' and rejects lookalikes; /api/entitlement returns isAdmin", async () => {
  const origNodeEnv = process.env.NODE_ENV;
  const origOrigins = process.env.ALLOWED_ORIGINS;
  const origAdmins = process.env.ADMIN_EMAILS;
  const origOwners = process.env.OWNER_EMAILS;
  const origClientId = process.env.GOOGLE_CLIENT_ID;
  const origFetch = globalThis.fetch;

  process.env.NODE_ENV = "production";
  process.env.ALLOWED_ORIGINS = "https://folio.example.com";
  process.env.OWNER_EMAILS = "owner@example.com";
  process.env.ADMIN_EMAILS = "admin@example.com";
  process.env.GOOGLE_CLIENT_ID = "prod-client.apps.googleusercontent.com";

  try {
    const sec = (await import("../api/_security.js" as string)) as {
      applyStrictCors: (req: Record<string, unknown>, res: MockRes) => boolean;
    };

    // Allowed in production: Android Capacitor, iOS Capacitor, Electron preferred & ephemeral loopback, web origin
    for (const origin of [
      "https://localhost",
      "capacitor://localhost",
      "http://127.0.0.1:4179",
      "http://127.0.0.1:54321",
      "https://folio.example.com",
    ]) {
      const r = makeRes();
      const ended = sec.applyStrictCors({ method: "OPTIONS", headers: { origin } }, r);
      assert.equal(ended, true);
      assert.equal(r.statusCode, 204, `Expected 204 for ${origin}`);
      assert.equal(r.headers["access-control-allow-origin"], origin);
      assert.notEqual(r.headers["access-control-allow-origin"], "*");
    }

    // Rejected in production: arbitrary/lookalike origins and non-loopback dev origins
    for (const origin of [
      "https://evil.example.com",
      "https://localhost.evil.com",
      "http://localhost:5173",
      "http://127.0.0.1.evil.com:4179",
    ]) {
      const r = makeRes();
      const ended = sec.applyStrictCors({ method: "OPTIONS", headers: { origin } }, r);
      assert.equal(ended, true);
      assert.equal(r.statusCode, 403, `Expected 403 for ${origin}`);
      assert.equal(r.headers["access-control-allow-origin"], undefined);
    }

    // /api/entitlement returns isAdmin based strictly on verified server email
    const entMod = (await import("../api/entitlement.js" as string)) as {
      default: ApiHandler;
    };
    const origKvUrl = process.env.KV_REST_API_URL;
    const origKvTok = process.env.KV_REST_API_TOKEN;
    process.env.KV_REST_API_URL = "https://kv.prod.local";
    process.env.KV_REST_API_TOKEN = "kv-tok";
    const kv = new Map<string, string>();
    try {
      globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
        const u = String(url);
        if (u.includes("tokeninfo")) {
          const isAdm = u.includes("admin-tok");
          return new Response(
            JSON.stringify({
              aud: "prod-client.apps.googleusercontent.com",
              email: isAdm ? "admin@example.com" : "customer@example.com",
              email_verified: "true",
              expires_in: "3500",
            }),
            { status: 200 },
          );
        }
        if (u.includes("/get/")) {
          const k = decodeURIComponent(u.split("/get/")[1]);
          return new Response(JSON.stringify({ result: kv.get(k) ?? null }), { status: 200 });
        }
        if (u.includes("/set/")) {
          const k = decodeURIComponent(u.split("/set/")[1]);
          const raw = init?.body ? JSON.parse(String(init.body)) : "";
          kv.set(k, typeof raw === "string" ? raw : JSON.stringify(raw));
          return new Response(JSON.stringify({ result: "OK" }), { status: 200 });
        }
        return new Response("not found", { status: 404 });
      }) as typeof fetch;

      const rAdmin = makeRes();
      await entMod.default(
        {
          method: "POST",
          headers: { origin: "https://localhost", authorization: "Bearer admin-tok", "x-forwarded-for": "10.9.0.1" },
          body: {},
        },
        rAdmin,
      );
      assert.equal(rAdmin.statusCode, 200);
      assert.equal(rAdmin.body?.isAdmin, true);

      const rUser = makeRes();
      await entMod.default(
        {
          method: "POST",
          headers: { origin: "http://127.0.0.1:4179", authorization: "Bearer user-tok", "x-forwarded-for": "10.9.0.2" },
          body: {},
        },
        rUser,
      );
      assert.equal(rUser.statusCode, 200);
      assert.equal(rUser.body?.isAdmin, false);
    } finally {
      if (origKvUrl === undefined) delete process.env.KV_REST_API_URL;
      else process.env.KV_REST_API_URL = origKvUrl;
      if (origKvTok === undefined) delete process.env.KV_REST_API_TOKEN;
      else process.env.KV_REST_API_TOKEN = origKvTok;
    }
  } finally {
    globalThis.fetch = origFetch;
    if (origNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = origNodeEnv;
    if (origOrigins === undefined) delete process.env.ALLOWED_ORIGINS;
    else process.env.ALLOWED_ORIGINS = origOrigins;
    if (origAdmins === undefined) delete process.env.ADMIN_EMAILS;
    else process.env.ADMIN_EMAILS = origAdmins;
    if (origOwners === undefined) delete process.env.OWNER_EMAILS;
    else process.env.OWNER_EMAILS = origOwners;
    if (origClientId === undefined) delete process.env.GOOGLE_CLIENT_ID;
    else process.env.GOOGLE_CLIENT_ID = origClientId;
  }
});
