import { applyStrictCors, checkRateLimit } from "./_security.js";
import {
  buildGoogleAuthorizeUrl,
  clearOAuthStateCookieHeader,
  clearSessionCookieHeader,
  consumeOAuthState,
  createAndSaveOAuthState,
  createOAuthStateCookieHeader,
  createSessionCookieHeader,
  deleteRefreshToken,
  exchangeCodeForTokens,
  fetchGoogleUserInfo,
  getMissingGoogleOAuthConfig,
  isGoogleOAuthServerConfigured,
  loadRefreshToken,
  OAUTH_STATE_COOKIE,
  readCookie,
  readSessionCookieEmail,
  refreshGoogleAccessToken,
  revokeGoogleToken,
  saveEncryptedRefreshToken,
} from "./_googleAuth.js";

function resolveAction(req) {
  const q = req?.query?.action;
  if (typeof q === "string" && q.trim()) return q.trim().toLowerCase();
  const url = String(req?.url || "");
  if (url.includes("auth-google-exchange")) return "exchange";
  if (url.includes("auth-google-refresh")) return "refresh";
  if (url.includes("auth-google-logout")) return "logout";
  const match = /[?&]action=([^&]+)/.exec(url);
  if (match) return decodeURIComponent(match[1]).toLowerCase();
  return "";
}

function resolveRedirectUri(req) {
  const host = String(req?.headers?.["x-forwarded-host"] || req?.headers?.host || "")
    .split(",")[0]
    .trim();
  const protoHeader = String(req?.headers?.["x-forwarded-proto"] || "")
    .split(",")[0]
    .trim();
  const isLocal = /^localhost|^127\.0\.0\.1/.test(host);
  const proto = protoHeader || (isLocal ? "http" : "https");
  const base = host ? `${proto}://${host}` : "https://folio-sales-manager.vercel.app";
  return `${base}/api/auth-google?action=callback`;
}

export async function handleLoginRedirect(req, res) {
  const rl = await checkRateLimit(req, "google-login", { limit: 20, windowMs: 60_000 });
  if (!rl.ok) {
    res.setHeader?.("Retry-After", String(rl.retryAfterSec));
    return res.status(429).json({ error: "Too many sign-in attempts. Please wait a moment." });
  }
  const missing = getMissingGoogleOAuthConfig();
  if (missing.length) {
    return res.status(503).json({
      ok: false,
      configured: false,
      missing,
      error: `Google sign-in is missing server config: ${missing.join(", ")}`,
    });
  }
  const rawReturn = String(req?.query?.returnTo || "/").trim();
  const hintEmail = String(req?.query?.hint || "").trim().toLowerCase();
  const state = await createAndSaveOAuthState(rawReturn);
  const redirectUri = resolveRedirectUri(req);
  const url = buildGoogleAuthorizeUrl({
    redirectUri,
    state,
    hintEmail: hintEmail.includes("@") ? hintEmail : undefined,
  });
  res.setHeader?.("Set-Cookie", createOAuthStateCookieHeader(state));
  if (typeof res.redirect === "function") {
    return res.redirect(302, url);
  }
  res.setHeader?.("Location", url);
  return res.status(302).end?.();
}

export async function handleCallback(req, res) {
  const redirectWith = (path, cookies) => {
    if (cookies) res.setHeader?.("Set-Cookie", cookies);
    if (typeof res.redirect === "function") return res.redirect(302, path);
    res.setHeader?.("Location", path);
    return res.status(302).end?.();
  };

  const errParam = String(req?.query?.error || "").trim();
  if (errParam) {
    return redirectWith(
      `/?auth_error=${encodeURIComponent(errParam === "access_denied" ? "Google sign-in was denied." : "Google sign-in failed.")}`,
      [clearOAuthStateCookieHeader()],
    );
  }

  const state = String(req?.query?.state || "").trim();
  const code = String(req?.query?.code || "").trim();
  const cookieState = readCookie(req, OAUTH_STATE_COOKIE);
  const consumed = await consumeOAuthState(state, cookieState);
  if (!consumed) {
    return res.status(400).json({
      ok: false,
      error: "Invalid or expired sign-in state. Please try signing in again.",
    });
  }

  if (!code) {
    return redirectWith(
      "/?auth_error=Missing%20Google%20authorization%20code.",
      [clearOAuthStateCookieHeader()],
    );
  }

  try {
    const redirectUri = resolveRedirectUri(req);
    const exchanged = await exchangeCodeForTokens(code, redirectUri);
    if (!exchanged.ok) {
      return redirectWith(
        "/?auth_error=Could%20not%20verify%20Google%20authorization.",
        [clearOAuthStateCookieHeader()],
      );
    }
    const user = await fetchGoogleUserInfo(exchanged.accessToken);
    if (!user?.email) {
      return redirectWith(
        "/?auth_error=Could%20not%20read%20Google%20account%20details.",
        [clearOAuthStateCookieHeader()],
      );
    }
    if (exchanged.refreshToken) {
      await saveEncryptedRefreshToken(user.email, exchanged.refreshToken);
    } else {
      // Ensure an existing refresh token is actually present; if not, ask user to re-consent once.
      const existing = await loadRefreshToken(user.email);
      if (!existing) {
        return redirectWith(
          "/?auth_error=Google%20did%20not%20return%20offline%20access.%20Remove%20Folio%20from%20Google%20permissions%20and%20reconnect.",
          [clearOAuthStateCookieHeader()],
        );
      }
    }
    const sep = consumed.returnTo.includes("?") ? "&" : "?";
    return redirectWith(`${consumed.returnTo}${sep}auth_ok=1`, [
      createSessionCookieHeader(user.email),
      clearOAuthStateCookieHeader(),
    ]);
  } catch {
    return redirectWith(
      "/?auth_error=Unable%20to%20save%20Google%20session.%20Please%20try%20again.",
      [clearOAuthStateCookieHeader()],
    );
  }
}

export async function handleExchange(req, res) {
  const rl = await checkRateLimit(req, "google-exchange", { limit: 20, windowMs: 60_000 });
  if (!rl.ok) {
    res.setHeader?.("Retry-After", String(rl.retryAfterSec));
    return res.status(429).json({ error: "Too many sign-in attempts. Please wait a moment." });
  }
  if (!isGoogleOAuthServerConfigured()) {
    return res.status(200).json({
      ok: false,
      configured: false,
      missing: getMissingGoogleOAuthConfig(),
    });
  }
  const body =
    typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
  const code = String(body.code || "").trim();
  const redirectUri = String(body.redirectUri || "postmessage").trim() || "postmessage";
  if (!code) {
    return res.status(400).json({ ok: false, error: "Authorization code is required." });
  }
  try {
    const exchanged = await exchangeCodeForTokens(code, redirectUri);
    if (!exchanged.ok) {
      return res.status(exchanged.status >= 400 && exchanged.status < 500 ? 401 : 503).json({
        ok: false,
        configured: true,
        error: "Could not verify Google authorization.",
      });
    }
    const user = await fetchGoogleUserInfo(exchanged.accessToken);
    if (!user?.email) {
      return res.status(401).json({
        ok: false,
        configured: true,
        error: "Could not read Google account details.",
      });
    }
    if (exchanged.refreshToken) {
      await saveEncryptedRefreshToken(user.email, exchanged.refreshToken);
    }
    res.setHeader?.("Set-Cookie", createSessionCookieHeader(user.email));
    return res.status(200).json({
      ok: true,
      configured: true,
      accessToken: exchanged.accessToken,
      expiresIn: exchanged.expiresIn,
      user,
    });
  } catch {
    return res.status(503).json({
      ok: false,
      configured: true,
      error: "Unable to save Google session right now. Please try again.",
    });
  }
}

export async function handleRefresh(req, res) {
  const rl = await checkRateLimit(req, "google-refresh", { limit: 60, windowMs: 60_000 });
  if (!rl.ok) {
    res.setHeader?.("Retry-After", String(rl.retryAfterSec));
    return res.status(429).json({ error: "Too many refresh requests. Please wait." });
  }
  if (!isGoogleOAuthServerConfigured()) {
    return res.status(200).json({
      ok: false,
      configured: false,
      missing: getMissingGoogleOAuthConfig(),
    });
  }
  const email = readSessionCookieEmail(req);
  if (!email) {
    return res.status(200).json({ ok: false, configured: true, needsAuth: true });
  }
  try {
    const refreshToken = await loadRefreshToken(email);
    if (!refreshToken) {
      res.setHeader?.("Set-Cookie", clearSessionCookieHeader());
      return res.status(200).json({ ok: false, configured: true, needsAuth: true });
    }
    const refreshed = await refreshGoogleAccessToken(refreshToken);
    if (!refreshed.ok) {
      if (refreshed.revoked) {
        await deleteRefreshToken(email);
        res.setHeader?.("Set-Cookie", clearSessionCookieHeader());
        return res.status(200).json({
          ok: false,
          configured: true,
          revoked: true,
          needsAuth: true,
        });
      }
      return res.status(503).json({
        ok: false,
        configured: true,
        transient: true,
        error: "Unable to refresh Google access right now.",
      });
    }
    const user = (await fetchGoogleUserInfo(refreshed.accessToken)) || {
      email,
      name: email,
    };
    return res.status(200).json({
      ok: true,
      configured: true,
      accessToken: refreshed.accessToken,
      expiresIn: refreshed.expiresIn,
      user,
    });
  } catch {
    return res.status(503).json({
      ok: false,
      configured: true,
      transient: true,
      error: "Unable to restore Google session right now.",
    });
  }
}

export async function handleLogout(req, res) {
  const rl = await checkRateLimit(req, "google-logout", { limit: 30, windowMs: 60_000 });
  if (!rl.ok) {
    res.setHeader?.("Retry-After", String(rl.retryAfterSec));
    return res.status(429).json({ error: "Too many requests." });
  }
  const email = isGoogleOAuthServerConfigured() ? readSessionCookieEmail(req) : null;
  if (email) {
    try {
      const rt = await loadRefreshToken(email);
      if (rt) await revokeGoogleToken(rt);
      await deleteRefreshToken(email);
    } catch {
      // Always clear the local cookie even if remote revoke fails
    }
  }
  res.setHeader?.("Set-Cookie", clearSessionCookieHeader());
  return res.status(200).json({ ok: true });
}

export default async function handler(req, res) {
  if (applyStrictCors(req, res)) return;
  const action = resolveAction(req);
  if (req.method === "GET") {
    if (action === "login") return handleLoginRedirect(req, res);
    if (action === "callback") return handleCallback(req, res);
    return res.status(400).json({ error: "Invalid Google auth action." });
  }
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }
  if (action === "exchange") return handleExchange(req, res);
  if (action === "refresh") return handleRefresh(req, res);
  if (action === "logout") return handleLogout(req, res);
  return res.status(400).json({ error: "Invalid Google auth action." });
}
