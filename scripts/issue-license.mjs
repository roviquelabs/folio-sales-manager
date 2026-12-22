import fs from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
function readFlag(name) {
  const idx = args.indexOf(`--${name}`);
  return idx >= 0 && args[idx + 1] ? args[idx + 1] : "";
}

const rawPlan = readFlag("plan").toLowerCase();
const planArg = rawPlan === "lifetime" ? "lt" : rawPlan;
if (planArg !== "1m" && planArg !== "1y" && planArg !== "lt") {
  console.error(
    "Usage: npm run license:issue -- --plan <1m|1y|lifetime> [--email user@gmail.com] [--days 30]",
  );
  process.exit(1);
}

const email = readFlag("email").trim().toLowerCase();
const defaultDays = planArg === "lt" ? "3650" : "30";
const redeemDays = Number.parseInt(readFlag("days") || defaultDays, 10) || 30;

let privRaw = process.env.FOLIO_LICENSE_PRIVATE_JWK || "";
if (!privRaw) {
  const envFile = path.resolve(process.cwd(), ".env.local");
  if (fs.existsSync(envFile)) {
    const line = fs
      .readFileSync(envFile, "utf8")
      .split(/\r?\n/)
      .find((l) => l.startsWith("FOLIO_LICENSE_PRIVATE_JWK="));
    if (line) privRaw = line.slice("FOLIO_LICENSE_PRIVATE_JWK=".length).trim();
  }
}

if (!privRaw) {
  console.error(
    "Missing FOLIO_LICENSE_PRIVATE_JWK in environment or .env.local",
  );
  process.exit(1);
}

const DAY_MS = 24 * 60 * 60 * 1000;
const redeemUntilMs = Date.now() + redeemDays * DAY_MS;
const planTag = planArg.toUpperCase();
const expB36 = redeemUntilMs.toString(36).toUpperCase();

let emailTag = "*";
if (email) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(email),
  );
  emailTag = Array.from(new Uint8Array(digest).slice(0, 4), (b) =>
    b.toString(16).padStart(2, "0"),
  )
    .join("")
    .toUpperCase();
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
const code = `FOLIO.${planTag}.${expB36}.${emailTag}.${sig}`;

const planLabel =
  planArg === "lt"
    ? "Lifetime Free Forever"
    : planArg === "1m"
      ? "1 Month (₹199)"
      : "1 Year (₹1,499)";
console.log(`Plan: ${planLabel}`);
console.log(`Bound Email: ${email || "Any account"}`);
console.log(`Activation Code:\n${code}`);
