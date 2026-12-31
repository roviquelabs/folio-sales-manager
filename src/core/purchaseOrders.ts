import { newId, todayISO } from "./money.ts";
import type {
  LedgerBook,
  PurchaseOrder,
  PurchaseOrderDelivery,
  PurchaseOrderLine,
  PurchaseOrderReturn,
  PurchaseOrderStatus,
  Wallet,
} from "./types.ts";

export type PurchaseOrderInput = {
  supplierId?: string;
  supplierName: string;
  date?: string;
  expectedDate?: string;
  note?: string;
  status?: "Draft" | "Ordered";
  lines: {
    productId: string;
    orderedQty: number;
    unitCostMinor: number;
  }[];
};

function computePoStatus(po: PurchaseOrder): PurchaseOrderStatus {
  if (po.status === "Cancelled") return "Cancelled";
  const totalOrdered = po.lines.reduce((s, l) => s + l.orderedQty, 0);
  const totalReceived = po.lines.reduce((s, l) => s + l.receivedQty, 0);
  if (totalOrdered > 0 && totalReceived >= totalOrdered) return "Received";
  if (totalReceived > 0) return "Partial";
  return po.status === "Draft" ? "Draft" : "Ordered";
}

export function purchaseOrderTotalMinor(po: PurchaseOrder): number {
  return po.lines.reduce(
    (sum, l) => sum + Math.round(l.orderedQty * l.unitCostMinor),
    0,
  );
}

export function purchaseOrderReceivedMinor(po: PurchaseOrder): number {
  return po.lines.reduce(
    (sum, l) =>
      sum + Math.round(Math.max(0, l.receivedQty - l.returnedQty) * l.unitCostMinor),
    0,
  );
}

export function createPurchaseOrder(
  book: LedgerBook,
  input: PurchaseOrderInput,
): LedgerBook {
  const supplierName = input.supplierName.trim();
  if (!supplierName) throw new Error("Supplier name is required.");
  if (!input.lines.length) throw new Error("Add at least one item.");

  const byProd = new Map(book.products.map((p) => [p.id, p]));
  const lines: PurchaseOrderLine[] = input.lines.map((raw) => {
    const prod = byProd.get(raw.productId);
    if (!prod) throw new Error("Selected product was not found.");
    const qty = Math.floor(raw.orderedQty);
    if (!Number.isFinite(qty) || qty <= 0) {
      throw new Error(`Ordered quantity must be positive for ${prod.name}.`);
    }
    const cost = Math.max(0, Math.round(raw.unitCostMinor));
    return {
      id: newId("pol"),
      productId: prod.id,
      productName: prod.name,
      variant: prod.variant,
      sku: prod.sku,
      orderedQty: qty,
      receivedQty: 0,
      returnedQty: 0,
      unitCostMinor: cost,
    };
  });

  const now = new Date().toISOString();
  const count = (book.purchaseOrders || []).length;
  const po: PurchaseOrder = {
    id: newId("po"),
    number: `PO-${String(count + 1).padStart(4, "0")}`,
    date: input.date?.trim() || todayISO(),
    expectedDate: input.expectedDate?.trim() || undefined,
    supplierId: input.supplierId,
    supplierName,
    status: input.status || "Ordered",
    lines,
    deliveries: [],
    returns: [],
    paidMinor: 0,
    note: input.note?.trim() || undefined,
    createdAt: now,
    updatedAt: now,
  };

  return {
    ...book,
    rev: book.rev + 1,
    updatedAt: now,
    purchaseOrders: [po, ...(book.purchaseOrders || [])],
  };
}

export function recordPoDelivery(
  book: LedgerBook,
  poId: string,
  input: {
    date?: string;
    note?: string;
    idempotencyKey?: string;
    items: { lineId: string; qty: number }[];
  },
): LedgerBook {
  const pos = book.purchaseOrders || [];
  const idx = pos.findIndex((p) => p.id === poId);
  if (idx === -1) throw new Error("Purchase order not found.");
  const po = pos[idx];
  if (po.status === "Cancelled") {
    throw new Error("Cannot receive items on a cancelled purchase order.");
  }

  // Prevent duplicate delivery posting
  if (
    input.idempotencyKey &&
    po.deliveries.some((d) => d.idempotencyKey === input.idempotencyKey)
  ) {
    throw new Error("This delivery was already recorded.");
  }

  const lineById = new Map(po.lines.map((l) => [l.id, l]));
  const normalized = input.items
    .map((it) => ({ lineId: it.lineId, qty: Math.floor(it.qty) }))
    .filter((it) => it.qty > 0);
  if (!normalized.length) {
    throw new Error("Enter a received quantity greater than zero.");
  }

  for (const it of normalized) {
    const line = lineById.get(it.lineId);
    if (!line) throw new Error("Purchase order line not found.");
    const remaining = Math.max(0, line.orderedQty - line.receivedQty);
    if (it.qty > remaining) {
      throw new Error(
        `Cannot receive ${it.qty} for ${line.productName}; only ${remaining} remaining.`,
      );
    }
  }

  const now = new Date().toISOString();
  const nextLines = po.lines.map((l) => {
    const hit = normalized.find((it) => it.lineId === l.id);
    if (!hit) return l;
    return { ...l, receivedQty: l.receivedQty + hit.qty };
  });

  // Increase stock ONLY for quantities actually received
  const nextProducts = book.products.map((p) => {
    let added = 0;
    for (const it of normalized) {
      const line = lineById.get(it.lineId);
      if (line && line.productId === p.id) added += it.qty;
    }
    if (!added) return p;
    return {
      ...p,
      stock: p.stock + added,
      updatedAt: now,
    };
  });

  const delivery: PurchaseOrderDelivery = {
    id: newId("pod"),
    date: input.date?.trim() || todayISO(),
    reference: `${po.number}-D${po.deliveries.length + 1}`,
    items: normalized.map((it) => ({
      lineId: it.lineId,
      productId: lineById.get(it.lineId)!.productId,
      qty: it.qty,
    })),
    note: input.note?.trim() || undefined,
    idempotencyKey: input.idempotencyKey,
    createdAt: now,
  };

  const updatedPo: PurchaseOrder = {
    ...po,
    lines: nextLines,
    deliveries: [...po.deliveries, delivery],
    updatedAt: now,
  };
  updatedPo.status = computePoStatus(updatedPo);

  const nextPos = [...pos];
  nextPos[idx] = updatedPo;
  return {
    ...book,
    rev: book.rev + 1,
    updatedAt: now,
    products: nextProducts,
    purchaseOrders: nextPos,
  };
}

export function recordPoReturn(
  book: LedgerBook,
  poId: string,
  input: {
    date?: string;
    note?: string;
    account?: Wallet;
    items: { lineId: string; qty: number }[];
  },
): LedgerBook {
  const pos = book.purchaseOrders || [];
  const idx = pos.findIndex((p) => p.id === poId);
  if (idx === -1) throw new Error("Purchase order not found.");
  const po = pos[idx];

  const lineById = new Map(po.lines.map((l) => [l.id, l]));
  const normalized = input.items
    .map((it) => ({ lineId: it.lineId, qty: Math.floor(it.qty) }))
    .filter((it) => it.qty > 0);
  if (!normalized.length) {
    throw new Error("Enter a return quantity greater than zero.");
  }

  for (const it of normalized) {
    const line = lineById.get(it.lineId);
    if (!line) throw new Error("Purchase order line not found.");
    const returnable = Math.max(0, line.receivedQty - line.returnedQty);
    if (it.qty > returnable) {
      throw new Error(
        `Cannot return ${it.qty} for ${line.productName}; only ${returnable} returnable.`,
      );
    }
  }

  const now = new Date().toISOString();
  const nextLines = po.lines.map((l) => {
    const hit = normalized.find((it) => it.lineId === l.id);
    if (!hit) return l;
    return { ...l, returnedQty: l.returnedQty + hit.qty };
  });

  // Reduce inventory stock for returned quantities
  const nextProducts = book.products.map((p) => {
    let removed = 0;
    for (const it of normalized) {
      const line = lineById.get(it.lineId);
      if (line && line.productId === p.id) removed += it.qty;
    }
    if (!removed) return p;
    return {
      ...p,
      stock: p.stock - removed,
      updatedAt: now,
    };
  });

  const retItems = normalized.map((it) => {
    const line = lineById.get(it.lineId)!;
    return {
      lineId: it.lineId,
      productId: line.productId,
      qty: it.qty,
      unitCostMinor: line.unitCostMinor,
    };
  });

  const refundMinor = retItems.reduce(
    (s, it) => s + Math.round(it.qty * it.unitCostMinor),
    0,
  );

  const poReturn: PurchaseOrderReturn = {
    id: newId("por"),
    date: input.date?.trim() || todayISO(),
    reference: `${po.number}-R${po.returns.length + 1}`,
    items: retItems,
    refundMinor,
    account: input.account,
    note: input.note?.trim() || undefined,
    createdAt: now,
  };

  const updatedPo: PurchaseOrder = {
    ...po,
    lines: nextLines,
    returns: [...po.returns, poReturn],
    updatedAt: now,
  };
  updatedPo.status = computePoStatus(updatedPo);

  const nextPos = [...pos];
  nextPos[idx] = updatedPo;
  return {
    ...book,
    rev: book.rev + 1,
    updatedAt: now,
    products: nextProducts,
    purchaseOrders: nextPos,
  };
}
