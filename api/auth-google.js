import { applyStrictCors, checkRateLimit } from "./_security.js";
import {
  clearSessionCookieHeader,
  createSessionCookieHeader,
  deleteRefreshToken,
  exchangeCodeForTokens,
  fetchGoogleUserInfo,
  isGoogleOAuthServerConfigured,
  loadRefreshToken,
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

export async function handleExchange(req, res) {
  const rl = await checkRateLimit(req, "google-exchange", { limit: 20, windowMs: 60_000 });
  if (!rl.ok) {
    res.setHeader?.("Retry-After", String(rl.retryAfterSec));
    return res.status(429).json({ error: "Too many sign-in attempts. Please wait a moment." });
  }
  if (!isGoogleOAuthServerConfigured()) {
    return res.status(200).json({ ok: false, configured: false });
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
    return res.status(200).json({ ok: false, configured: false });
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
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }
  const action = resolveAction(req);
  if (action === "exchange") return handleExchange(req, res);
  if (action === "refresh") return handleRefresh(req, res);
  if (action === "logout") return handleLogout(req, res);
  return res.status(400).json({ error: "Invalid Google auth action." });
}
