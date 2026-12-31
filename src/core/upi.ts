import QRCode from "qrcode";
import type { BusinessProfile, LedgerBook, Transaction } from "./types.ts";

const UPI_ID_RE = /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z0-9.-]{2,64}$/;

export function isValidUpiId(upiId?: string): boolean {
  const clean = String(upiId || "").trim();
  if (!clean) return false;
  return UPI_ID_RE.test(clean);
}

/**
 * Formats integer minor units (paise) into an exact decimal INR string
 * without floating-point arithmetic.
 * e.g. 250000 -> "2500.00", 5005 -> "50.05", 0 -> "0.00"
 */
export function formatUpiAmountFromMinor(amountMinor: number): string {
  const safe = Math.max(0, Math.round(amountMinor));
  const whole = Math.floor(safe / 100);
  const paise = String(safe % 100).padStart(2, "0");
  return `${whole}.${paise}`;
}

export function buildUpiPaymentUri(options: {
  upiId: string;
  payeeName: string;
  amountMinor: number;
  invoiceRef: string;
}): string | null {
  const pa = String(options.upiId || "").trim();
  if (!isValidUpiId(pa)) return null;
  if (!Number.isFinite(options.amountMinor) || options.amountMinor <= 0) {
    return null;
  }
  const pn = String(options.payeeName || "Business").trim().slice(0, 80);
  const am = formatUpiAmountFromMinor(options.amountMinor);
  const tn = String(options.invoiceRef || "Invoice").trim().slice(0, 80);

  // Use explicit encodeURIComponent for strict RFC 3986 encoding (spaces as %20, not +)
  return (
    `upi://pay?pa=${encodeURIComponent(pa)}` +
    `&pn=${encodeURIComponent(pn)}` +
    `&am=${encodeURIComponent(am)}` +
    `&cu=INR` +
    `&tn=${encodeURIComponent(tn)}`
  );
}

export function isCurrencyUpiCompatible(currency?: string): boolean {
  return String(currency || "INR").trim().toUpperCase() === "INR";
}

export function getInvoiceUpiUri(
  profile: BusinessProfile,
  tx: Transaction,
): string | null {
  if (!profile.upiQrEnabled) return null;
  if (!isCurrencyUpiCompatible(profile.currency)) return null;
  if (tx.type !== "Sale" || tx.status === "Returned") return null;
  const dueMinor = Math.max(0, tx.totalMinor - tx.paidMinor);
  if (dueMinor <= 0) return null;
  if (!isValidUpiId(profile.upiId)) return null;

  return buildUpiPaymentUri({
    upiId: profile.upiId!.trim(),
    payeeName: profile.upiPayeeName?.trim() || profile.name,
    amountMinor: dueMinor,
    invoiceRef: tx.number,
  });
}

export async function generateUpiQrDataUrl(uri: string): Promise<string> {
  if (!uri || !uri.startsWith("upi://pay?")) {
    throw new Error("Invalid UPI payment URI");
  }
  return QRCode.toDataURL(uri, {
    errorCorrectionLevel: "M",
    margin: 1,
    width: 220,
    color: {
      dark: "#000000",
      light: "#FFFFFF",
    },
  });
}

/**
 * Checks whether a UTR / transaction reference already exists in the book's
 * recorded payments or transaction notes to prevent accidental duplicate recording.
 */
export function hasDuplicateUtr(book: LedgerBook, utr: string): boolean {
  const clean = String(utr || "").trim().toLowerCase();
  if (!clean) return false;
  for (const tx of book.transactions || []) {
    if (String(tx.orderRef || "").trim().toLowerCase() === clean) return true;
    const note = String(tx.note || "").toLowerCase();
    if (note.includes(`utr:${clean}`) || note.includes(`utr ${clean}`)) return true;
  }
  return false;
}
