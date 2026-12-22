import crypto from "node:crypto";
import { signLicenseCode } from "./_cashfree.js";

export const BUILTIN_OWNER_EMAILS = [
  "khatrimkashif@gmail.com",
  "roviquelabs@gmail.com",
];

const USERS_KEY = "folio:saas:users:v1";

function parseEmailList(raw) {
  return String(raw || "")
    .split(/[,\s;]+/)
    .map((e) => e.trim().toLowerCase())
    .filter((e) => e.includes("@"));
}

export function getAdminEmails() {
  return Array.from(
    new Set([
      ...BUILTIN_OWNER_EMAILS,
      ...parseEmailList(process.env.ADMIN_EMAILS),
    ]),
  );
}

export function getWhitelistLifetimeEmails() {
  return Array.from(
    new Set([
      ...BUILTIN_OWNER_EMAILS,
      ...parseEmailList(process.env.LIFETIME_FREE_EMAILS),
      ...parseEmailList(process.env.VITE_LIFETIME_FREE_EMAILS),
    ]),
  );
}

function getKvConfig() {
  const url = (
    process.env.KV_REST_API_URL ||
    process.env.UPSTASH_REDIS_REST_URL ||
    ""
  ).trim();
  const token = (
    process.env.KV_REST_API_TOKEN ||
    process.env.UPSTASH_REDIS_REST_TOKEN ||
    ""
  ).trim();
  return { url, token, configured: Boolean(url && token) };
}

function getMemoryStore() {
  const g = globalThis;
  if (!g.__folioUsersMap) {
    g.__folioUsersMap = new Map();
  }
  return g.__folioUsersMap;
}

async function readStoredUsersMap() {
  const kv = getKvConfig();
  if (kv.configured) {
    try {
      const res = await fetch(`${kv.url}/get/${encodeURIComponent(USERS_KEY)}`, {
        headers: { Authorization: `Bearer ${kv.token}` },
        cache: "no-store",
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.result) {
          const parsed = JSON.parse(data.result);
          if (parsed && typeof parsed === "object") {
            return { map: new Map(Object.entries(parsed)), persistence: "kv" };
          }
        }
        return { map: new Map(), persistence: "kv" };
      }
    } catch {
      // Fall back to in-memory map if KV is temporarily unreachable
    }
  }
  return { map: getMemoryStore(), persistence: "memory" };
}

async function writeStoredUsersMap(map) {
  const mem = getMemoryStore();
  for (const [k, v] of map.entries()) mem.set(k, v);
  for (const k of [...mem.keys()]) {
    if (!map.has(k)) mem.delete(k);
  }

  const kv = getKvConfig();
  if (!kv.configured) return "memory";

  try {
    const serialized = JSON.stringify(Object.fromEntries(map.entries()));
    await fetch(`${kv.url}/set/${encodeURIComponent(USERS_KEY)}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${kv.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(serialized),
    });
    return "kv";
  } catch {
    return "memory";
  }
}

export async function getAllUsers() {
  const { map, persistence } = await readStoredUsersMap();
  const owners = new Set(BUILTIN_OWNER_EMAILS);
  const whitelist = new Set(getWhitelistLifetimeEmails());
  const nowIso = new Date().toISOString();

  for (const email of whitelist) {
    if (!map.has(email)) {
      map.set(email, {
        email,
        name: owners.has(email) ? "Rovique Labs Owner" : "VIP Free Access",
        plan: "lifetime",
        source: owners.has(email) ? "owner" : "whitelist",
        notes: owners.has(email) ? "Creator / Studio Owner" : "Lifetime free env grant",
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    } else {
      const existing = map.get(email);
      if (existing.plan !== "lifetime" && existing.plan !== "revoked") {
        map.set(email, {
          ...existing,
          plan: "lifetime",
          source: owners.has(email) ? "owner" : "whitelist",
        });
      }
    }
  }

  const users = [...map.values()].sort((a, b) =>
    String(b.updatedAt || b.createdAt || "").localeCompare(
      String(a.updatedAt || a.createdAt || ""),
    ),
  );
  return { users, persistence };
}

export async function upsertUserRecord({
  email,
  name,
  businessName,
  plan,
  notes,
  source = "admin",
  amountPaidInr,
  orderId,
  now = Date.now(),
}) {
  const cleanEmail = String(email || "").trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes("@")) {
    throw new Error("Valid email address is required.");
  }

  const { map } = await readStoredUsersMap();
  const prev = map.get(cleanEmail);
  const nowIso = new Date(now).toISOString();
  const DAY_MS = 24 * 60 * 60 * 1000;

  let nextPlan = plan || prev?.plan || "trial";
  let trialStartedAt = prev?.trialStartedAt || nowIso;
  let trialEndsAt =
    prev?.trialEndsAt || new Date(now + 7 * DAY_MS).toISOString();
  let activeUntil = prev?.activeUntil;

  if (nextPlan === "trial") {
    trialStartedAt = nowIso;
    trialEndsAt = new Date(now + 7 * DAY_MS).toISOString();
    activeUntil = undefined;
  } else if (nextPlan === "1m") {
    const prevMs = activeUntil ? Date.parse(activeUntil) : 0;
    const baseMs = Math.max(now, Number.isFinite(prevMs) ? prevMs : 0);
    activeUntil = new Date(baseMs + 30 * DAY_MS).toISOString();
  } else if (nextPlan === "1y") {
    const prevMs = activeUntil ? Date.parse(activeUntil) : 0;
    const baseMs = Math.max(now, Number.isFinite(prevMs) ? prevMs : 0);
    activeUntil = new Date(baseMs + 365 * DAY_MS).toISOString();
  } else if (nextPlan === "lifetime") {
    activeUntil = undefined;
  }

  const next = {
    email: cleanEmail,
    name: name !== undefined ? String(name).trim() : prev?.name || "",
    businessName:
      businessName !== undefined
        ? String(businessName).trim()
        : prev?.businessName || "",
    plan: nextPlan,
    revoked: nextPlan === "revoked",
    source: source || prev?.source || "admin",
    trialStartedAt,
    trialEndsAt,
    activeUntil,
    notes: notes !== undefined ? String(notes).trim() : prev?.notes || "",
    amountPaidInr:
      (prev?.amountPaidInr || 0) + (Number(amountPaidInr) || 0) || undefined,
    lastOrderId: orderId || prev?.lastOrderId,
    createdAt: prev?.createdAt || nowIso,
    updatedAt: nowIso,
    lastSeenAt: prev?.lastSeenAt || nowIso,
  };

  map.set(cleanEmail, next);
  const persistence = await writeStoredUsersMap(map);

  let licenseCode;
  if (nextPlan === "lifetime" || nextPlan === "1m" || nextPlan === "1y") {
    try {
      licenseCode = await signLicenseCode({
        plan: nextPlan === "lifetime" ? "lt" : nextPlan,
        email: cleanEmail,
        redeemWindowDays: nextPlan === "lifetime" ? 3650 : 30,
        now,
      });
    } catch {
      // Signing key optional in local dev without .env
    }
  }

  return { user: next, licenseCode, persistence };
}

export async function deleteUserRecord(email) {
  const cleanEmail = String(email || "").trim().toLowerCase();
  if (!cleanEmail) throw new Error("Email is required.");
  if (BUILTIN_OWNER_EMAILS.includes(cleanEmail)) {
    throw new Error("Owner accounts cannot be deleted.");
  }
  const { map } = await readStoredUsersMap();
  map.delete(cleanEmail);
  const persistence = await writeStoredUsersMap(map);
  return { deleted: cleanEmail, persistence };
}

export async function resolveEntitlement({ email, name, businessName }) {
  const cleanEmail = String(email || "").trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes("@")) {
    return null;
  }

  const whitelist = new Set(getWhitelistLifetimeEmails());
  const owners = new Set(BUILTIN_OWNER_EMAILS);
  const { map } = await readStoredUsersMap();
  const nowIso = new Date().toISOString();
  let rec = map.get(cleanEmail);

  if (!rec) {
    const isVip = whitelist.has(cleanEmail);
    rec = {
      email: cleanEmail,
      name: String(name || "").trim(),
      businessName: String(businessName || "").trim(),
      plan: isVip ? "lifetime" : "trial",
      revoked: false,
      source: owners.has(cleanEmail)
        ? "owner"
        : isVip
          ? "whitelist"
          : "trial",
      trialStartedAt: nowIso,
      trialEndsAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
      notes: owners.has(cleanEmail) ? "Creator / Studio Owner" : "",
      createdAt: nowIso,
      updatedAt: nowIso,
      lastSeenAt: nowIso,
    };
  } else {
    const isVip = whitelist.has(cleanEmail);
    rec = {
      ...rec,
      name: String(name || "").trim() || rec.name || "",
      businessName: String(businessName || "").trim() || rec.businessName || "",
      plan: isVip && rec.plan !== "revoked" ? "lifetime" : rec.plan,
      lastSeenAt: nowIso,
    };
  }

  map.set(cleanEmail, rec);
  await writeStoredUsersMap(map);

  let licenseCode;
  if (rec.plan === "lifetime" || rec.plan === "1m" || rec.plan === "1y") {
    try {
      licenseCode = await signLicenseCode({
        plan: rec.plan === "lifetime" ? "lt" : rec.plan,
        email: cleanEmail,
        redeemWindowDays: rec.plan === "lifetime" ? 3650 : 30,
      });
    } catch {
      // ignore if signing key absent
    }
  }

  return { user: rec, licenseCode };
}

export function verifyAdminPasskey(req) {
  const configuredKey = (process.env.ADMIN_PORTAL_KEY || "").trim();
  if (!configuredKey) {
    return {
      ok: false,
      status: 503,
      error:
        "ADMIN_PORTAL_KEY is not configured in Vercel Environment Variables.",
    };
  }

  const provided = String(req?.headers?.["x-admin-key"] || "").trim();
  if (!provided) {
    return { ok: false, status: 401, error: "Admin passkey is required." };
  }

  const a = Buffer.from(provided);
  const b = Buffer.from(configuredKey);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { ok: false, status: 403, error: "Invalid admin passkey." };
  }

  const adminEmail = String(req?.headers?.["x-admin-email"] || "")
    .trim()
    .toLowerCase();
  if (adminEmail && !getAdminEmails().includes(adminEmail)) {
    return {
      ok: false,
      status: 403,
      error: `${adminEmail} is not listed as an admin email.`,
    };
  }

  return { ok: true };
}
