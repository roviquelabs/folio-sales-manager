import crypto from "node:crypto";

/**
 * Shared ECDSA P-256 license code signer used by Dodo Payments fulfilment,
 * admin portal grants, and server-side entitlement records.
 *
 * Requires FOLIO_LICENSE_PRIVATE_JWK in server environment variables.
 * Format: FOLIO.<PLAN>.<EXP_BASE36>.<EMAIL_HASH_8HEX|*>.<SIG_BASE64URL>
 */
export async function signLicenseCode({
  plan,
  email,
  redeemWindowDays = 30,
  now = Date.now(),
}) {
  const privRaw = (process.env.FOLIO_LICENSE_PRIVATE_JWK || "").trim();
  if (!privRaw) {
    throw new Error("FOLIO_LICENSE_PRIVATE_JWK is not configured on server.");
  }
  const DAY_MS = 24 * 60 * 60 * 1000;
  const redeemUntilMs = now + redeemWindowDays * DAY_MS;
  const planTag = String(plan).toUpperCase();
  const expB36 = redeemUntilMs.toString(36).toUpperCase();

  const cleanEmail = (email || "").trim().toLowerCase();
  let emailTag = "*";
  if (cleanEmail) {
    const digest = crypto.createHash("sha256").update(cleanEmail).digest();
    emailTag = Buffer.from(digest.subarray(0, 4)).toString("hex").toUpperCase();
  }

  const payload = `${planTag}|${expB36}|${emailTag}`;
  const key = await crypto.subtle.importKey(
    "jwk",
    JSON.parse(privRaw),
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
  const sigBuf = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    key,
    new TextEncoder().encode(payload),
  );
  const sig = Buffer.from(sigBuf).toString("base64url");
  return `FOLIO.${planTag}.${expB36}.${emailTag}.${sig}`;
}
