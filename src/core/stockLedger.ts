import type { LedgerBook } from "./types.ts";

export type StockMovementKind =
  | "purchase"
  | "purchase_return"
  | "sale"
  | "return"
  | "opening"
  | "adjustment";

export type StockMovementRow = {
  id: string;
  date: string;
  timestamp: string;
  productId: string;
  productName: string;
  variant?: string;
  sku?: string;
  previousQty: number;
  qtyChange: number;
  newQty: number;
  kind: StockMovementKind;
  reason: string;
  reference: string;
  transactionId?: string;
  /** Actual user label when recorded; otherwise undefined (never invented). */
  recordedBy?: string;
};

/**
 * Builds a chronological, traceable stock movement ledger directly from
 * authoritative transactions, purchase order deliveries/returns, and manual
 * stock adjustments. Computes previousQty and newQty forward from the derived
 * opening stock so balances reconcile cleanly with current product stock.
 */
export function buildStockMovements(book: LedgerBook): StockMovementRow[] {
  const byProd = new Map(book.products.map((p) => [p.id, p]));
  type RawEvent = Omit<StockMovementRow, "previousQty" | "newQty">;
  const raw: RawEvent[] = [];

  for (const tx of book.transactions) {
    if (!tx.lines?.length) continue;
    for (let i = 0; i < tx.lines.length; i += 1) {
      const line = tx.lines[i];
      if (!line.productId || !line.qty) continue;
      const prod = byProd.get(line.productId);
      const isReturn = tx.status === "Returned";

      if (tx.type === "Purchase") {
        raw.push({
          id: `${tx.id}_${i}_in`,
          date: tx.date,
          timestamp: tx.createdAt,
          productId: line.productId,
          productName: prod?.name || line.productName,
          variant: prod?.variant,
          sku: prod?.sku,
          qtyChange: Math.abs(line.qty),
          kind: "purchase",
          reason: tx.partyName ? `Purchase from ${tx.partyName}` : "Purchase received",
          reference: tx.number,
          transactionId: tx.id,
        });
      } else if (tx.type === "Sale") {
        raw.push({
          id: `${tx.id}_${i}_out`,
          date: tx.date,
          timestamp: tx.createdAt,
          productId: line.productId,
          productName: prod?.name || line.productName,
          variant: prod?.variant,
          sku: prod?.sku,
          qtyChange: -Math.abs(line.qty),
          kind: "sale",
          reason: tx.partyName ? `Sold to ${tx.partyName}` : "Sale",
          reference: tx.number,
          transactionId: tx.id,
        });
        if (isReturn) {
          raw.push({
            id: `${tx.id}_${i}_ret`,
            date: tx.date,
            timestamp: tx.updatedAt || tx.createdAt,
            productId: line.productId,
            productName: prod?.name || line.productName,
            variant: prod?.variant,
            sku: prod?.sku,
            qtyChange: Math.abs(line.qty),
            kind: "return",
            reason: "Sale returned & restocked",
            reference: tx.number,
            transactionId: tx.id,
          });
        }
      }
    }
  }

  // Include Purchase Order partial deliveries & purchase returns
  for (const po of book.purchaseOrders || []) {
    for (const del of po.deliveries || []) {
      for (let i = 0; i < del.items.length; i += 1) {
        const it = del.items[i];
        if (!it.qty) continue;
        const prod = byProd.get(it.productId);
        raw.push({
          id: `${del.id}_${i}_pod`,
          date: del.date,
          timestamp: del.createdAt,
          productId: it.productId,
          productName: prod?.name || "Item",
          variant: prod?.variant,
          sku: prod?.sku,
          qtyChange: Math.abs(it.qty),
          kind: "purchase",
          reason: `PO delivery from ${po.supplierName}`,
          reference: del.reference,
        });
      }
    }
    for (const ret of po.returns || []) {
      for (let i = 0; i < ret.items.length; i += 1) {
        const it = ret.items[i];
        if (!it.qty) continue;
        const prod = byProd.get(it.productId);
        raw.push({
          id: `${ret.id}_${i}_por`,
          date: ret.date,
          timestamp: ret.createdAt,
          productId: it.productId,
          productName: prod?.name || "Item",
          variant: prod?.variant,
          sku: prod?.sku,
          qtyChange: -Math.abs(it.qty),
          kind: "purchase_return",
          reason: `Returned to ${po.supplierName}`,
          reference: ret.reference,
        });
      }
    }
  }

  // Include manual stock adjustments
  for (const adj of book.stockAdjustments || []) {
    if (!adj.delta) continue;
    const prod = byProd.get(adj.productId);
    raw.push({
      id: adj.id,
      date: adj.createdAt.slice(0, 10),
      timestamp: adj.createdAt,
      productId: adj.productId,
      productName: prod?.name || "Item",
      variant: prod?.variant,
      sku: prod?.sku,
      qtyChange: adj.delta,
      kind: "adjustment",
      reason: adj.note?.trim() || "Manual stock adjustment",
      reference: "ADJ",
    });
  }

  // Walk chronologically ascending to compute exact previousQty / newQty
  const asc = [...raw].sort(
    (a, b) => a.date.localeCompare(b.date) || a.timestamp.localeCompare(b.timestamp),
  );

  // Derive starting balance per product so final running qty equals current product.stock
  const netByProd = new Map<string, number>();
  for (const ev of asc) {
    netByProd.set(ev.productId, (netByProd.get(ev.productId) || 0) + ev.qtyChange);
  }
  const runningByProd = new Map<string, number>();
  for (const [productId, net] of netByProd.entries()) {
    const prod = byProd.get(productId);
    const base =
      prod && typeof prod.openingStock === "number"
        ? prod.openingStock
        : prod
          ? prod.stock - net
          : 0;
    runningByProd.set(productId, base);
  }

  const withBalances: StockMovementRow[] = asc.map((ev) => {
    const prev = runningByProd.get(ev.productId) ?? 0;
    const next = prev + ev.qtyChange;
    runningByProd.set(ev.productId, next);
    return {
      ...ev,
      previousQty: prev,
      newQty: next,
    };
  });

  // Return newest first by default
  return withBalances.sort(
    (a, b) => b.date.localeCompare(a.date) || b.timestamp.localeCompare(a.timestamp),
  );
}
