import type { CustomerLedger } from "./ledger.ts";

/**
 * Returns only customers with a strictly positive outstanding balance,
 * sorted highest due first so urgent receivables appear at the top.
 */
export function filterOutstandingReceivables(
  ledgers: readonly CustomerLedger[],
): CustomerLedger[] {
  return ledgers
    .filter((c) => c.balanceDueMinor > 0)
    .slice()
    .sort(
      (a, b) =>
        b.balanceDueMinor - a.balanceDueMinor ||
        a.name.localeCompare(b.name),
    );
}

/**
 * Maps a pointer X coordinate to the dock destination whose horizontal bounds
 * contain it. Returns null when the pointer leaves the dock bar.
 */
export function resolveDockTabFromPoint<T extends string>(
  clientX: number,
  clientY: number,
  items: readonly { id: T; left: number; right: number; top: number; bottom: number }[],
  verticalTolerance = 28,
): T | null {
  for (const item of items) {
    if (
      clientX >= item.left &&
      clientX <= item.right &&
      clientY >= item.top - verticalTolerance &&
      clientY <= item.bottom + verticalTolerance
    ) {
      return item.id;
    }
  }
  return null;
}

/**
 * Honest, platform-accurate status copy for WhatsApp invoice PDF sharing.
 * Never claims direct-to-number delivery when the platform uses a share sheet
 * or file download.
 */
export function getWhatsAppPdfShareMessage(
  result: "shared" | "downloaded" | "cancelled",
  recipientPhone?: string,
): { text: string; tone: "info" | "warn" | "ok" } {
  const cleanPhone = (recipientPhone || "").trim();
  if (result === "cancelled") {
    return { text: "Share cancelled. PDF was not sent.", tone: "info" };
  }
  if (result === "shared") {
    return {
      text: cleanPhone
        ? `PDF opened in share sheet. Select WhatsApp and send to ${cleanPhone}.`
        : "PDF opened in share sheet. Select WhatsApp and choose the recipient.",
      tone: "ok",
    };
  }
  return {
    text: cleanPhone
      ? `PDF downloaded. Direct auto-attach is unsupported here — attach the downloaded PDF in WhatsApp to ${cleanPhone}.`
      : "PDF downloaded. Direct auto-attach is unsupported here — attach the downloaded PDF in WhatsApp.",
    tone: "warn",
  };
}
