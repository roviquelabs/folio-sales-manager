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

export function todayISO(d = new Date()): string {
  const yr = d.getFullYear();
  const mo = String(d.getMonth() + 1).padStart(2, "0");
  const dy = String(d.getDate()).padStart(2, "0");
  return `${yr}-${mo}-${dy}`;
}

export function newId(prefix = "id"): string {
  return `${prefix}_${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`;
}
