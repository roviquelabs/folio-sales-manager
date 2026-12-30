import { applyStrictCors, checkRateLimit } from "./_security.js";
import {
  clearSessionCookieHeader,
  deleteRefreshToken,
  fetchGoogleUserInfo,
  isGoogleOAuthServerConfigured,
  loadRefreshToken,
  readSessionCookieEmail,
  refreshGoogleAccessToken,
} from "./_googleAuth.js";

export default async function handler(req, res) {
  if (applyStrictCors(req, res)) return;
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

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
