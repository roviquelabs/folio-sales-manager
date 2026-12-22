import { formatMoney } from "./money.ts";
import type { BusinessProfile, Transaction } from "./types.ts";

export function normalizeWhatsAppDigits(
  rawPhone: string,
  currency = "INR",
): string {
  const digits = rawPhone.replace(/\D+/g, "").replace(/^0+/, "");
  if (digits.length < 8) return "";
  if (digits.length === 10 && currency === "INR") {
    return "91" + digits;
  }
  return digits;
}

export function buildWhatsAppInvoiceMessage(
  profile: BusinessProfile,
  tx: Transaction,
): string {
  const ccy = profile.currency || "INR";
  const docTitle = tx.type === "Order" ? "Order" : "Invoice";
  const lines: string[] = [
    `*${profile.name}*`,
    `*${docTitle} ${tx.number}* · ${tx.date}`,
  ];

  if (tx.partyName && tx.partyName !== "Walk-in") {
    lines.push(`Customer: ${tx.partyName}`);
  }
  if (tx.channel) {
    lines.push(
      `Channel: ${tx.channel}${tx.orderRef ? ` (#${tx.orderRef})` : ""}`,
    );
  }

  if (tx.lines.length) {
    lines.push("", "*Items:*");
    for (const l of tx.lines) {
      const amt = Math.max(
        0,
        Math.round(l.qty * l.unitPriceMinor) - l.discountMinor,
      );
      const discNote =
        l.discountMinor > 0
          ? ` (disc -${formatMoney(l.discountMinor, ccy)})`
          : "";
      lines.push(
        `• ${l.productName} × ${l.qty} — ${formatMoney(amt, ccy)}${discNote}`,
      );
    }
  }

  lines.push("");
  if (tx.taxMinor > 0) {
    lines.push(`Tax: ${formatMoney(tx.taxMinor, ccy)}`);
  }
  if (tx.shippingChargedMinor > 0) {
    lines.push(`Shipping: ${formatMoney(tx.shippingChargedMinor, ccy)}`);
  }
  if (tx.discountMinor > 0) {
    lines.push(`Discount: -${formatMoney(tx.discountMinor, ccy)}`);
  }
  lines.push(`*Total: ${formatMoney(tx.totalMinor, ccy)}* (${tx.status})`);

  const due = Math.max(0, tx.totalMinor - tx.paidMinor);
  if (due > 0 && tx.type === "Sale" && tx.status !== "Returned") {
    lines.push(`Balance due: ${formatMoney(due, ccy)}`);
  }

  lines.push("", "Thank you for your business!");
  return lines.join("\n");
}

export function buildWhatsAppInvoiceUrl(
  profile: BusinessProfile,
  tx: Transaction,
  phone: string,
): string {
  const digits = normalizeWhatsAppDigits(phone, profile.currency);
  if (!digits) throw Error("Enter a valid customer WhatsApp phone number");
  const text = buildWhatsAppInvoiceMessage(profile, tx);
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}
