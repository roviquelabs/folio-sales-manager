import { applyStrictCors, checkRateLimit } from "./_security.js";
import {
  clearSessionCookieHeader,
  deleteRefreshToken,
  isGoogleOAuthServerConfigured,
  loadRefreshToken,
  readSessionCookieEmail,
  revokeGoogleToken,
} from "./_googleAuth.js";

export default async function handler(req, res) {
  if (applyStrictCors(req, res)) return;
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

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
