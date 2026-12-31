import { formatMoney, fromMinor } from "./money.ts";
import { normalizeWhatsAppDigits } from "./whatsapp.ts";
import { normalizeChannel, type LedgerBook } from "./types.ts";

export type DueReminderRow = {
  partyId?: string;
  customerName: string;
  phone?: string;
  dueMinor: number;
  oldestDate: string;
  ageDays: number;
  invoiceNumbers: string[];
};

export function computeDueReminders(
  book: LedgerBook,
  todayIso: string,
): DueReminderRow[] {
  const byKey = new Map<string, DueReminderRow>();
  const todayMs = Date.parse(todayIso);

  for (const t of book.transactions) {
    if (t.type !== "Sale" || t.status === "Returned") continue;
    const due = Math.max(0, t.totalMinor - t.paidMinor);
    if (due <= 0) continue;
    const key = t.partyId || t.partyName || t.id;
    const party = t.partyId ? book.parties.find((p) => p.id === t.partyId) : undefined;
    const existing = byKey.get(key);
    if (!existing) {
      const ageMs = Math.max(0, todayMs - Date.parse(t.date));
      byKey.set(key, {
        partyId: t.partyId,
        customerName: party?.name || t.partyName || "Customer",
        phone: party?.phone || t.partyPhone,
        dueMinor: due,
        oldestDate: t.date,
        ageDays: Math.floor(ageMs / (24 * 60 * 60 * 1000)),
        invoiceNumbers: [t.number],
      });
    } else {
      existing.dueMinor += due;
      if (t.date < existing.oldestDate) {
        existing.oldestDate = t.date;
        const ageMs = Math.max(0, todayMs - Date.parse(t.date));
        existing.ageDays = Math.floor(ageMs / (24 * 60 * 60 * 1000));
      }
      if (!existing.invoiceNumbers.includes(t.number)) {
        existing.invoiceNumbers.push(t.number);
      }
    }
  }

  return [...byKey.values()].sort(
    (a, b) => b.ageDays - a.ageDays || b.dueMinor - a.dueMinor,
  );
}

export function buildPaymentReminderUrl(
  phone: string,
  currency: string,
  message: string,
): string {
  const digits = normalizeWhatsAppDigits(phone, currency);
  if (!digits) throw Error("Enter a valid phone number");
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

export function defaultReminderMessage(
  businessName: string,
  row: DueReminderRow,
  currency: string,
): string {
  return `Hi ${row.customerName}, gentle reminder from ${businessName}: ${formatMoney(row.dueMinor, currency)} is pending (${row.invoiceNumbers.join(", ")}). Thank you!`;
}

function csvCell(v: unknown): string {
  const s = String(v ?? "");
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export type ExportKind = "sales" | "purchases" | "expenses" | "stock" | "customers";

export function buildCsvExport(
  book: LedgerBook,
  kind: ExportKind,
  fromDate = "0000",
  toDate = "9999",
): string {
  const inRange = (d: string) => d >= fromDate && d <= toDate;
  const rows: unknown[][] = [];

  if (kind === "sales") {
    rows.push(["Date", "Number", "Customer", "Channel", "Status", "Subtotal", "Tax", "Discount", "Total", "Paid", "Due", "Account"]);
    for (const t of book.transactions) {
      if ((t.type !== "Sale" && t.type !== "Order") || !inRange(t.date)) continue;
      rows.push([
        t.date,
        t.number,
        t.partyName || "Walk-in",
        normalizeChannel(t.channel),
        t.status,
        fromMinor(t.subtotalMinor),
        fromMinor(t.taxMinor),
        fromMinor(t.discountMinor),
        fromMinor(t.totalMinor),
        fromMinor(t.paidMinor),
        fromMinor(Math.max(0, t.totalMinor - t.paidMinor)),
        t.account,
      ]);
    }
  } else if (kind === "purchases") {
    rows.push(["Date", "Number", "Supplier", "Status", "Total", "Paid", "Due", "Account"]);
    for (const t of book.transactions) {
      if (t.type !== "Purchase" || !inRange(t.date)) continue;
      rows.push([
        t.date,
        t.number,
        t.partyName || "Supplier",
        t.status,
        fromMinor(t.totalMinor),
        fromMinor(t.paidMinor),
        fromMinor(Math.max(0, t.totalMinor - t.paidMinor)),
        t.account,
      ]);
    }
  } else if (kind === "expenses") {
    rows.push(["Date", "Number", "Category", "Amount", "Account", "Note"]);
    for (const t of book.transactions) {
      if (t.type !== "Expense" || !inRange(t.date)) continue;
      rows.push([t.date, t.number, t.category || "General", fromMinor(t.totalMinor), t.account, t.note || ""]);
    }
  } else if (kind === "stock") {
    rows.push(["Name", "Variant", "SKU", "Category", "Stock", "Min Stock", "Cost", "Price", "Tax %"]);
    for (const p of book.products) {
      rows.push([p.name, p.variant || "", p.sku, p.category, p.stock, p.minStock, fromMinor(p.costMinor), fromMinor(p.priceMinor), p.taxRate]);
    }
  } else if (kind === "customers") {
    rows.push(["Name", "Customer ID", "Phone", "Email", "Address"]);
    for (const p of book.parties) {
      if (p.kind !== "Customer" && p.kind !== "Both") continue;
      rows.push([p.name, p.customerCode || "", p.phone || "", p.email || "", p.address || ""]);
    }
  }

  return "\uFEFF" + rows.map((r) => r.map(csvCell).join(",")).join("\n");
}

export type GstRateRow = {
  month: string;
  taxRate: number;
  taxableMinor: number;
  taxMinor: number;
};

/**
 * Computes monthly taxable value and tax grouped by rate.
 * Does NOT invent GSTIN, HSN, CGST/SGST/IGST splits.
 */
export function computeGstSummary(book: LedgerBook, monthPrefix?: string): GstRateRow[] {
  if (!book.profile.taxEnabled) return [];
  const map = new Map<string, GstRateRow>();
  for (const t of book.transactions) {
    if (t.type !== "Sale" || t.status === "Returned") continue;
    const month = t.date.slice(0, 7);
    if (monthPrefix && month !== monthPrefix) continue;
    for (const l of t.lines) {
      const gross = Math.round(l.qty * l.unitPriceMinor);
      const net = Math.max(0, gross - l.discountMinor);
      const tax = Math.round((net * l.taxRate) / 100);
      const key = `${month}:${l.taxRate}`;
      const existing = map.get(key);
      if (!existing) {
        map.set(key, { month, taxRate: l.taxRate, taxableMinor: net, taxMinor: tax });
      } else {
        existing.taxableMinor += net;
        existing.taxMinor += tax;
      }
    }
  }
  return [...map.values()].sort(
    (a, b) => b.month.localeCompare(a.month) || a.taxRate - b.taxRate,
  );
}

export function computeDailyClosingExpected(
  book: LedgerBook,
  dateIso: string,
): { expectedCashMinor: number; expectedUpiMinor: number } {
  let cash = 0;
  let upi = 0;
  const byId = new Map(book.transactions.map((t) => [t.id, t]));
  const allocatedByTx = new Map<string, number>();

  for (const t of book.transactions) {
    if (t.type !== "Payment") continue;
    const kind = t.paymentKind || "Payment";
    if (kind === "Payment" || kind === "CreditApply") {
      const allocs = t.allocations?.length
        ? t.allocations
        : t.refTxId
          ? [{ txId: t.refTxId, amountMinor: t.paidMinor }]
          : [];
      for (const a of allocs) {
        allocatedByTx.set(a.txId, (allocatedByTx.get(a.txId) || 0) + a.amountMinor);
      }
    }
  }

  for (const t of book.transactions) {
    if (t.date !== dateIso) continue;
    let delta = 0;
    if (t.type === "Sale") {
      if (t.status === "Returned" && !t.returnSettlement) continue;
      const initial =
        t.initialPaidMinor !== undefined
          ? t.initialPaidMinor
          : Math.max(0, t.paidMinor - (allocatedByTx.get(t.id) || 0) - (t.creditAppliedMinor || 0));
      delta = initial - (t.courierCostMinor + t.commissionMinor + t.packagingCostMinor);
    } else if (t.type === "Purchase") {
      const initial =
        t.initialPaidMinor !== undefined
          ? t.initialPaidMinor
          : Math.max(0, t.paidMinor - (allocatedByTx.get(t.id) || 0));
      delta = -initial;
    } else if (t.type === "Expense") {
      delta = -t.paidMinor;
    } else if (t.type === "Payment") {
      const kind = t.paymentKind || "Payment";
      if (kind === "CreditApply") continue;
      if (kind === "Refund" || kind === "CreditRefund") {
        delta = -t.paidMinor;
      } else {
        const firstId = t.allocations?.[0]?.txId || t.refTxId;
        const ref = firstId ? byId.get(firstId) : undefined;
        delta = ref?.type === "Purchase" ? -t.paidMinor : t.paidMinor;
      }
    }

    if (t.account === "Cash") cash += delta;
    else if (t.account === "UPI") upi += delta;
  }

  return { expectedCashMinor: cash, expectedUpiMinor: upi };
}

export type ProductPerfRow = {
  productId: string;
  productName: string;
  qtySold: number;
  revenueMinor: number;
  profitMinor: number;
};

export function computeProductPerformance(book: LedgerBook): ProductPerfRow[] {
  const map = new Map<string, ProductPerfRow>();
  for (const p of book.products) {
    map.set(p.id, {
      productId: p.id,
      productName: p.variant ? `${p.name} · ${p.variant}` : p.name,
      qtySold: 0,
      revenueMinor: 0,
      profitMinor: 0,
    });
  }
  for (const t of book.transactions) {
    if (t.type !== "Sale" || t.status === "Returned") continue;
    for (const l of t.lines) {
      const rev = Math.max(0, Math.round(l.qty * l.unitPriceMinor) - l.discountMinor);
      const cost = Math.round(l.qty * l.unitCostMinor);
      const row = map.get(l.productId) || {
        productId: l.productId,
        productName: l.productName,
        qtySold: 0,
        revenueMinor: 0,
        profitMinor: 0,
      };
      row.qtySold += l.qty;
      row.revenueMinor += rev;
      row.profitMinor += rev - cost;
      map.set(l.productId, row);
    }
  }
  return [...map.values()].sort((a, b) => b.qtySold - a.qtySold || b.profitMinor - a.profitMinor);
}

export type RepeatCustomerRow = {
  partyId: string;
  name: string;
  orders: number;
  totalSpentMinor: number;
};

export function computeRepeatCustomers(book: LedgerBook): RepeatCustomerRow[] {
  const map = new Map<string, RepeatCustomerRow>();
  for (const t of book.transactions) {
    if (t.type !== "Sale" || t.status === "Returned" || !t.partyId) continue;
    const row = map.get(t.partyId) || {
      partyId: t.partyId,
      name: t.partyName || "Customer",
      orders: 0,
      totalSpentMinor: 0,
    };
    row.orders += 1;
    row.totalSpentMinor += t.totalMinor;
    map.set(t.partyId, row);
  }
  return [...map.values()]
    .filter((r) => r.orders >= 2)
    .sort((a, b) => b.orders - a.orders || b.totalSpentMinor - a.totalSpentMinor);
}
