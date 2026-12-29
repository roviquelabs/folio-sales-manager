import crypto from "node:crypto";
import { signLicenseCode } from "./_cashfree.js";

const LEGACY_USERS_KEY = "folio:saas:users:v1";
const USER_INDEX_KEY = "folio:saas:user_index";
const USER_KEY_PREFIX = "folio:saas:user:";

export class StoreUnavailableError extends Error {
  constructor(message = "Database is temporarily unavailable. Please try again.") {
    super(message);
    this.name = "StoreUnavailableError";
    this.status = 503;
  }
}

function isProductionEnv() {
  return (
    process.env.NODE_ENV === "production" ||
    process.env.VERCEL_ENV === "production"
  );
}

function parseEmailList(raw) {
  return String(raw || "")
    .split(/[,\s;]+/)
    .map((e) => e.trim().toLowerCase())
    .filter((e) => e.includes("@"));
}

export function getOwnerEmails() {
  return Array.from(new Set(parseEmailList(process.env.OWNER_EMAILS)));
}

export function getAdminEmails() {
  return Array.from(
    new Set([
      ...getOwnerEmails(),
      ...parseEmailList(process.env.ADMIN_EMAILS),
    ]),
  );
}

export function getWhitelistLifetimeEmails() {
  return Array.from(
    new Set([
      ...getOwnerEmails(),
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
  )
    .trim()
    .replace(/\/+$/, "");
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

function userKey(email) {
  return `${USER_KEY_PREFIX}${email}`;
}

async function kvGet(kv, key) {
  let res;
  try {
    res = await fetch(`${kv.url}/get/${encodeURIComponent(key)}`, {
      headers: { Authorization: `Bearer ${kv.token}` },
      cache: "no-store",
    });
  } catch {
    throw new StoreUnavailableError("Database read failed. Please try again.");
  }
  if (!res.ok) {
    throw new StoreUnavailableError("Database read failed. Please try again.");
  }
  let data;
  try {
    data = await res.json();
  } catch {
    throw new StoreUnavailableError("Database read failed. Please try again.");
  }
  return data?.result ?? null;
}

async function kvSet(kv, key, value) {
  let res;
  try {
    const serialized = typeof value === "string" ? value : JSON.stringify(value);
    res = await fetch(`${kv.url}/set/${encodeURIComponent(key)}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${kv.token}`,
        "Content-Type": "text/plain; charset=utf-8",
      },
      body: serialized,
    });
  } catch {
    throw new StoreUnavailableError("Database write failed. Please try again.");
  }
  if (!res.ok) {
    throw new StoreUnavailableError("Database write failed. Please try again.");
  }
}

async function kvDel(kv, key) {
  let res;
  try {
    res = await fetch(`${kv.url}/del/${encodeURIComponent(key)}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${kv.token}` },
    });
  } catch {
    throw new StoreUnavailableError("Database delete failed. Please try again.");
  }
  if (!res.ok) {
    throw new StoreUnavailableError("Database delete failed. Please try again.");
  }
}

function requireKvOrMemory() {
  const kv = getKvConfig();
  if (!kv.configured && isProductionEnv()) {
    throw new StoreUnavailableError(
      "Database is not configured for production.",
    );
  }
  return kv;
}

function unwrapJson(raw) {
  let val = raw;
  for (let i = 0; i < 3; i += 1) {
    if (typeof val !== "string") break;
    const trimmed = val.trim();
    if (!trimmed) return null;
    val = JSON.parse(trimmed);
  }
  return val;
}

function parseJsonObject(raw) {
  if (!raw) return null;
  try {
    const parsed = unwrapJson(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed
      : null;
  } catch {
    throw new StoreUnavailableError("Database record could not be read.");
  }
}

function parseIndex(raw) {
  if (!raw) return null;
  try {
    const parsed = unwrapJson(raw);
    return Array.isArray(parsed)
      ? Array.from(new Set(parsed.map((e) => String(e).trim().toLowerCase()).filter(Boolean)))
      : [];
  } catch {
    throw new StoreUnavailableError("Database index could not be read.");
  }
}

/**
 * Loads the index of emails. If the new per-user index does not exist yet,
 * performs a one-time lazy read migration from the legacy single-blob key
 * WITHOUT deleting the legacy blob (safe rollback).
 */
async function ensureKvIndex(kv) {
  const rawIndex = await kvGet(kv, USER_INDEX_KEY);
  const existingIndex = parseIndex(rawIndex);
  if (existingIndex !== null && existingIndex.length > 0) return existingIndex;

  const rawLegacy = await kvGet(kv, LEGACY_USERS_KEY);
  const legacyObj = parseJsonObject(rawLegacy);
  if (!legacyObj) {
    return existingIndex ?? [];
  }

  const emails = [];
  for (const [emailKey, rec] of Object.entries(legacyObj)) {
    const clean = String(emailKey || "").trim().toLowerCase();
    if (!clean || !clean.includes("@") || !rec || typeof rec !== "object") continue;
    const existingUser = await kvGet(kv, userKey(clean));
    if (!existingUser) {
      await kvSet(kv, userKey(clean), { ...rec, email: clean });
    }
    emails.push(clean);
  }
  const unique = Array.from(new Set(emails));
  if (unique.length > 0) {
    await kvSet(kv, USER_INDEX_KEY, unique);
  }
  return unique;
}

async function readUserRecord(email) {
  const kv = requireKvOrMemory();
  if (!kv.configured) {
    return { user: getMemoryStore().get(email) || null, persistence: "memory" };
  }
  const raw = await kvGet(kv, userKey(email));
  if (raw) {
    return { user: parseJsonObject(raw), persistence: "kv" };
  }
  // If index has not been migrated yet, check legacy blob lazily
  const rawIndex = await kvGet(kv, USER_INDEX_KEY);
  if (rawIndex === null) {
    const index = await ensureKvIndex(kv);
    if (index.includes(email)) {
      const migrated = await kvGet(kv, userKey(email));
      return { user: parseJsonObject(migrated), persistence: "kv" };
    }
  }
  return { user: null, persistence: "kv" };
}

async function writeUserRecord(email, rec) {
  const kv = requireKvOrMemory();
  if (!kv.configured) {
    getMemoryStore().set(email, rec);
    return "memory";
  }
  const index = await ensureKvIndex(kv);
  await kvSet(kv, userKey(email), rec);
  if (!index.includes(email)) {
    await kvSet(kv, USER_INDEX_KEY, [...index, email]);
  }
  return "kv";
}

async function removeUserRecord(email) {
  const kv = requireKvOrMemory();
  if (!kv.configured) {
    getMemoryStore().delete(email);
    return "memory";
  }
  const index = await ensureKvIndex(kv);
  await kvDel(kv, userKey(email));
  if (index.includes(email)) {
    await kvSet(
      kv,
      USER_INDEX_KEY,
      index.filter((e) => e !== email),
    );
  }
  return "kv";
}

async function readAllStoredUsers() {
  const kv = requireKvOrMemory();
  if (!kv.configured) {
    return { map: new Map(getMemoryStore().entries()), persistence: "memory" };
  }
  const index = await ensureKvIndex(kv);
  const map = new Map();
  for (const email of index) {
    const raw = await kvGet(kv, userKey(email));
    const parsed = parseJsonObject(raw);
    if (parsed) map.set(email, parsed);
  }
  return { map, persistence: "kv" };
}

export async function getAllUsers() {
  const { map, persistence } = await readAllStoredUsers();
  const owners = new Set(getOwnerEmails());
  const whitelist = new Set(getWhitelistLifetimeEmails());
  const nowIso = new Date().toISOString();

  for (const email of whitelist) {
    if (!map.has(email)) {
      map.set(email, {
        email,
        name: owners.has(email) ? "Folio Owner" : "VIP Free Access",
        plan: "lifetime",
        source: owners.has(email) ? "owner" : "whitelist",
        notes: owners.has(email) ? "Owner access" : "Lifetime free env grant",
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

  const users = [...map.values()]
    .filter((u) => u && typeof u === "object" && typeof u.email === "string")
    .sort((a, b) =>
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
  subscriptionStatus,
  billingInterval,
  providerCustomerId,
  providerSubscriptionId,
  currentPeriodStart,
  currentPeriodEnd,
  nextBillingDate,
  activeUntilOverride,
  cancelAtPeriodEnd,
  cancelledAt,
  gracePeriodEndsAt,
  paymentEntry,
  now = Date.now(),
}) {
  const cleanEmail = String(email || "").trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes("@")) {
    throw new Error("Valid email address is required.");
  }

  const { user: prev } = await readUserRecord(cleanEmail);
  const nowIso = new Date(now).toISOString();
  const DAY_MS = 24 * 60 * 60 * 1000;

  let nextPlan = plan || prev?.plan || "trial";
  let trialStartedAt = prev?.trialStartedAt || nowIso;
  let trialEndsAt =
    prev?.trialEndsAt || new Date(now + 7 * DAY_MS).toISOString();
  let activeUntil = prev?.activeUntil;

  if (activeUntilOverride !== undefined) {
    activeUntil = activeUntilOverride || undefined;
  } else if (nextPlan === "trial" && !prev?.trialStartedAt) {
    trialStartedAt = nowIso;
    trialEndsAt = new Date(now + 7 * DAY_MS).toISOString();
    activeUntil = undefined;
  } else if (nextPlan === "trial" && plan === "trial") {
    // Explicit admin trial reset only
    trialStartedAt = nowIso;
    trialEndsAt = new Date(now + 7 * DAY_MS).toISOString();
    activeUntil = undefined;
  } else if (plan === "1m" && !subscriptionStatus) {
    const prevMs = activeUntil ? Date.parse(activeUntil) : 0;
    const baseMs = Math.max(now, Number.isFinite(prevMs) ? prevMs : 0);
    activeUntil = new Date(baseMs + 30 * DAY_MS).toISOString();
  } else if (plan === "1y" && !subscriptionStatus) {
    const prevMs = activeUntil ? Date.parse(activeUntil) : 0;
    const baseMs = Math.max(now, Number.isFinite(prevMs) ? prevMs : 0);
    activeUntil = new Date(baseMs + 365 * DAY_MS).toISOString();
  } else if (plan === "1m" && subscriptionStatus === "active") {
    const prevMs = activeUntil ? Date.parse(activeUntil) : 0;
    const baseMs = Math.max(now, Number.isFinite(prevMs) ? prevMs : 0);
    activeUntil = new Date(baseMs + 30 * DAY_MS).toISOString();
  } else if (plan === "1y" && subscriptionStatus === "active") {
    const prevMs = activeUntil ? Date.parse(activeUntil) : 0;
    const baseMs = Math.max(now, Number.isFinite(prevMs) ? prevMs : 0);
    activeUntil = new Date(baseMs + 365 * DAY_MS).toISOString();
  } else if (nextPlan === "lifetime") {
    activeUntil = undefined;
  }

  const prevPayments = Array.isArray(prev?.payments) ? prev.payments : [];
  const nextPayments =
    paymentEntry && !prevPayments.some((p) => p.id === paymentEntry.id && p.status === paymentEntry.status)
      ? [paymentEntry, ...prevPayments].slice(0, 50)
      : prevPayments;

  const derivedStatus =
    subscriptionStatus !== undefined
      ? subscriptionStatus
      : nextPlan === "revoked"
        ? "revoked"
        : nextPlan === "lifetime" || nextPlan === "1m" || nextPlan === "1y"
          ? "active"
          : "trialing";

  const next = {
    email: cleanEmail,
    name: name !== undefined ? String(name).trim() : prev?.name || "",
    businessName:
      businessName !== undefined
        ? String(businessName).trim()
        : prev?.businessName || "",
    plan: nextPlan,
    subscriptionStatus: derivedStatus,
    billingInterval:
      billingInterval !== undefined
        ? billingInterval
        : prev?.billingInterval ||
          (nextPlan === "1m" ? "monthly" : nextPlan === "1y" ? "yearly" : undefined),
    providerCustomerId: providerCustomerId ?? prev?.providerCustomerId,
    providerSubscriptionId: providerSubscriptionId ?? prev?.providerSubscriptionId,
    currentPeriodStart: currentPeriodStart ?? prev?.currentPeriodStart,
    currentPeriodEnd: currentPeriodEnd ?? prev?.currentPeriodEnd,
    nextBillingDate:
      nextBillingDate === null ? undefined : nextBillingDate ?? prev?.nextBillingDate,
    cancelAtPeriodEnd:
      cancelAtPeriodEnd !== undefined
        ? Boolean(cancelAtPeriodEnd)
        : Boolean(prev?.cancelAtPeriodEnd),
    cancelledAt:
      cancelledAt === null ? undefined : cancelledAt ?? prev?.cancelledAt,
    gracePeriodEndsAt:
      gracePeriodEndsAt === null
        ? undefined
        : gracePeriodEndsAt ?? prev?.gracePeriodEndsAt,
    payments: nextPayments,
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

  const persistence = await writeUserRecord(cleanEmail, next);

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
  if (getOwnerEmails().includes(cleanEmail)) {
    throw new Error("Owner accounts cannot be deleted.");
  }
  const persistence = await removeUserRecord(cleanEmail);
  return { deleted: cleanEmail, persistence };
}

export async function resolveEntitlement({ email, name, businessName }) {
  const cleanEmail = String(email || "").trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes("@")) {
    return null;
  }

  const whitelist = new Set(getWhitelistLifetimeEmails());
  const owners = new Set(getOwnerEmails());
  const { user: prev } = await readUserRecord(cleanEmail);
  const nowIso = new Date().toISOString();
  let rec = prev;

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
      notes: owners.has(cleanEmail) ? "Owner access" : "",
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

  await writeUserRecord(cleanEmail, rec);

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
      error: "Admin access is not configured.",
    };
  }

  const provided = String(req?.headers?.["x-admin-key"] || "").trim();
  if (!provided) {
    return { ok: false, status: 401, error: "Admin credentials are required." };
  }

  const a = Buffer.from(provided);
  const b = Buffer.from(configuredKey);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { ok: false, status: 403, error: "Invalid admin credentials." };
  }

  const adminEmail = String(req?.headers?.["x-admin-email"] || "")
    .trim()
    .toLowerCase();
  if (!adminEmail || !adminEmail.includes("@")) {
    return { ok: false, status: 401, error: "Admin email is required." };
  }
  const admins = getAdminEmails();
  if (!admins.includes(adminEmail)) {
    return { ok: false, status: 403, error: "Access denied." };
  }

  return { ok: true, adminEmail };
}

const ORDER_KEY_PREFIX = "folio:saas:order:";

/** Atomically marks an order as used. Returns false if it was already claimed. */
export async function claimOrder(orderId) {
  const kv = requireKvOrMemory();
  const key = `${ORDER_KEY_PREFIX}${orderId}`;
  if (!kv.configured) {
    const store = getMemoryStore();
    if (store.has(key)) return false;
    store.set(key, null);
    return true;
  }
  const res = await fetch(`${kv.url}/set/${encodeURIComponent(key)}/1/NX`, {
    method: "POST",
    headers: { Authorization: `Bearer ${kv.token}` },
  });
  if (!res.ok) throw new StoreUnavailableError();
  return (await res.json()).result === "OK";
}

export async function releaseOrder(orderId) {
  const kv = requireKvOrMemory();
  const key = `${ORDER_KEY_PREFIX}${orderId}`;
  if (!kv.configured) getMemoryStore().delete(key);
  else await kvDel(kv, key);
}
