import { formatMoney } from "./money.ts";
import type { LedgerBook } from "./types.ts";

export type InsightsRange = "7d" | "30d" | "90d" | "all";

export type InsightAlertSeverity = "warn" | "info" | "good";

export type BusinessAlert = {
  id: string;
  severity: InsightAlertSeverity;
  title: string;
  detail: string;
};

export type InsightProductRow = {
  productId: string;
  productName: string;
  qtySold: number;
  revenueMinor: number;
  costMinor: number;
  profitMinor: number;
  marginPct: number | null;
  prevRevenueMinor: number;
  changePct: number | null;
  stock: number;
  minStock: number;
  trackStock: boolean;
};

export type InsightCustomerRow = {
  partyId: string;
  name: string;
  orders: number;
  revenueMinor: number;
  outstandingMinor: number;
  lastSaleDate: string;
  daysSinceLastSale: number;
};

export type InsightsTrendPoint = {
  label: string;
  revenueMinor: number;
  expenseMinor: number;
  profitMinor: number;
};

export type BusinessInsights = {
  range: InsightsRange;
  todayRevenueMinor: number;
  weekRevenueMinor: number;
  monthRevenueMinor: number;
  revenueMinor: number;
  prevRevenueMinor: number;
  salesGrowthPct: number | null;
  cogsMinor: number;
  expensesMinor: number;
  prevExpensesMinor: number;
  grossProfitMinor: number;
  netProfitMinor: number;
  grossMarginPct: number | null;
  netMarginPct: number | null;
  orderCount: number;
  avgOrderValueMinor: number;
  totalOutstandingMinor: number;
  outstandingCustomerCount: number;
  topProducts: InsightProductRow[];
  slowMovingProducts: InsightProductRow[];
  lowStockProducts: InsightProductRow[];
  topCustomers: InsightCustomerRow[];
  inactiveCustomers: InsightCustomerRow[];
  trend: InsightsTrendPoint[];
  alerts: BusinessAlert[];
  recommendations: string[];
};

const DAY_MS = 24 * 60 * 60 * 1000;

function parseDateMs(iso: string): number {
  const ms = Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);
  return Number.isFinite(ms) ? ms : 0;
}

function isoDaysAgo(todayIso: string, days: number): string {
  const base = parseDateMs(todayIso);
  return new Date(base - days * DAY_MS).toISOString().slice(0, 10);
}

function pctChange(curr: number, prev: number): number | null {
  if (prev <= 0) return null;
  return Math.round(((curr - prev) / prev) * 100);
}

function daysBetween(olderIso: string, newerIso: string): number {
  const diff = parseDateMs(newerIso) - parseDateMs(olderIso);
  return Math.max(0, Math.floor(diff / DAY_MS));
}

export function computeBusinessInsights(
  book: LedgerBook,
  options: { range?: InsightsRange; todayIso?: string } = {},
): BusinessInsights {
  const range = options.range || "30d";
  const todayIso = (options.todayIso || new Date().toISOString().slice(0, 10)).slice(0, 10);
  const ccy = book.profile.currency;

  const weekStart = isoDaysAgo(todayIso, 6);
  const monthStart = isoDaysAgo(todayIso, 29);

  const windowDays = range === "7d" ? 7 : range === "30d" ? 30 : range === "90d" ? 90 : null;
  const currStart = windowDays ? isoDaysAgo(todayIso, windowDays - 1) : "0000-00-00";
  const prevEnd = windowDays ? isoDaysAgo(todayIso, windowDays) : "";
  const prevStart = windowDays ? isoDaysAgo(todayIso, windowDays * 2 - 1) : "";

  const inCurr = (d: string) => d >= currStart && d <= todayIso;
  const inPrev = (d: string) => Boolean(windowDays && d >= prevStart && d <= prevEnd);

  let todayRevenueMinor = 0;
  let weekRevenueMinor = 0;
  let monthRevenueMinor = 0;

  let revenueMinor = 0;
  let prevRevenueMinor = 0;
  let cogsMinor = 0;
  let expensesMinor = 0;
  let prevExpensesMinor = 0;
  let orderCount = 0;
  let totalOutstandingMinor = 0;

  const outstandingParties = new Set<string>();
  const productMap = new Map<string, InsightProductRow>();

  for (const p of book.products) {
    productMap.set(p.id, {
      productId: p.id,
      productName: p.variant ? `${p.name} · ${p.variant}` : p.name,
      qtySold: 0,
      revenueMinor: 0,
      costMinor: 0,
      profitMinor: 0,
      marginPct: null,
      prevRevenueMinor: 0,
      changePct: null,
      stock: p.stock,
      minStock: p.minStock,
      trackStock: p.trackStock !== false,
    });
  }

  const customerMap = new Map<string, InsightCustomerRow>();
  const partyById = new Map(book.parties.map((p) => [p.id, p]));

  // Trend buckets (6 evenly sized buckets inside window, or by month for "all")
  const trendMap = new Map<string, InsightsTrendPoint>();
  const monthKey = (d: string) => d.slice(0, 7);

  for (const t of book.transactions) {
    if (t.type === "Expense") {
      if (inCurr(t.date)) {
        expensesMinor += t.totalMinor;
        const bk = range === "all" ? monthKey(t.date) : t.date;
        const pt = trendMap.get(bk) || { label: bk, revenueMinor: 0, expenseMinor: 0, profitMinor: 0 };
        pt.expenseMinor += t.totalMinor;
        pt.profitMinor -= t.totalMinor;
        trendMap.set(bk, pt);
      } else if (inPrev(t.date)) {
        prevExpensesMinor += t.totalMinor;
      }
      continue;
    }

    if (t.type !== "Sale" || t.status === "Returned") continue;

    // Daily / weekly / monthly snapshots
    if (t.date === todayIso) todayRevenueMinor += t.totalMinor;
    if (t.date >= weekStart && t.date <= todayIso) weekRevenueMinor += t.totalMinor;
    if (t.date >= monthStart && t.date <= todayIso) monthRevenueMinor += t.totalMinor;

    // Outstanding across all active sales (matches ledger receivables)
    const due = Math.max(0, t.totalMinor - t.paidMinor);
    if (due > 0) {
      totalOutstandingMinor += due;
      outstandingParties.add(t.partyId || t.partyName || t.id);
    }

    // Customer performance across all history
    if (t.partyId) {
      const party = partyById.get(t.partyId);
      const existing = customerMap.get(t.partyId) || {
        partyId: t.partyId,
        name: party?.name || t.partyName || "Customer",
        orders: 0,
        revenueMinor: 0,
        outstandingMinor: 0,
        lastSaleDate: t.date,
        daysSinceLastSale: daysBetween(t.date, todayIso),
      };
      existing.orders += 1;
      existing.revenueMinor += t.totalMinor;
      existing.outstandingMinor += due;
      if (t.date > existing.lastSaleDate) {
        existing.lastSaleDate = t.date;
        existing.daysSinceLastSale = daysBetween(t.date, todayIso);
      }
      customerMap.set(t.partyId, existing);
    }

    const currMatch = inCurr(t.date);
    const prevMatch = inPrev(t.date);

    if (currMatch) {
      revenueMinor += t.totalMinor;
      cogsMinor += t.cogsMinor;
      orderCount += 1;

      const bk = range === "all" ? monthKey(t.date) : t.date;
      const pt = trendMap.get(bk) || { label: bk, revenueMinor: 0, expenseMinor: 0, profitMinor: 0 };
      pt.revenueMinor += t.totalMinor;
      pt.profitMinor += t.totalMinor - t.cogsMinor - t.courierCostMinor - t.commissionMinor - t.packagingCostMinor;
      trendMap.set(bk, pt);
    } else if (prevMatch) {
      prevRevenueMinor += t.totalMinor;
    }

    for (const l of t.lines) {
      const lineRev = Math.max(0, Math.round(l.qty * l.unitPriceMinor) - l.discountMinor);
      const lineCost = Math.round(l.qty * l.unitCostMinor);
      const row = productMap.get(l.productId) || {
        productId: l.productId,
        productName: l.productName,
        qtySold: 0,
        revenueMinor: 0,
        costMinor: 0,
        profitMinor: 0,
        marginPct: null,
        prevRevenueMinor: 0,
        changePct: null,
        stock: 0,
        minStock: 0,
        trackStock: false,
      };
      if (currMatch) {
        row.qtySold += l.qty;
        row.revenueMinor += lineRev;
        row.costMinor += lineCost;
        row.profitMinor += lineRev - lineCost;
      } else if (prevMatch) {
        row.prevRevenueMinor += lineRev;
      }
      productMap.set(l.productId, row);
    }
  }

  const allProducts = [...productMap.values()].map((r) => ({
    ...r,
    marginPct: r.revenueMinor > 0 ? Math.round((r.profitMinor / r.revenueMinor) * 100) : null,
    changePct: pctChange(r.revenueMinor, r.prevRevenueMinor),
  }));

  const topProducts = [...allProducts]
    .filter((r) => r.revenueMinor > 0)
    .sort((a, b) => b.revenueMinor - a.revenueMinor || b.qtySold - a.qtySold);

  const slowMovingProducts = [...allProducts]
    .filter((r) => r.trackStock && r.stock > 0 && r.qtySold === 0)
    .sort((a, b) => b.stock - a.stock);

  const lowStockProducts = [...allProducts]
    .filter((r) => r.trackStock && r.stock <= r.minStock)
    .sort((a, b) => a.stock - b.stock);

  const allCustomers = [...customerMap.values()];
  const topCustomers = [...allCustomers].sort(
    (a, b) => b.revenueMinor - a.revenueMinor || b.orders - a.orders,
  );
  const inactiveCustomers = [...allCustomers]
    .filter((c) => c.daysSinceLastSale >= 30)
    .sort((a, b) => b.daysSinceLastSale - a.daysSinceLastSale);

  const grossProfitMinor = revenueMinor - cogsMinor;
  const netProfitMinor = grossProfitMinor - expensesMinor;
  const grossMarginPct =
    revenueMinor > 0 ? Math.round((grossProfitMinor / revenueMinor) * 100) : null;
  const netMarginPct =
    revenueMinor > 0 ? Math.round((netProfitMinor / revenueMinor) * 100) : null;
  const avgOrderValueMinor =
    orderCount > 0 ? Math.round(revenueMinor / orderCount) : 0;
  const salesGrowthPct = pctChange(revenueMinor, prevRevenueMinor);

  const trend = [...trendMap.values()]
    .sort((a, b) => a.label.localeCompare(b.label))
    .slice(-12);

  // Intelligent alerts based strictly on real numbers
  const alerts: BusinessAlert[] = [];
  const recommendations: string[] = [];

  if (salesGrowthPct !== null && salesGrowthPct <= -15) {
    alerts.push({
      id: "sales-decline",
      severity: "warn",
      title: `Sales down ${Math.abs(salesGrowthPct)}% vs previous period`,
      detail: `${formatMoney(revenueMinor, ccy)} now vs ${formatMoney(prevRevenueMinor, ccy)} previously.`,
    });
    recommendations.push(
      `Sales declined ${Math.abs(salesGrowthPct)}% compared with the previous period.`,
    );
  } else if (salesGrowthPct !== null && salesGrowthPct >= 15) {
    alerts.push({
      id: "sales-growth",
      severity: "good",
      title: `Sales up ${salesGrowthPct}% vs previous period`,
      detail: `${formatMoney(revenueMinor, ccy)} now vs ${formatMoney(prevRevenueMinor, ccy)} previously.`,
    });
  }

  for (const p of allProducts) {
    if (p.prevRevenueMinor > 0 && p.changePct !== null && p.changePct <= -25) {
      alerts.push({
        id: `prod-decline-${p.productId}`,
        severity: "warn",
        title: `${p.productName} sales fell ${Math.abs(p.changePct)}%`,
        detail: `${formatMoney(p.revenueMinor, ccy)} vs ${formatMoney(p.prevRevenueMinor, ccy)} previously.`,
      });
      recommendations.push(
        `${p.productName} generated ${Math.abs(p.changePct)}% less revenue this period.`,
      );
      if (recommendations.length >= 6) break;
    }
  }

  if (lowStockProducts.length > 0) {
    alerts.push({
      id: "low-stock",
      severity: "warn",
      title: `${lowStockProducts.length} item${lowStockProducts.length === 1 ? "" : "s"} running low on stock`,
      detail: lowStockProducts
        .slice(0, 3)
        .map((p) => `${p.productName} (${p.stock})`)
        .join(", "),
    });
    recommendations.push(
      `${lowStockProducts.length} item${lowStockProducts.length === 1 ? " is" : "s are"} at or below the low-stock alert limit.`,
    );
  }

  if (totalOutstandingMinor > 0) {
    alerts.push({
      id: "overdue-dues",
      severity: "warn",
      title: `${outstandingParties.size} customer${outstandingParties.size === 1 ? "" : "s"} have pending payments`,
      detail: `${formatMoney(totalOutstandingMinor, ccy)} total receivable.`,
    });
    recommendations.push(
      `${outstandingParties.size} customer${outstandingParties.size === 1 ? "" : "s"} have outstanding payments totaling ${formatMoney(totalOutstandingMinor, ccy)}.`,
    );
  }

  if (prevExpensesMinor > 0 && expensesMinor >= Math.round(prevExpensesMinor * 1.3)) {
    const expPct = pctChange(expensesMinor, prevExpensesMinor) ?? 0;
    alerts.push({
      id: "high-expenses",
      severity: "warn",
      title: `Expenses up ${expPct}% vs previous period`,
      detail: `${formatMoney(expensesMinor, ccy)} vs ${formatMoney(prevExpensesMinor, ccy)} previously.`,
    });
  }

  const lowMarginProducts = topProducts.filter(
    (p) => p.marginPct !== null && p.marginPct < 15,
  );
  if (lowMarginProducts.length > 0) {
    alerts.push({
      id: "low-margin",
      severity: "info",
      title: `${lowMarginProducts.length} item${lowMarginProducts.length === 1 ? "" : "s"} have under 15% margin`,
      detail: lowMarginProducts
        .slice(0, 3)
        .map((p) => `${p.productName} (${p.marginPct}%)`)
        .join(", "),
    });
  }

  if (inactiveCustomers.length > 0) {
    alerts.push({
      id: "inactive-customers",
      severity: "info",
      title: `${inactiveCustomers.length} customer${inactiveCustomers.length === 1 ? "" : "s"} haven't bought in 30+ days`,
      detail: inactiveCustomers
        .slice(0, 3)
        .map((c) => `${c.name} (${c.daysSinceLastSale}d)`)
        .join(", "),
    });
  }

  const highestMargin = [...topProducts]
    .filter((p) => p.marginPct !== null)
    .sort((a, b) => (b.marginPct || 0) - (a.marginPct || 0))[0];
  if (highestMargin) {
    recommendations.push(
      `${highestMargin.productName} has the highest gross profit margin (${highestMargin.marginPct}%).`,
    );
  }

  if (slowMovingProducts.length > 0) {
    recommendations.push(
      `${slowMovingProducts.length} stocked item${slowMovingProducts.length === 1 ? "" : "s"} had zero sales in this period.`,
    );
  }

  return {
    range,
    todayRevenueMinor,
    weekRevenueMinor,
    monthRevenueMinor,
    revenueMinor,
    prevRevenueMinor,
    salesGrowthPct,
    cogsMinor,
    expensesMinor,
    prevExpensesMinor,
    grossProfitMinor,
    netProfitMinor,
    grossMarginPct,
    netMarginPct,
    orderCount,
    avgOrderValueMinor,
    totalOutstandingMinor,
    outstandingCustomerCount: outstandingParties.size,
    topProducts,
    slowMovingProducts,
    lowStockProducts,
    topCustomers,
    inactiveCustomers,
    trend,
    alerts,
    recommendations,
  };
}
