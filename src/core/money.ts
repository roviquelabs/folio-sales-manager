export function toMinor(input: string | number): number {
  const n = typeof input === "number" ? input : Number(String(input).trim() || "0");
  if (!Number.isFinite(n) || n < 0) throw Error("Enter a valid non-negative amount");
  const minor = Math.round(n * 100);
  if (!Number.isSafeInteger(minor)) throw Error("Amount out of safe range");
  return minor;
}

export function fromMinor(minor: number): string {
  return (minor / 100).toFixed(2);
}

export function formatMoney(minor: number, currency = "INR"): string {
  const locale = currency === "INR" ? "en-IN" : "en-US";
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(minor / 100);
}

function trimDecimals(n: number, maxDecimals = 2): string {
  return n.toFixed(maxDecimals).replace(/\.?0+$/, "");
}

/**
 * Formats large monetary values compactly in Indian notation (L = lakhs, Cr = crores)
 * for INR values >= ₹1,00,000. Below ₹1,00,000, returns the standard full formatted string.
 */
export function formatCompactMoney(
  minor: number,
  currency = "INR",
): { compact: string; full: string; isCompact: boolean } {
  const full = formatMoney(minor, currency);
  const amount = minor / 100;
  const abs = Math.abs(amount);
  const sign = amount < 0 ? "-" : "";

  if (currency === "INR") {
    if (abs >= 10_000_000) {
      return {
        compact: `${sign}₹${trimDecimals(abs / 10_000_000)}Cr`,
        full,
        isCompact: true,
      };
    }
    if (abs >= 100_000) {
      return {
        compact: `${sign}₹${trimDecimals(abs / 100_000)}L`,
        full,
        isCompact: true,
      };
    }
    return { compact: full, full, isCompact: false };
  }

  if (abs >= 1_000_000_000) {
    return {
      compact: `${sign}${trimDecimals(abs / 1_000_000_000)}B`,
      full,
      isCompact: true,
    };
  }
  if (abs >= 1_000_000) {
    return {
      compact: `${sign}${trimDecimals(abs / 1_000_000)}M`,
      full,
      isCompact: true,
    };
  }
  if (abs >= 100_000) {
    return {
      compact: `${sign}${trimDecimals(abs / 1_000, 1)}K`,
      full,
      isCompact: true,
    };
  }
  return { compact: full, full, isCompact: false };
}

/** Compact non-interactive axis tick formatter (e.g. ₹0, ₹50K, ₹1.2L, ₹3.5Cr). */
export function formatCompactAxisTick(minor: number, currency = "INR"): string {
  const amount = minor / 100;
  const abs = Math.abs(amount);
  const sign = amount < 0 ? "-" : "";
  const sym = currency === "INR" ? "₹" : "";
  if (abs === 0) return `${sym}0`;
  if (currency === "INR") {
    if (abs >= 10_000_000) return `${sign}${sym}${trimDecimals(abs / 10_000_000, 1)}Cr`;
    if (abs >= 100_000) return `${sign}${sym}${trimDecimals(abs / 100_000, 1)}L`;
    if (abs >= 1_000) return `${sign}${sym}${trimDecimals(abs / 1_000, 1)}K`;
    return `${sign}${sym}${Math.round(abs)}`;
  }
  if (abs >= 1_000_000) return `${sign}${trimDecimals(abs / 1_000_000, 1)}M`;
  if (abs >= 1_000) return `${sign}${trimDecimals(abs / 1_000, 1)}K`;
  return `${sign}${Math.round(abs)}`;
}

export function todayISO(d = new Date()): string {
  const yr = d.getFullYear();
  const mo = String(d.getMonth() + 1).padStart(2, "0");
  const dy = String(d.getDate()).padStart(2, "0");
  return `${yr}-${mo}-${dy}`;
}

export function newId(prefix = "id"): string {
  return `${prefix}_${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`;
}
