import type { CustomerLedger } from "./ledger.ts";
import type { LedgerBook, Transaction } from "./types.ts";

export type CustomerSegment = "VIP" | "Regular" | "New" | "Inactive";
export type CustomerFilter = "All" | CustomerSegment | "Due";
export type CustomerSort =
  | "highest_spend"
  | "most_frequent"
  | "highest_due"
  | "recent"
  | "oldest"
  | "name_asc"
  | "name_desc";

const customerCollator = new Intl.Collator(undefined, {
  sensitivity: "base",
  numeric: true,
});

export type CustomerTimelineEvent = {
  id: string;
  date: string;
  kind: "sale" | "payment" | "return" | "refund";
  number: string;
  label: string;
  amountMinor: number;
  status: string;
  tx: Transaction;
};

export type CustomerCrmSummary = {
  key: string;
  segment: CustomerSegment;
  hasDue: boolean;
  avgOrderValueMinor: number;
  firstSaleDate: string | null;
  lastSaleDate: string | null;
  daysSinceLastSale: number | null;
  purchaseFrequencyDays: number | null;
  timeline: CustomerTimelineEvent[];
};

const DAY_MS = 24 * 60 * 60 * 1000;

function parseDateMs(iso: string): number {
  const ms = Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);
  return Number.isFinite(ms) ? ms : 0;
}

function daysBetween(olderIso: string, newerIso: string): number {
  return Math.max(0, Math.floor((parseDateMs(newerIso) - parseDateMs(olderIso)) / DAY_MS));
}

export function buildCustomerCallUrl(phone?: string): string | null {
  const cleaned = String(phone || "").replace(/[^\d+]/g, "");
  if (cleaned.replace(/\D/g, "").length < 7) return null;
  return `tel:${cleaned}`;
}

export function computeCustomerCrm(
  book: LedgerBook,
  ledger: CustomerLedger,
  options: { todayIso?: string; inactiveDays?: number; vipSpendMinor?: number; vipMinOrders?: number } = {},
): CustomerCrmSummary {
  const todayIso = (options.todayIso || new Date().toISOString().slice(0, 10)).slice(0, 10);
  const inactiveDays = Math.max(1, options.inactiveDays ?? 30);
  const vipMinOrders = Math.max(2, options.vipMinOrders ?? 4);
  const vipSpendMinor = options.vipSpendMinor ?? 500_000; // ₹5,000 default threshold when active

  const activeSales = ledger.orders
    .filter((o) => o.type === "Sale" && o.status !== "Returned")
    .sort((a, b) => a.date.localeCompare(b.date));

  const firstSaleDate = activeSales.length ? activeSales[0].date : null;
  const lastSaleDate = activeSales.length ? activeSales[activeSales.length - 1].date : null;
  const daysSinceLastSale = lastSaleDate ? daysBetween(lastSaleDate, todayIso) : null;

  let purchaseFrequencyDays: number | null = null;
  if (activeSales.length >= 2 && firstSaleDate && lastSaleDate) {
    const spanDays = Math.max(1, daysBetween(firstSaleDate, lastSaleDate));
    purchaseFrequencyDays = Math.max(1, Math.round(spanDays / (activeSales.length - 1)));
  }

  const avgOrderValueMinor =
    activeSales.length > 0
      ? Math.round(ledger.totalBilledMinor / activeSales.length)
      : 0;

  let segment: CustomerSegment = "New";
  if (daysSinceLastSale !== null && daysSinceLastSale >= inactiveDays) {
    segment = "Inactive";
  } else if (
    activeSales.length >= vipMinOrders ||
    (activeSales.length >= 2 && ledger.totalBilledMinor >= vipSpendMinor)
  ) {
    segment = "VIP";
  } else if (activeSales.length >= 2) {
    segment = "Regular";
  }

  const saleIds = new Set(ledger.orders.map((o) => o.id));
  const timeline: CustomerTimelineEvent[] = [];

  for (const o of ledger.orders) {
    if (o.type === "Sale" && o.status === "Returned") {
      timeline.push({
        id: o.id,
        date: o.date,
        kind: "return",
        number: o.number,
        label: o.returnSettlement?.mode === "credit" ? "Returned (store credit)" : "Returned sale",
        amountMinor: o.totalMinor,
        status: o.status,
        tx: o,
      });
    } else if (o.type === "Sale") {
      timeline.push({
        id: o.id,
        date: o.date,
        kind: "sale",
        number: o.number,
        label: `Sale · ${o.channel || "In store"}`,
        amountMinor: o.totalMinor,
        status: o.status,
        tx: o,
      });
    }
  }

  for (const t of book.transactions) {
    if (t.type !== "Payment") continue;
    const matchesParty = Boolean(ledger.partyId && t.partyId === ledger.partyId);
    const matchesAlloc = Boolean(
      (t.refTxId && saleIds.has(t.refTxId)) ||
        t.allocations?.some((a) => saleIds.has(a.txId)),
    );
    if (!matchesParty && !matchesAlloc) continue;
    const pKind = t.paymentKind || "Payment";
    const isRefund = pKind === "Refund" || pKind === "CreditRefund";
    timeline.push({
      id: t.id,
      date: t.date,
      kind: isRefund ? "refund" : "payment",
      number: t.number,
      label:
        pKind === "CreditApply"
          ? "Store credit applied"
          : isRefund
            ? `Refund (${t.account})`
            : `Payment received (${t.account})`,
      amountMinor: t.paidMinor,
      status: isRefund ? "Refunded" : "Received",
      tx: t,
    });
  }

  timeline.sort(
    (a, b) =>
      b.date.localeCompare(a.date) ||
      b.tx.createdAt.localeCompare(a.tx.createdAt),
  );

  return {
    key: ledger.key,
    segment,
    hasDue: ledger.balanceDueMinor > 0,
    avgOrderValueMinor,
    firstSaleDate,
    lastSaleDate,
    daysSinceLastSale,
    purchaseFrequencyDays,
    timeline,
  };
}

export function sortAndFilterCustomers(
  ledgers: CustomerLedger[],
  crmMap: Map<string, CustomerCrmSummary>,
  filter: CustomerFilter,
  sort: CustomerSort,
): CustomerLedger[] {
  const filtered = ledgers.filter((c) => {
    const crm = crmMap.get(c.key);
    if (filter === "All") return true;
    if (filter === "Due") return c.balanceDueMinor > 0;
    return crm?.segment === filter;
  });

  return [...filtered].sort((a, b) => {
    const ca = crmMap.get(a.key);
    const cb = crmMap.get(b.key);
    if (sort === "name_asc") {
      const na = String(a.name || "").trim();
      const nb = String(b.name || "").trim();
      if (!na && !nb) return 0;
      if (!na) return 1;
      if (!nb) return -1;
      return customerCollator.compare(na, nb) || b.totalBilledMinor - a.totalBilledMinor;
    }
    if (sort === "name_desc") {
      const na = String(a.name || "").trim();
      const nb = String(b.name || "").trim();
      if (!na && !nb) return 0;
      if (!na) return 1;
      if (!nb) return -1;
      return customerCollator.compare(nb, na) || b.totalBilledMinor - a.totalBilledMinor;
    }
    if (sort === "oldest") {
      return String(ca?.firstSaleDate || "9999-99-99").localeCompare(String(cb?.firstSaleDate || "9999-99-99"));
    }
    if (sort === "most_frequent") return b.orderCount - a.orderCount || b.totalBilledMinor - a.totalBilledMinor;
    if (sort === "highest_due") return b.balanceDueMinor - a.balanceDueMinor || b.totalBilledMinor - a.totalBilledMinor;
    if (sort === "recent") return String(cb?.lastSaleDate || "").localeCompare(String(ca?.lastSaleDate || ""));
    return b.totalBilledMinor - a.totalBilledMinor || b.orderCount - a.orderCount;
  });
}
