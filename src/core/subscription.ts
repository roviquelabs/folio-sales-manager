import { APP_NAME, COMPANY_EMAIL } from "./appMeta.ts";

export const TRIAL_DAYS = 7;
export const DAY_MS = 24 * 60 * 60 * 1000;

export type PaidPlanId = "1m" | "1y";
export type LicensePlanId = PaidPlanId | "lt";
export type SubscriptionPlanId = "trial" | PaidPlanId | "lifetime";

export type PlanInfo = {
  id: PaidPlanId;
  label: string;
  priceInr: number;
  durationDays: number;
  subtitle: string;
  savingsBadge?: string;
};

export const SUBSCRIPTION_PLANS: Record<PaidPlanId, PlanInfo> = {
  "1m": {
    id: "1m",
    label: "Monthly",
    priceInr: 249,
    durationDays: 30,
    subtitle: "₹249/month · All features included",
  },
  "1y": {
    id: "1y",
    label: "Yearly",
    priceInr: 1999,
    durationDays: 365,
    subtitle: "₹167/month · Billed annually",
    savingsBadge: "Save 33%",
  },
};

export type SubscriptionLifecycleStatus =
  | "trialing"
  | "active"
  | "past_due"
  | "cancelled"
  | "expired"
  | "revoked";

export type SubscriptionPaymentEntry = {
  id: string;
  amountInr?: number;
  currency?: string;
  status: string;
  plan?: string;
  date: string;
};

export type SubscriptionRecord = {
  scope: string;
  plan: SubscriptionPlanId;
  subscriptionStatus?: SubscriptionLifecycleStatus;
  billingInterval?: "monthly" | "yearly";
  revoked?: boolean;
  isAdmin?: boolean;
  trialStartedAt: string;
  trialEndsAt: string;
  activeUntil?: string;
  currentPeriodStart?: string;
  currentPeriodEnd?: string;
  nextBillingDate?: string;
  cancelAtPeriodEnd?: boolean;
  cancelledAt?: string;
  gracePeriodEndsAt?: string;
  providerSubscriptionId?: string;
  payments?: SubscriptionPaymentEntry[];
  serverClockOffsetMs?: number;
  activatedAt?: string;
  licenseCode?: string;
  paymentRef?: string;
  updatedAt: string;
};

export type SubscriptionStatus = {
  state: "active-lifetime" | "active-trial" | "active-paid" | "expired" | "revoked";
  plan: SubscriptionPlanId;
  label: string;
  daysLeft: number;
  hoursLeft: number;
  expiresAt: string;
};

// Public ECDSA P-256 verify key (safe to ship in client bundle; private signing key stays creator-only)
export const DEFAULT_LICENSE_PUBLIC_JWK: JsonWebKey = {
  key_ops: ["verify"],
  ext: true,
  kty: "EC",
  x: "DU98qSizOt09g8h0mHwmxK1DFhzNmZvX5JEmJ0ChU1I",
  y: "croAKMHP46_xRLUJ3ey45qhH0wC8eKKfimYudbuwaho",
  crv: "P-256",
};

const env = ((typeof import.meta !== "undefined" && import.meta.env) ||
  {}) as Record<string, string | undefined>;

const WEB_APP_ORIGIN = (env.VITE_WEB_APP_URL || "").trim().replace(/\/+$/, "");

/** Prefixes relative /api/* paths with VITE_WEB_APP_URL inside Android APK / Electron EXE. */
export function resolveApiUrl(pathOrUrl: string): string {
  if (/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl;
  const isLocalShell =
    typeof window !== "undefined" &&
    /^(https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?|capacitor:\/\/localhost)$/i.test(
      window.location.origin,
    );
  if (WEB_APP_ORIGIN && isLocalShell && pathOrUrl.startsWith("/")) {
    return `${WEB_APP_ORIGIN}${pathOrUrl}`;
  }
  return pathOrUrl;
}

const CASHFREE_1M_URL = env.VITE_CASHFREE_1M_URL || "";
const CASHFREE_1Y_URL = env.VITE_CASHFREE_1Y_URL || "";
const CASHFREE_VERIFY_URL = resolveApiUrl(
  env.VITE_CASHFREE_VERIFY_URL || "/api/cashfree-verify",
);
export const CASHFREE_CREATE_ORDER_URL = resolveApiUrl(
  env.VITE_CASHFREE_CREATE_ORDER_URL || "/api/cashfree-create-order",
);
export const DODO_CREATE_CHECKOUT_URL = resolveApiUrl(
  env.VITE_DODO_CREATE_CHECKOUT_URL || "/api/dodo-create-checkout",
);
export const DODO_VERIFY_URL = resolveApiUrl(
  env.VITE_DODO_VERIFY_URL || "/api/dodo-verify",
);
export const DODO_CANCEL_URL = resolveApiUrl(
  env.VITE_DODO_CANCEL_URL || "/api/dodo-cancel",
);
export const ENTITLEMENT_API_URL = resolveApiUrl(
  env.VITE_ENTITLEMENT_API_URL || "/api/entitlement",
);

const PENDING_DODO_ORDER_KEY = "folioPendingDodoOrder";

export type PendingDodoOrder = {
  paymentId?: string;
  sessionId?: string;
  plan: PaidPlanId;
  email?: string;
  createdAt: string;
};

export function savePendingDodoOrder(order: PendingDodoOrder): void {
  const store = getStorage();
  if (!store) return;
  store.setItem(PENDING_DODO_ORDER_KEY, JSON.stringify(order));
}

export function loadPendingDodoOrder(): PendingDodoOrder | null {
  const store = getStorage();
  if (!store) return null;
  const raw = store.getItem(PENDING_DODO_ORDER_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as PendingDodoOrder;
    if (parsed.plan === "1m" || parsed.plan === "1y") {
      return parsed;
    }
  } catch {
    // ignore malformed pending record
  }
  return null;
}

export function clearPendingDodoOrder(): void {
  const store = getStorage();
  if (!store) return;
  store.removeItem(PENDING_DODO_ORDER_KEY);
}

const PENDING_CF_ORDER_KEY = "folioPendingCfOrder";

export type PendingCashfreeOrder = {
  orderId: string;
  plan: PaidPlanId;
  email?: string;
  createdAt: string;
};

export function savePendingCashfreeOrder(order: PendingCashfreeOrder): void {
  const store = getStorage();
  if (!store) return;
  store.setItem(PENDING_CF_ORDER_KEY, JSON.stringify(order));
}

export function loadPendingCashfreeOrder(): PendingCashfreeOrder | null {
  const store = getStorage();
  if (!store) return null;
  const raw = store.getItem(PENDING_CF_ORDER_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as PendingCashfreeOrder;
    if (parsed.orderId && (parsed.plan === "1m" || parsed.plan === "1y")) {
      return parsed;
    }
  } catch {
    // ignore malformed pending record
  }
  return null;
}

export function clearPendingCashfreeOrder(): void {
  const store = getStorage();
  if (!store) return;
  store.removeItem(PENDING_CF_ORDER_KEY);
}

function getPublicKeyJwk(override?: JsonWebKey): JsonWebKey {
  if (override) return override;
  const raw = env.VITE_LICENSE_PUBLIC_KEY;
  if (raw) {
    try {
      return JSON.parse(raw) as JsonWebKey;
    } catch {
      // fall through to default key
    }
  }
  return DEFAULT_LICENSE_PUBLIC_JWK;
}

function normalizeScope(email?: string): string {
  const clean = (email || "").trim().toLowerCase();
  return clean || "local";
}

function subStorageKey(scope: string): string {
  return `folioSub:${scope}`;
}

const DEVICE_TRIAL_ANCHOR_KEY = "folioDeviceTrialAnchor";

function getStorage(): Storage | null {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
}

export function loadOrStartSubscription(
  email?: string,
  now = Date.now(),
): SubscriptionRecord {
  const scope = normalizeScope(email);
  const store = getStorage();
  const key = subStorageKey(scope);

  if (store) {
    const raw = store.getItem(key);
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as SubscriptionRecord;
        if (parsed.trialStartedAt && parsed.trialEndsAt) {
          return parsed;
        }
      } catch {
        // fall through to initialize
      }
    }
  }

  // Anchor first local trial start on the device so clearing/adding books cannot reset the 7-day trial
  let trialStartMs = now;
  if (store && scope === "local") {
    const anchor = store.getItem(DEVICE_TRIAL_ANCHOR_KEY);
    const anchorMs = anchor ? Date.parse(anchor) : NaN;
    if (Number.isFinite(anchorMs)) {
      trialStartMs = anchorMs;
    } else {
      store.setItem(DEVICE_TRIAL_ANCHOR_KEY, new Date(now).toISOString());
    }
  }

  const record: SubscriptionRecord = {
    scope,
    plan: "trial",
    trialStartedAt: new Date(trialStartMs).toISOString(),
    trialEndsAt: new Date(trialStartMs + TRIAL_DAYS * DAY_MS).toISOString(),
    updatedAt: new Date(now).toISOString(),
  };

  if (store) {
    store.setItem(key, JSON.stringify(record));
  }
  return record;
}

export function saveSubscriptionRecord(record: SubscriptionRecord): void {
  const store = getStorage();
  if (!store) return;
  store.setItem(subStorageKey(record.scope), JSON.stringify(record));
}

export function formatTrialCountdown(daysLeft: number): string {
  if (daysLeft <= 0) return "Trial expires today";
  if (daysLeft === 1) return "1 day remaining";
  return `${daysLeft} days remaining`;
}

export function evaluateSubscription(
  record: SubscriptionRecord,
  rawNow?: number,
): SubscriptionStatus {
  // Use server-authoritative clock offset whenever synced so changing device time cannot bypass trial expiry
  const now =
    rawNow !== undefined
      ? rawNow
      : Date.now() + (Number.isFinite(record.serverClockOffsetMs) ? record.serverClockOffsetMs! : 0);

  if (record.revoked) {
    return {
      state: "revoked",
      plan: record.plan,
      label: "Access Revoked",
      daysLeft: 0,
      hoursLeft: 0,
      expiresAt: record.updatedAt,
    };
  }

  if (record.plan === "lifetime") {
    return {
      state: "active-lifetime",
      plan: "lifetime",
      label: "Lifetime Free",
      daysLeft: 99999,
      hoursLeft: 99999 * 24,
      expiresAt: "9999-12-31T23:59:59.000Z",
    };
  }

  if (record.subscriptionStatus === "past_due") {
    const graceMs = record.gracePeriodEndsAt ? Date.parse(record.gracePeriodEndsAt) : NaN;
    if (Number.isFinite(graceMs) && graceMs > now) {
      const diff = graceMs - now;
      return {
        state: "active-paid",
        plan: record.plan,
        label: "Past Due (Grace Period)",
        daysLeft: Math.max(1, Math.ceil(diff / DAY_MS)),
        hoursLeft: Math.max(1, Math.ceil(diff / (60 * 60 * 1000))),
        expiresAt: record.gracePeriodEndsAt!,
      };
    }
  }

  const activeMs = record.activeUntil ? Date.parse(record.activeUntil) : NaN;
  if (
    (record.plan === "1m" || record.plan === "1y") &&
    Number.isFinite(activeMs) &&
    activeMs > now &&
    record.subscriptionStatus !== "expired"
  ) {
    const diff = activeMs - now;
    const daysLeft = Math.max(1, Math.ceil(diff / DAY_MS));
    const hoursLeft = Math.max(1, Math.ceil(diff / (60 * 60 * 1000)));
    return {
      state: "active-paid",
      plan: record.plan,
      label: record.cancelAtPeriodEnd
        ? `Cancelled · ends in ${daysLeft}d`
        : `${SUBSCRIPTION_PLANS[record.plan].label} · Active`,
      daysLeft,
      hoursLeft,
      expiresAt: new Date(activeMs).toISOString(),
    };
  }

  const trialEndMs = Date.parse(record.trialEndsAt);
  if (Number.isFinite(trialEndMs) && trialEndMs > now) {
    const diff = trialEndMs - now;
    const daysLeft = Math.min(7, Math.max(1, Math.ceil(diff / DAY_MS)));
    const hoursLeft = Math.min(168, Math.max(1, Math.ceil(diff / (60 * 60 * 1000))));
    return {
      state: "active-trial",
      plan: "trial",
      label: `7-day Free Trial · ${daysLeft}d left`,
      daysLeft,
      hoursLeft,
      expiresAt: new Date(trialEndMs).toISOString(),
    };
  }

  return {
    state: "expired",
    plan: record.plan,
    label: record.plan === "trial" ? "Free Trial Expired" : "Plan Expired",
    daysLeft: 0,
    hoursLeft: 0,
    expiresAt:
      Number.isFinite(activeMs)
        ? new Date(activeMs).toISOString()
        : record.trialEndsAt,
  };
}

function toBase64Url(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function fromBase64Url(text: string): Uint8Array {
  const padLen = (4 - (text.length % 4)) % 4;
  const b64 = text.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat(padLen);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function hashEmailTag(email?: string): Promise<string> {
  const clean = (email || "").trim().toLowerCase();
  if (!clean) return "*";
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(clean),
  );
  const bytes = new Uint8Array(digest).slice(0, 4);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();
}

export async function issueActivationCode(options: {
  plan: LicensePlanId | "lifetime";
  privateKeyJwk: JsonWebKey;
  email?: string;
  redeemWindowDays?: number;
  now?: number;
}): Promise<string> {
  const now = options.now ?? Date.now();
  const normalizedPlan =
    options.plan === "lifetime" ? "lt" : options.plan;
  const defaultWindow = normalizedPlan === "lt" ? 3650 : 30;
  const redeemUntilMs = now + (options.redeemWindowDays ?? defaultWindow) * DAY_MS;
  const planTag = normalizedPlan.toUpperCase();
  const expB36 = redeemUntilMs.toString(36).toUpperCase();
  const emailTag = await hashEmailTag(options.email);
  const payload = `${planTag}|${expB36}|${emailTag}`;

  const key = await crypto.subtle.importKey(
    "jwk",
    options.privateKeyJwk,
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
  const sigBuf = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    key,
    new TextEncoder().encode(payload),
  );
  const sig = toBase64Url(new Uint8Array(sigBuf));
  return `FOLIO.${planTag}.${expB36}.${emailTag}.${sig}`;
}

export async function verifyAndActivateCode(options: {
  code: string;
  record: SubscriptionRecord;
  email?: string;
  publicKeyJwk?: JsonWebKey;
  now?: number;
}): Promise<SubscriptionRecord> {
  const now = options.now ?? Date.now();
  const trimmed = options.code.trim();
  const parts = trimmed.split(".");
  if (parts.length !== 5 || parts[0].toUpperCase() !== "FOLIO") {
    throw new Error("Invalid activation code format.");
  }

  const planRaw = parts[1].toUpperCase();
  if (planRaw !== "1M" && planRaw !== "1Y" && planRaw !== "LT") {
    throw new Error("Unknown subscription plan in code.");
  }
  const plan: SubscriptionPlanId =
    planRaw === "LT" ? "lifetime" : planRaw === "1M" ? "1m" : "1y";
  const expB36 = parts[2].toUpperCase();
  const emailTag = parts[3].toUpperCase();
  const sigB64 = parts[4];

  const redeemUntilMs = Number.parseInt(expB36, 36);
  if (!Number.isFinite(redeemUntilMs) || redeemUntilMs <= now) {
    throw new Error("This activation code has expired.");
  }

  if (emailTag !== "*") {
    const currentTag = await hashEmailTag(options.email);
    if (currentTag !== emailTag) {
      throw new Error(
        options.email
          ? `This code is bound to a different Google account than ${options.email}.`
          : "Sign in with the Google account linked to this activation code.",
      );
    }
  }

  const payload = `${planRaw}|${expB36}|${emailTag}`;
  let sigBytes: Uint8Array;
  try {
    sigBytes = fromBase64Url(sigB64);
  } catch {
    throw new Error("Invalid activation code signature.");
  }

  const key = await crypto.subtle.importKey(
    "jwk",
    getPublicKeyJwk(options.publicKeyJwk),
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["verify"],
  );
  const sigCopy = new Uint8Array(sigBytes.byteLength);
  sigCopy.set(sigBytes);
  const valid = await crypto.subtle.verify(
    { name: "ECDSA", hash: "SHA-256" },
    key,
    sigCopy,
    new TextEncoder().encode(payload),
  );
  if (!valid) {
    throw new Error("Invalid activation code signature.");
  }

  let updated: SubscriptionRecord;
  if (plan === "lifetime") {
    updated = {
      ...options.record,
      plan: "lifetime",
      revoked: false,
      activeUntil: undefined,
      activatedAt: new Date(now).toISOString(),
      licenseCode: trimmed,
      updatedAt: new Date(now).toISOString(),
    };
  } else {
    const currentActiveMs = options.record.activeUntil
      ? Date.parse(options.record.activeUntil)
      : 0;
    const baseMs = Math.max(now, Number.isFinite(currentActiveMs) ? currentActiveMs : 0);
    const nextActiveMs = baseMs + SUBSCRIPTION_PLANS[plan].durationDays * DAY_MS;

    updated = {
      ...options.record,
      plan,
      revoked: false,
      activeUntil: new Date(nextActiveMs).toISOString(),
      activatedAt: new Date(now).toISOString(),
      licenseCode: trimmed,
      updatedAt: new Date(now).toISOString(),
    };
  }
  saveSubscriptionRecord(updated);
  return updated;
}

export function getCashfreeCheckoutInfo(
  plan: PaidPlanId,
  options?: {
    email?: string;
    businessName?: string;
    url1mOverride?: string;
    url1yOverride?: string;
  },
): {
  configured: boolean;
  url: string;
  plan: PlanInfo;
} {
  const info = SUBSCRIPTION_PLANS[plan];
  const rawBase =
    plan === "1m"
      ? (options?.url1mOverride ?? CASHFREE_1M_URL)
      : (options?.url1yOverride ?? CASHFREE_1Y_URL);
  const base = rawBase.trim();

  if (base) {
    const sep = base.includes("?") ? "&" : "?";
    const params = new URLSearchParams({ plan });
    if (options?.email) params.set("email", options.email);
    if (options?.businessName) params.set("business", options.businessName);
    return {
      configured: true,
      url: `${base}${sep}${params.toString()}`,
      plan: info,
    };
  }

  const subject = encodeURIComponent(
    `${APP_NAME} · ${info.label} Cashfree Subscription (₹${info.priceInr})`,
  );
  const body = encodeURIComponent(
    [
      `Hi Rovique Labs,`,
      ``,
      `Please send me the Cashfree payment link and Activation Code for:`,
      `- Plan: ${info.label} (₹${info.priceInr})`,
      `- Business: ${options?.businessName || "My Business"}`,
      `- Account Email: ${options?.email || "Local / Offline"}`,
    ].join("\n"),
  );

  return {
    configured: false,
    url: `mailto:${COMPANY_EMAIL}?subject=${subject}&body=${body}`,
    plan: info,
  };
}

export async function verifyDodoPaymentReturn(options: {
  paymentId: string;
  plan: PaidPlanId;
  record: SubscriptionRecord;
  email?: string;
  verifyUrlOverride?: string;
  fetchImpl?: typeof fetch;
}): Promise<SubscriptionRecord | null> {
  const endpoint = (options.verifyUrlOverride ?? DODO_VERIFY_URL).trim();
  if (!endpoint || !options.paymentId) return null;
  const fetcher = options.fetchImpl || globalThis.fetch;
  if (!fetcher) return null;

  const sep = endpoint.includes("?") ? "&" : "?";
  const url = `${endpoint}${sep}${new URLSearchParams({
    payment_id: options.paymentId,
    plan: options.plan,
    ...(options.email ? { email: options.email } : {}),
  }).toString()}`;

  const res = await fetcher(url, { cache: "no-store" });
  if (!res.ok) return null;
  const data = (await res.json()) as {
    paid?: boolean;
    plan?: PaidPlanId;
    licenseCode?: string;
  };
  if (!data.paid) return null;

  let next: SubscriptionRecord;
  if (data.licenseCode) {
    try {
      next = await verifyAndActivateCode({
        code: data.licenseCode,
        record: options.record,
        email: options.email,
      });
    } catch {
      const planId = data.plan === "1m" || data.plan === "1y" ? data.plan : options.plan;
      const now = Date.now();
      next = {
        ...options.record,
        plan: planId,
        revoked: false,
        activatedAt: new Date(now).toISOString(),
        activeUntil: new Date(now + SUBSCRIPTION_PLANS[planId].durationDays * DAY_MS).toISOString(),
        updatedAt: new Date(now).toISOString(),
      };
    }
  } else {
    const planId = data.plan === "1m" || data.plan === "1y" ? data.plan : options.plan;
    const now = Date.now();
    next = {
      ...options.record,
      plan: planId,
      revoked: false,
      activatedAt: new Date(now).toISOString(),
      activeUntil: new Date(now + SUBSCRIPTION_PLANS[planId].durationDays * DAY_MS).toISOString(),
      updatedAt: new Date(now).toISOString(),
    };
  }

  const withRef: SubscriptionRecord = {
    ...next,
    paymentRef: options.paymentId,
  };
  saveSubscriptionRecord(withRef);
  clearPendingDodoOrder();
  return withRef;
}

export async function verifyCashfreeOrderReturn(options: {
  orderId: string;
  plan: PaidPlanId;
  record: SubscriptionRecord;
  email?: string;
  verifyUrlOverride?: string;
  fetchImpl?: typeof fetch;
}): Promise<SubscriptionRecord | null> {
  const endpoint = (options.verifyUrlOverride ?? CASHFREE_VERIFY_URL).trim();
  if (!endpoint || !options.orderId) return null;
  const fetcher = options.fetchImpl || globalThis.fetch;
  if (!fetcher) return null;

  const sep = endpoint.includes("?") ? "&" : "?";
  const url = `${endpoint}${sep}${new URLSearchParams({
    order_id: options.orderId,
    plan: options.plan,
    ...(options.email ? { email: options.email } : {}),
  }).toString()}`;

  const res = await fetcher(url, { cache: "no-store" });
  if (!res.ok) return null;
  const data = (await res.json()) as {
    paid?: boolean;
    licenseCode?: string;
  };
  if (!data.paid || !data.licenseCode) return null;

  const activated = await verifyAndActivateCode({
    code: data.licenseCode,
    record: options.record,
    email: options.email,
  });
  const withRef: SubscriptionRecord = {
    ...activated,
    paymentRef: options.orderId,
  };
  saveSubscriptionRecord(withRef);
  clearPendingCashfreeOrder();
  return withRef;
}

export type EntitlementSyncResult =
  | { ok: true; record: SubscriptionRecord; refreshedToken?: string }
  | { ok: false; status?: number; error: string };

/**
 * Syncs authoritative server entitlement (/api/entitlement) for logged-in emails
 * with optional silent token refresh retry on 401 and explicit error status reporting.
 */
export async function syncAccountEntitlementDetailed(options: {
  email?: string;
  googleToken?: string;
  name?: string;
  businessName?: string;
  record: SubscriptionRecord;
  entitlementUrlOverride?: string;
  fetchImpl?: typeof fetch;
  onRefreshToken?: () => Promise<string | null>;
}): Promise<EntitlementSyncResult> {
  const email = (options.email || "").trim().toLowerCase();
  if (!email || !email.includes("@")) {
    return { ok: false, error: "Sign in with Google to verify plan." };
  }
  let token = (options.googleToken || "").trim();
  if (!token) {
    return { ok: false, status: 401, error: "Google sign-in token missing." };
  }

  const endpoint = (options.entitlementUrlOverride ?? ENTITLEMENT_API_URL).trim();
  const fetcher = options.fetchImpl || globalThis.fetch;
  if (!endpoint || !fetcher) {
    return { ok: false, error: "Plan verification endpoint unavailable." };
  }

  const requestEntitlement = (bearerToken: string) =>
    fetcher(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${bearerToken}`,
      },
      body: JSON.stringify({
        name: options.name,
        businessName: options.businessName,
      }),
    });

  let refreshedToken: string | undefined;
  try {
    let res = await requestEntitlement(token);
    if (res.status === 401 && options.onRefreshToken) {
      const nextToken = (await options.onRefreshToken())?.trim() || "";
      if (nextToken) {
        token = nextToken;
        refreshedToken = nextToken;
        res = await requestEntitlement(token);
      }
    }

    const ct = res.headers.get("content-type") || "";
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        error:
          res.status === 401
            ? "Google session expired."
            : `Server error (${res.status}).`,
      };
    }
    if (!ct.includes("application/json")) {
      return { ok: false, status: res.status, error: "Unexpected server response." };
    }

    const data = (await res.json()) as {
      serverNow?: string;
      plan?: SubscriptionPlanId | "revoked";
      status?: SubscriptionLifecycleStatus;
      billingInterval?: "monthly" | "yearly";
      revoked?: boolean;
      isAdmin?: boolean;
      trialStartedAt?: string;
      trialEndsAt?: string;
      activeUntil?: string;
      currentPeriodStart?: string;
      currentPeriodEnd?: string;
      nextBillingDate?: string;
      cancelAtPeriodEnd?: boolean;
      cancelledAt?: string;
      gracePeriodEndsAt?: string;
      providerSubscriptionId?: string;
      payments?: SubscriptionPaymentEntry[];
      licenseCode?: string;
    };
    const isAdmin = Boolean(data.isAdmin);
    const serverMs = data.serverNow ? Date.parse(data.serverNow) : NaN;
    const serverClockOffsetMs = Number.isFinite(serverMs) ? serverMs - Date.now() : options.record.serverClockOffsetMs;
    const lifecycleFields: Partial<SubscriptionRecord> = {
      subscriptionStatus: data.status,
      billingInterval: data.billingInterval,
      currentPeriodStart: data.currentPeriodStart,
      currentPeriodEnd: data.currentPeriodEnd,
      nextBillingDate: data.nextBillingDate,
      cancelAtPeriodEnd: Boolean(data.cancelAtPeriodEnd),
      cancelledAt: data.cancelledAt,
      gracePeriodEndsAt: data.gracePeriodEndsAt,
      providerSubscriptionId: data.providerSubscriptionId,
      payments: Array.isArray(data.payments) ? data.payments : options.record.payments,
      serverClockOffsetMs,
      isAdmin,
    };

    if (data.revoked || data.plan === "revoked") {
      const next: SubscriptionRecord = {
        ...options.record,
        ...lifecycleFields,
        revoked: true,
        updatedAt: new Date().toISOString(),
      };
      saveSubscriptionRecord(next);
      return { ok: true, record: next, refreshedToken };
    }

    if (data.licenseCode && (data.plan === "lifetime" || data.plan === "1m" || data.plan === "1y")) {
      try {
        const activated = await verifyAndActivateCode({
          code: data.licenseCode,
          record: { ...options.record, ...lifecycleFields, revoked: false },
          email,
        });
        const merged: SubscriptionRecord = { ...activated, ...lifecycleFields };
        saveSubscriptionRecord(merged);
        return { ok: true, record: merged, refreshedToken };
      } catch {
        // Fall through to apply the verified server plan directly if local public key differs
      }
    }

    if (data.plan === "lifetime") {
      const next: SubscriptionRecord = {
        ...options.record,
        ...lifecycleFields,
        plan: "lifetime",
        revoked: false,
        updatedAt: new Date().toISOString(),
      };
      saveSubscriptionRecord(next);
      return { ok: true, record: next, refreshedToken };
    }

    if ((data.plan === "1m" || data.plan === "1y") && data.activeUntil) {
      const next: SubscriptionRecord = {
        ...options.record,
        ...lifecycleFields,
        plan: data.plan,
        revoked: false,
        activeUntil: data.activeUntil,
        updatedAt: new Date().toISOString(),
      };
      saveSubscriptionRecord(next);
      return { ok: true, record: next, refreshedToken };
    }

    if (data.plan === "trial" && data.trialEndsAt) {
      const next: SubscriptionRecord = {
        ...options.record,
        ...lifecycleFields,
        plan: "trial",
        revoked: false,
        activeUntil: undefined,
        trialStartedAt: data.trialStartedAt || options.record.trialStartedAt,
        trialEndsAt: data.trialEndsAt,
        updatedAt: new Date().toISOString(),
      };
      saveSubscriptionRecord(next);
      return { ok: true, record: next, refreshedToken };
    }

    return { ok: false, error: "Invalid plan response from server." };
  } catch {
    return { ok: false, error: "Couldn't reach plan server." };
  }
}

export async function syncAccountEntitlement(options: {
  email?: string;
  googleToken?: string;
  name?: string;
  businessName?: string;
  record: SubscriptionRecord;
  entitlementUrlOverride?: string;
  fetchImpl?: typeof fetch;
  onRefreshToken?: () => Promise<string | null>;
}): Promise<SubscriptionRecord | null> {
  const res = await syncAccountEntitlementDetailed(options);
  return res.ok ? res.record : null;
}

export async function cancelActiveSubscription(options: {
  googleToken: string;
  record: SubscriptionRecord;
  cancelUrlOverride?: string;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: true; record: SubscriptionRecord } | { ok: false; error: string }> {
  const endpoint = (options.cancelUrlOverride ?? DODO_CANCEL_URL).trim();
  const fetcher = options.fetchImpl || globalThis.fetch;
  if (!endpoint || !fetcher || !options.googleToken) {
    return { ok: false, error: "Sign in with Google to cancel your subscription." };
  }
  try {
    const res = await fetcher(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${options.googleToken}`,
      },
    });
    const data = (await res.json().catch(() => ({}))) as {
      cancelled?: boolean;
      activeUntil?: string;
      cancelledAt?: string;
      error?: string;
    };
    if (!res.ok || !data.cancelled) {
      return { ok: false, error: data.error || "Could not cancel subscription." };
    }
    const next: SubscriptionRecord = {
      ...options.record,
      subscriptionStatus: "cancelled",
      cancelAtPeriodEnd: true,
      cancelledAt: data.cancelledAt || new Date().toISOString(),
      activeUntil: data.activeUntil || options.record.activeUntil,
      updatedAt: new Date().toISOString(),
    };
    saveSubscriptionRecord(next);
    return { ok: true, record: next };
  } catch {
    return { ok: false, error: "Network error while cancelling subscription." };
  }
}

export type RestorePurchaseResult =
  | { status: "restored"; record: SubscriptionRecord; message: string }
  | { status: "none"; record: SubscriptionRecord; message: string }
  | { status: "error"; message: string };

export async function restorePurchase(options: {
  email?: string;
  googleToken?: string;
  name?: string;
  businessName?: string;
  record: SubscriptionRecord;
  entitlementUrlOverride?: string;
  fetchImpl?: typeof fetch;
  onRefreshToken?: () => Promise<string | null>;
}): Promise<RestorePurchaseResult> {
  const res = await syncAccountEntitlementDetailed(options);
  if (!res.ok) {
    return {
      status: "error",
      message: "Subscription verification failed. Please try again.",
    };
  }
  const evaluated = evaluateSubscription(res.record);
  if (evaluated.state === "active-paid" || evaluated.state === "active-lifetime") {
    return {
      status: "restored",
      record: res.record,
      message: "Pro subscription restored.",
    };
  }
  return {
    status: "none",
    record: res.record,
    message: "No active subscription found.",
  };
}

export async function deleteAccountOnServer(options: {
  googleToken: string;
  confirmation: string;
  deleteUrlOverride?: string;
  fetchImpl?: typeof fetch;
}): Promise<
  | { ok: true; cancelledSubscription: boolean; driveBackupPreserved: boolean }
  | { ok: false; error: string }
> {
  const endpoint = (
    options.deleteUrlOverride ?? resolveApiUrl("/api/account-delete")
  ).trim();
  const fetcher = options.fetchImpl || globalThis.fetch;
  if (!endpoint || !fetcher || !options.googleToken) {
    return { ok: false, error: "Sign in with Google to delete your account." };
  }
  try {
    const res = await fetcher(endpoint, {
      method: "POST",
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${options.googleToken}`,
      },
      body: JSON.stringify({ confirmation: options.confirmation }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      deleted?: boolean;
      cancelledSubscription?: boolean;
      driveBackupPreserved?: boolean;
      error?: string;
    };
    if (!res.ok || !data.deleted) {
      return {
        ok: false,
        error: data.error || "Could not delete account right now. Please try again.",
      };
    }
    return {
      ok: true,
      cancelledSubscription: Boolean(data.cancelledSubscription),
      driveBackupPreserved: Boolean(data.driveBackupPreserved),
    };
  } catch {
    return {
      ok: false,
      error: "Network error while deleting account. Your account was not deleted.",
    };
  }
}
