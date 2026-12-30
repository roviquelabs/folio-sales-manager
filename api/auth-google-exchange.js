import { applyStrictCors, checkRateLimit } from "./_security.js";
import {
  createSessionCookieHeader,
  exchangeCodeForTokens,
  fetchGoogleUserInfo,
  isGoogleOAuthServerConfigured,
  saveEncryptedRefreshToken,
} from "./_googleAuth.js";

export default async function handler(req, res) {
  if (applyStrictCors(req, res)) return;
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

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
