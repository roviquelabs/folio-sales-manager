import { APP_NAME } from "./appMeta.ts";

export type PinLength = 4 | 6;

export type PinRecord = {
  length: PinLength;
  salt: string;
  hash: string;
  recoveryEmail?: string;
  recoveryHash?: string;
  updatedAt: string;
};

const STORAGE_PREFIX = "folioPin:";

function storageKey(email?: string): string {
  const clean = email?.trim().toLowerCase();
  return clean ? `${STORAGE_PREFIX}${clean}` : `${STORAGE_PREFIX}local`;
}

function randomHex(bytesLen = 16): string {
  const bytes = new Uint8Array(bytesLen);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function sha256Hex(text: string): Promise<string> {
  const data = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

export function validatePinFormat(pin: string, length: PinLength): boolean {
  return new RegExp(`^\\d{${length}}$`).test(pin);
}

export function generateRecoveryCode(): string {
  const raw = randomHex(4).toUpperCase();
  return `FOLIO-${raw.slice(0, 4)}-${raw.slice(4, 8)}`;
}

export function maskEmail(email?: string): string {
  if (!email) return "";
  const [user, domain] = email.split("@");
  if (!domain) return email;
  const vis = user.slice(0, Math.min(2, user.length));
  return `${vis}${"*".repeat(Math.max(2, user.length - vis.length))}@${domain}`;
}

export function buildRecoveryEmailUrls(input: {
  email: string;
  recoveryCode: string;
}): { gmailUrl: string; mailtoUrl: string } {
  const subject = `${APP_NAME} — Your App Lock Recovery Code`;
  const body = [
    `Keep this recovery code safe for ${APP_NAME}.`,
    "",
    `Recovery Code: ${input.recoveryCode}`,
    "",
    "If you ever forget your App Lock PIN, tap 'Forgot PIN? Reset via email' and enter this code to set a new PIN.",
  ].join("\n");

  const params = new URLSearchParams({
    view: "cm",
    fs: "1",
    to: input.email,
    su: subject,
    body,
    authuser: input.email,
  });

  return {
    gmailUrl: `https://mail.google.com/mail/?${params.toString()}`,
    mailtoUrl: `mailto:${encodeURIComponent(input.email)}?subject=${encodeURIComponent(
      subject,
    )}&body=${encodeURIComponent(body)}`,
  };
}

export function loadPinRecord(email?: string): PinRecord | null {
  if (typeof localStorage === "undefined") return null;
  const raw =
    localStorage.getItem(storageKey(email)) ||
    (email ? localStorage.getItem(storageKey(undefined)) : null);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as PinRecord;
    if (
      (parsed.length === 4 || parsed.length === 6) &&
      typeof parsed.hash === "string" &&
      typeof parsed.salt === "string"
    ) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export async function createPinRecord(input: {
  pin: string;
  length: PinLength;
  recoveryEmail?: string;
  recoveryCode?: string;
}): Promise<{ record: PinRecord; recoveryCode: string }> {
  if (!validatePinFormat(input.pin, input.length)) {
    throw Error(`Enter a valid ${input.length}-digit numeric PIN`);
  }
  const salt = randomHex(12);
  const hash = await sha256Hex(`${salt}:${input.pin}`);
  const code = input.recoveryCode || generateRecoveryCode();
  const recoveryHash = await sha256Hex(`${salt}:${code.trim().toUpperCase()}`);
  const record: PinRecord = {
    length: input.length,
    salt,
    hash,
    recoveryEmail: input.recoveryEmail?.trim().toLowerCase() || undefined,
    recoveryHash,
    updatedAt: new Date().toISOString(),
  };
  return { record, recoveryCode: code };
}

export async function savePinForScope(input: {
  email?: string;
  pin: string;
  length: PinLength;
  recoveryEmail?: string;
  recoveryCode?: string;
}): Promise<{ record: PinRecord; recoveryCode: string }> {
  const { record, recoveryCode } = await createPinRecord(input);
  if (typeof localStorage !== "undefined") {
    localStorage.setItem(storageKey(input.email), JSON.stringify(record));
  }
  return { record, recoveryCode };
}

export function persistPinRecord(record: PinRecord | null, email?: string): void {
  if (typeof localStorage === "undefined") return;
  if (record) {
    localStorage.setItem(storageKey(email), JSON.stringify(record));
  } else {
    localStorage.removeItem(storageKey(email));
    if (email) localStorage.removeItem(storageKey(undefined));
  }
}

export function clearPinForScope(email?: string) {
  persistPinRecord(null, email);
}

export async function verifyPinAgainstRecord(
  pin: string,
  record: PinRecord,
): Promise<boolean> {
  if (!validatePinFormat(pin, record.length)) return false;
  const candidate = await sha256Hex(`${record.salt}:${pin}`);
  return candidate === record.hash;
}

export async function verifyRecoveryCodeAgainstRecord(
  code: string,
  record: PinRecord,
): Promise<boolean> {
  if (!record.recoveryHash) return false;
  const candidate = await sha256Hex(
    `${record.salt}:${code.trim().toUpperCase()}`,
  );
  return candidate === record.recoveryHash;
}
