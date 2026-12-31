import { newId, todayISO } from "./money.ts";
import { computeV2Balances, extractNumberSequence, seedCountersFromBook } from "./migration.ts";
import {
  CURRENT_BOOK_VERSION,
  TRASH_RETENTION_DAYS,
  normalizeChannel,
  type BusinessProfile,
  type Channel,
  type CostFlag,
  type LedgerBook,
  type OrderLine,
  type Party,
  type PartyKind,
  type PaymentAllocation,
  type Product,
  type Transaction,
  type TrashEntry,
  type Wallet,
} from "./types.ts";

export function isSupplierKind(kind: PartyKind): boolean {
  return (
    kind === "Supplier" ||
    kind === "Manufacturer" ||
    kind === "Wholesaler" ||
    kind === "Both"
  );
}

export function isCustomerKind(kind: PartyKind): boolean {
  return kind === "Customer" || kind === "Both";
}

function digitsOnly(v?: string): string {
  return String(v || "").replace(/\D+/g, "");
}

export function createBook(input: {
  name: string;
  businessType?: string;
  currency?: string;
  taxEnabled?: boolean;
  taxId?: string;
  defaultLowStock?: number;
  ownerName?: string;
  phone?: string;
  address?: string;
  instagram?: string;
  paymentDetails?: string;
  logoDataUrl?: string;
  signatureDataUrl?: string;
}): LedgerBook {
  const cleanName = input.name.trim();
  if (!cleanName) throw Error("Business name is required");
  const now = new Date().toISOString();
  const id = newId("book");
  const profile: BusinessProfile = {
    id,
    name: cleanName,
    businessType: input.businessType?.trim() || "Retail & Online",
    currency: (input.currency?.trim() || "INR").toUpperCase(),
    taxEnabled: !!input.taxEnabled,
    taxId: input.taxId?.trim() || "",
    defaultLowStock:
      input.defaultLowStock !== undefined && input.defaultLowStock >= 0
        ? Math.floor(input.defaultLowStock)
        : 2,
    ownerName: input.ownerName?.trim() || undefined,
    phone: input.phone?.trim() || undefined,
    address: input.address?.trim() || undefined,
    instagram: input.instagram?.trim() || undefined,
    paymentDetails: input.paymentDetails?.trim() || undefined,
    logoDataUrl: input.logoDataUrl || undefined,
    signatureDataUrl: input.signatureDataUrl || undefined,
    updatedAt: now,
  };
  return {
    id,
    version: CURRENT_BOOK_VERSION,
    rev: 1,
    updatedAt: now,
    profile,
    products: [],
    parties: [],
    transactions: [],
    counters: {},
  };
}

export function computeLines(lines: OrderLine[], taxEnabled: boolean) {
  let subtotalMinor = 0;
  let taxMinor = 0;
  let cogsMinor = 0;
  for (const line of lines) {
    if (line.qty <= 0) throw Error(`Quantity must be positive for ${line.productName}`);
    const gross = Math.round(line.qty * line.unitPriceMinor);
    const net = Math.max(0, gross - line.discountMinor);
    const tax = taxEnabled ? Math.round((net * line.taxRate) / 100) : 0;
    subtotalMinor += net;
    taxMinor += tax;
    cogsMinor += Math.round(line.qty * line.unitCostMinor);
  }
  return { subtotalMinor, taxMinor, cogsMinor };
}

export function findDuplicateInvoiceNumbers(transactions: Transaction[]): Set<string> {
  const counts = new Map<string, number>();
  for (const t of transactions) {
    if (t.type !== "Sale" && t.type !== "Order") continue;
    const norm = t.number?.trim().toUpperCase();
    if (!norm) continue;
    counts.set(norm, (counts.get(norm) || 0) + 1);
  }
  const dups = new Set<string>();
  for (const [num, count] of counts.entries()) {
    if (count > 1) dups.add(num);
  }
  return dups;
}

export function allocateNumber(
  book: LedgerBook,
  prefix: string,
  deviceCode?: string,
): { number: string; counters: Record<string, number> } {
  const key = prefix.toUpperCase();
  const cleanCode = (deviceCode ?? book.deviceId ?? "")
    .replace(/[^a-zA-Z0-9]/g, "")
    .toUpperCase()
    .slice(0, 6);
  const counterKey = cleanCode ? `${key}-${cleanCode}` : key;
  const counters = seedCountersFromBook(book);

  const existing = new Set<string>();
  for (const t of book.transactions) {
    if (t.number) existing.add(t.number.trim().toUpperCase());
  }
  for (const e of book.trash || []) {
    if (e.kind === "transaction") {
      if (e.transaction.number) existing.add(e.transaction.number.trim().toUpperCase());
      for (const rp of e.relatedPayments || []) {
        if (rp.number) existing.add(rp.number.trim().toUpperCase());
      }
    }
  }

  let next = (counters[counterKey] || 0) + 1;
  let candidate = cleanCode
    ? `${key}-${cleanCode}-${String(next).padStart(4, "0")}`
    : `${key}-${String(next).padStart(4, "0")}`;
  while (existing.has(candidate.toUpperCase())) {
    next += 1;
    candidate = cleanCode
      ? `${key}-${cleanCode}-${String(next).padStart(4, "0")}`
      : `${key}-${String(next).padStart(4, "0")}`;
  }
  counters[counterKey] = next;
  return {
    number: candidate,
    counters,
  };
}

export function nextNumber(book: LedgerBook, prefix: string): string {
  return allocateNumber(book, prefix).number;
}

function getPaymentAllocations(t: Transaction): PaymentAllocation[] {
  if (t.allocations?.length) return t.allocations;
  if (t.refTxId) return [{ txId: t.refTxId, amountMinor: t.paidMinor }];
  return [];
}

function getAllocatedSumByTx(transactions: Transaction[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const t of transactions) {
    if (t.type !== "Payment") continue;
    const kind = t.paymentKind || "Payment";
    if (kind !== "Payment" && kind !== "CreditApply") continue;
    for (const a of getPaymentAllocations(t)) {
      map.set(a.txId, (map.get(a.txId) || 0) + a.amountMinor);
    }
  }
  return map;
}

function getInitialCashPaid(
  t: Transaction,
  allocatedByTx: Map<string, number>,
): number {
  if (t.initialPaidMinor !== undefined) return t.initialPaidMinor;
  return Math.max(
    0,
    t.paidMinor - (allocatedByTx.get(t.id) || 0) - (t.creditAppliedMinor || 0),
  );
}

/**
 * Recalculates weighted average cost for the specified productIds from
 * chronological Purchase & Sale history WITHOUT reversing previous averages.
 * If opening stock existed before recorded purchases, flags the product
 * instead of guessing. Never modifies unitCostMinor or cogsMinor on past sales.
 */
function recalculateWeightedAverageCosts(
  originalBook: LedgerBook,
  nextProducts: Product[],
  nextTransactions: Transaction[],
  affectedProductIds: Set<string>,
  nowIso: string,
): { products: Product[]; costFlags: CostFlag[] } {
  const flags = [...(originalBook.costFlags || [])].filter(
    (f) => !affectedProductIds.has(f.productId),
  );
  const products = nextProducts.map((p) => {
    if (!affectedProductIds.has(p.id) || p.trackStock === false) return p;

    const origProduct = originalBook.products.find((op) => op.id === p.id);
    if (!origProduct) return p;

    // Derive opening stock before recorded active transactions in the original book
    let origPurchased = 0;
    let origSold = 0;
    for (const t of originalBook.transactions) {
      if (t.type === "Purchase") {
        origPurchased += t.lines
          .filter((l) => l.productId === p.id)
          .reduce((s, l) => s + l.qty, 0);
      } else if (t.type === "Sale" && t.status !== "Returned") {
        origSold += t.lines
          .filter((l) => l.productId === p.id)
          .reduce((s, l) => s + l.qty, 0);
      }
    }
    const openingStock = Number((origProduct.stock - origPurchased + origSold).toFixed(3));

    if (openingStock > 0) {
      flags.push({
        productId: p.id,
        productName: p.name,
        reason: `Opening stock of ${openingStock} existed before recorded purchases. Average cost could not be derived automatically from history — please verify cost price.`,
      });
      return p;
    }

    const events = nextTransactions
      .filter(
        (t) =>
          (t.type === "Purchase" || (t.type === "Sale" && t.status !== "Returned")) &&
          t.lines.some((l) => l.productId === p.id),
      )
      .sort(
        (a, b) =>
          a.date.localeCompare(b.date) ||
          a.createdAt.localeCompare(b.createdAt) ||
          a.id.localeCompare(b.id),
      );

    let qty = 0;
    let avgCostMinor = 0;
    for (const ev of events) {
      const matched = ev.lines.filter((l) => l.productId === p.id);
      if (ev.type === "Purchase") {
        for (const l of matched) {
          const incomingVal = Math.max(
            0,
            Math.round(l.qty * Math.max(0, l.unitPriceMinor)) - l.discountMinor,
          );
          const nextQty = qty + l.qty;
          if (nextQty > 0) {
            avgCostMinor = Math.round((qty * avgCostMinor + incomingVal) / nextQty);
          }
          qty = nextQty;
        }
      } else {
        const soldQty = matched.reduce((s, l) => s + l.qty, 0);
        qty = Math.max(0, qty - soldQty);
      }
    }

    return {
      ...p,
      costMinor: events.some((e) => e.type === "Purchase") ? avgCostMinor : p.costMinor,
      updatedAt: nowIso,
    };
  });

  return { products, costFlags: flags };
}

function tokenizeWords(text: string): string[] {
  return text
    .toUpperCase()
    .replace(/[^A-Z0-9\s]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

function formatToken(w: string): string {
  if (/\d/.test(w)) return w.slice(0, 6);
  return w.slice(0, 3);
}

export function productDisplayName(
  p: Pick<Product, "name" | "variant">,
): string {
  return p.variant ? `${p.name} · ${p.variant}` : p.name;
}

export function generateSku(
  name: string,
  existingProducts: Product[] = [],
  excludeId?: string,
  variant = "",
): string {
  const trimmed = name.trim();
  if (!trimmed) return "";

  const nameWords = tokenizeWords(trimmed);
  const variantWords = tokenizeWords(variant);

  let stemParts: string[];
  if (variantWords.length) {
    const base = nameWords.length ? nameWords.slice(0, 2).map(formatToken) : ["ITM"];
    const varTokens = variantWords.slice(0, 2).map(formatToken);
    stemParts = [...base, ...varTokens];
  } else if (nameWords.length <= 3) {
    stemParts = nameWords.length ? nameWords.map(formatToken) : ["ITM"];
  } else {
    stemParts = [
      formatToken(nameWords[0]),
      formatToken(nameWords[1]),
      formatToken(nameWords[nameWords.length - 1]),
    ];
  }

  const stem = stemParts.join("-");
  const used = new Set(
    existingProducts
      .filter((p) => p.id !== excludeId)
      .map((p) => p.sku.trim().toUpperCase())
      .filter(Boolean),
  );
  let seq = 1;
  let candidate = `${stem}-${String(seq).padStart(2, "0")}`;
  while (used.has(candidate)) {
    seq += 1;
    candidate = `${stem}-${String(seq).padStart(2, "0")}`;
  }
  return candidate;
}

export function generateCustomerCode(
  name: string,
  existingParties: Party[] = [],
  excludeId?: string,
): string {
  const tokens = tokenizeWords(name.trim());
  const head = tokens[0] ? formatToken(tokens[0]) : "CUS";
  const stem = `CUST-${head}`;
  const used = new Set(
    existingParties
      .filter((p) => p.id !== excludeId)
      .map((p) => (p.customerCode || "").trim().toUpperCase())
      .filter(Boolean),
  );
  let seq = 1;
  let candidate = `${stem}-${String(seq).padStart(2, "0")}`;
  while (used.has(candidate)) {
    seq += 1;
    candidate = `${stem}-${String(seq).padStart(2, "0")}`;
  }
  return candidate;
}

export function getPartyCustomerCode(party: Party): string {
  if (party.customerCode?.trim()) return party.customerCode.trim().toUpperCase();
  const tokens = tokenizeWords(party.name);
  const head = tokens[0] ? formatToken(tokens[0]) : "CUS";
  const suffix = party.id.replace(/[^a-zA-Z0-9]/g, "").slice(-4).toUpperCase() || "01";
  return `CUST-${head}-${suffix}`;
}

export function findDuplicateCustomersByName(
  book: LedgerBook,
  name: string,
  excludeId?: string,
): Party[] {
  const clean = name.trim().toLowerCase();
  if (!clean) return [];
  return book.parties.filter(
    (p) =>
      isCustomerKind(p.kind) &&
      p.id !== excludeId &&
      p.name.trim().toLowerCase() === clean,
  );
}

export function findCustomerMatches(book: LedgerBook, query: string): Party[] {
  const q = query.trim().toLowerCase();
  const customers = book.parties.filter((p) => isCustomerKind(p.kind));
  if (!q) return customers;
  const qDigits = digitsOnly(q);
  return customers.filter((p) => {
    const code = getPartyCustomerCode(p).toLowerCase();
    if (p.name.toLowerCase().includes(q) || code.includes(q)) return true;
    if (p.phone) {
      if (p.phone.toLowerCase().includes(q)) return true;
      const pDigits = digitsOnly(p.phone);
      if (qDigits.length >= 2 && pDigits.includes(qDigits)) return true;
    }
    return false;
  });
}

export function addOrUpdateProduct(
  book: LedgerBook,
  input: Omit<Product, "id" | "updatedAt"> & { id?: string },
): LedgerBook {
  const name = input.name.trim();
  if (!name) throw Error("Product name is required");
  if (input.stock < 0) throw Error("Stock cannot be negative");
  const variant = input.variant?.trim() || undefined;
  const trackStock = input.trackStock ?? true;
  const sku = (
    input.sku.trim() || generateSku(name, book.products, input.id, variant)
  ).toUpperCase();
  const duplicate = book.products.find(
    (p) => p.id !== input.id && p.sku.trim().toUpperCase() === sku,
  );
  if (duplicate) {
    throw Error(`SKU "${sku}" is already used by ${productDisplayName(duplicate)}`);
  }
  const now = new Date().toISOString();
  const nextProducts = [...book.products];
  let nextAdjustments = book.stockAdjustments;
  if (input.id) {
    const idx = nextProducts.findIndex((p) => p.id === input.id);
    if (idx < 0) throw Error("Product not found");
    const prev = nextProducts[idx];
    const delta = Number((input.stock - prev.stock).toFixed(3));
    if (trackStock && delta !== 0) {
      nextAdjustments = [
        ...(book.stockAdjustments || []),
        {
          id: newId("adj"),
          productId: input.id,
          delta,
          note: "Manual stock update",
          createdAt: now,
        },
      ];
    }
    nextProducts[idx] = {
      ...prev,
      ...input,
      id: input.id,
      name,
      variant,
      sku,
      openingStock: prev.openingStock,
      trackStock,
      updatedAt: now,
    };
  } else {
    nextProducts.unshift({
      ...input,
      id: newId("item"),
      name,
      variant,
      sku,
      openingStock: input.stock,
      trackStock,
      updatedAt: now,
    });
  }
  return {
    ...book,
    rev: book.rev + 1,
    updatedAt: now,
    products: nextProducts,
    stockAdjustments: nextAdjustments,
  };
}

export function addProductWithVariants(
  book: LedgerBook,
  input: {
    parentProductId?: string;
    name: string;
    category: string;
    unit: string;
    taxRate?: number;
    trackStock?: boolean;
    variantAttributes?: import("./types.ts").VariantAttribute[];
    variants: Array<{
      id?: string;
      variant: string;
      valueIds?: string[];
      sku?: string;
      costMinor: number;
      priceMinor: number;
      stock: number;
      minStock?: number;
    }>;
  },
): LedgerBook {
  const cleanName = input.name.trim();
  if (!cleanName) throw Error("Product name is required");
  if (!input.variants.length) throw Error("Add at least one variant");
  const parentProductId = input.parentProductId?.trim() || newId("grp");
  const defaultMin = Math.max(0, Number(book.profile.defaultLowStock ?? 2));
  let next = book;
  for (const v of input.variants) {
    const cleanVariant = v.variant.trim();
    if (!cleanVariant) throw Error("Variant name is required");
    const displayLabel = `${cleanName} ${cleanVariant}`;
    next = addOrUpdateProduct(next, {
      id: v.id,
      parentProductId,
      variantAttributes: input.variantAttributes,
      variantValueIds: v.valueIds,
      name: cleanName,
      variant: cleanVariant,
      sku: v.sku?.trim() || generateSku(displayLabel, next.products, v.id),
      category: input.category.trim() || "General",
      unit: input.unit.trim() || "pcs",
      costMinor: Math.max(0, v.costMinor),
      priceMinor: Math.max(0, v.priceMinor),
      taxRate: Math.max(0, input.taxRate ?? 0),
      stock: Number(v.stock) || 0,
      minStock:
        v.minStock !== undefined && Number.isFinite(Number(v.minStock))
          ? Math.max(0, Number(v.minStock))
          : defaultMin,
      trackStock: input.trackStock !== false,
    });
  }
  return next;
}

const TRASH_TTL_MS = TRASH_RETENTION_DAYS * 24 * 60 * 60 * 1000;

export function activeTrashItems(
  book: LedgerBook,
  nowMs = Date.now(),
): TrashEntry[] {
  return (book.trash || []).filter((e) => Date.parse(e.expiresAt) > nowMs);
}

export function trashDaysLeft(entry: TrashEntry, nowMs = Date.now()): number {
  const diff = Date.parse(entry.expiresAt) - nowMs;
  if (diff <= 0) return 0;
  return Math.max(1, Math.ceil(diff / (24 * 60 * 60 * 1000)));
}

export function purgeExpiredTrash(
  book: LedgerBook,
  nowMs = Date.now(),
): LedgerBook {
  const current = book.trash || [];
  const next = activeTrashItems(book, nowMs);
  if (next.length === current.length) return book;
  return {
    ...book,
    rev: book.rev + 1,
    updatedAt: new Date(nowMs).toISOString(),
    trash: next,
  };
}

export function deleteProduct(
  book: LedgerBook,
  productId: string,
  nowMs = Date.now(),
): LedgerBook {
  const target = book.products.find((p) => p.id === productId);
  if (!target) throw Error("Product not found");
  const nowIso = new Date(nowMs).toISOString();
  const expiresIso = new Date(nowMs + TRASH_TTL_MS).toISOString();
  const entry: TrashEntry = {
    id: newId("trash"),
    kind: "product",
    deletedAt: nowIso,
    expiresAt: expiresIso,
    product: { ...target },
  };
  return {
    ...book,
    rev: book.rev + 1,
    updatedAt: nowIso,
    products: book.products.filter((p) => p.id !== productId),
    tombstones: [
      { id: productId, kind: "product" as const, deletedAt: nowIso },
      ...(book.tombstones || []).filter((t) => !(t.kind === "product" && t.id === productId)),
    ],
    trash: [entry, ...activeTrashItems(book, nowMs)],
  };
}

function statusForPaid(paidMinor: number, totalMinor: number): "Paid" | "Partial" | "Credit" {
  if (paidMinor >= totalMinor) return "Paid";
  if (paidMinor > 0) return "Partial";
  return "Credit";
}

export function getCustomerCreditBalance(
  book: LedgerBook,
  customerKey: string,
): number {
  if (!customerKey) return 0;
  let earned = 0;
  let used = 0;
  for (const t of book.transactions) {
    if (
      t.type === "Sale" &&
      t.status === "Returned" &&
      t.partyId === customerKey &&
      t.returnSettlement?.mode === "credit"
    ) {
      earned += t.returnSettlement.amountMinor;
    } else if (
      t.type === "Payment" &&
      t.partyId === customerKey &&
      (t.paymentKind === "CreditApply" || t.paymentKind === "CreditRefund")
    ) {
      used += t.totalMinor;
    }
  }
  return Math.max(0, earned - used);
}

export function deleteTransaction(
  book: LedgerBook,
  txId: string,
  nowMs = Date.now(),
): LedgerBook {
  const target = book.transactions.find((t) => t.id === txId);
  if (!target) throw Error("Record not found");
  const nowIso = new Date(nowMs).toISOString();
  const expiresIso = new Date(nowMs + TRASH_TTL_MS).toISOString();

  // Case 1: Deleting a Payment -> reverse its allocations on target invoices
  if (target.type === "Payment") {
    const kind = target.paymentKind || "Payment";
    const allocations = getPaymentAllocations(target);
    const allocMap = new Map<string, number>();
    for (const a of allocations) {
      allocMap.set(a.txId, (allocMap.get(a.txId) || 0) + a.amountMinor);
    }

    const nextTransactions = book.transactions
      .filter((t) => t.id !== txId)
      .map((t) => {
        if (kind === "Payment" || kind === "CreditApply") {
          const applied = allocMap.get(t.id);
          if (!applied || (t.type !== "Sale" && t.type !== "Purchase")) return t;
          const nextPaid = Math.max(0, t.paidMinor - applied);
          const nextCreditApplied =
            kind === "CreditApply"
              ? Math.max(0, (t.creditAppliedMinor || 0) - applied)
              : t.creditAppliedMinor;
          return {
            ...t,
            paidMinor: nextPaid,
            creditAppliedMinor: nextCreditApplied || undefined,
            status: t.status === "Returned" ? ("Returned" as const) : statusForPaid(nextPaid, t.totalMinor),
            updatedAt: nowIso,
          };
        }
        return t;
      });

    const entry: TrashEntry = {
      id: newId("trash"),
      kind: "transaction",
      deletedAt: nowIso,
      expiresAt: expiresIso,
      transaction: { ...target },
    };

    return {
      ...book,
      rev: book.rev + 1,
      updatedAt: nowIso,
      transactions: nextTransactions,
      tombstones: [
        { id: txId, kind: "transaction" as const, deletedAt: nowIso },
        ...(book.tombstones || []).filter((t) => !(t.kind === "transaction" && t.id === txId)),
      ],
      counters: seedCountersFromBook(book),
      trash: [entry, ...activeTrashItems(book, nowMs)],
    };
  }

  // Case 2: Deleting a Sale / Purchase / Order / Expense
  const affectedPurchaseProducts = new Set<string>();
  let nextProducts = book.products.map((p) => {
    if (p.trackStock === false) return p;
    const matchedLines = target.lines.filter((l) => l.productId === p.id);
    if (!matchedLines.length) return p;
    const qtySum = matchedLines.reduce((sum, l) => sum + l.qty, 0);
    if (target.type === "Sale" && target.status !== "Returned") {
      return {
        ...p,
        stock: Number((p.stock + qtySum).toFixed(3)),
        updatedAt: nowIso,
      };
    }
    if (target.type === "Purchase") {
      affectedPurchaseProducts.add(p.id);
      return {
        ...p,
        stock: Math.max(0, Number((p.stock - qtySum).toFixed(3))),
        updatedAt: nowIso,
      };
    }
    return p;
  });

  const relatedPayments = book.transactions.filter(
    (t) =>
      t.type === "Payment" &&
      (t.refTxId === txId ||
        (t.allocations?.length === 1 && t.allocations[0].txId === txId)),
  );
  const removedIds = new Set([txId, ...relatedPayments.map((p) => p.id)]);
  const remainingTransactions = book.transactions.filter((t) => !removedIds.has(t.id));

  let nextCostFlags = book.costFlags;
  if (affectedPurchaseProducts.size > 0) {
    const recalc = recalculateWeightedAverageCosts(
      book,
      nextProducts,
      remainingTransactions,
      affectedPurchaseProducts,
      nowIso,
    );
    nextProducts = recalc.products;
    nextCostFlags = recalc.costFlags;
  }

  const entry: TrashEntry = {
    id: newId("trash"),
    kind: "transaction",
    deletedAt: nowIso,
    expiresAt: expiresIso,
    transaction: { ...target },
    relatedPayments: relatedPayments.length ? relatedPayments : undefined,
  };

  return {
    ...book,
    rev: book.rev + 1,
    updatedAt: nowIso,
    products: nextProducts,
    transactions: remainingTransactions,
    tombstones: [
      ...[...removedIds].map((id) => ({
        id,
        kind: "transaction" as const,
        deletedAt: nowIso,
      })),
      ...(book.tombstones || []).filter(
        (t) => !(t.kind === "transaction" && removedIds.has(t.id)),
      ),
    ],
    counters: seedCountersFromBook(book),
    costFlags: nextCostFlags,
    trash: [entry, ...activeTrashItems(book, nowMs)],
  };
}

export function restoreFromTrash(
  book: LedgerBook,
  trashId: string,
  nowMs = Date.now(),
): LedgerBook {
  const validTrash = activeTrashItems(book, nowMs);
  const entry = validTrash.find((e) => e.id === trashId);
  if (!entry) throw Error("Deleted item expired or not found");
  const nowIso = new Date(nowMs).toISOString();
  const remainingTrash = validTrash.filter((e) => e.id !== trashId);

  if (entry.kind === "party") {
    const party: Party = { ...entry.party, updatedAt: nowIso };
    return {
      ...book,
      rev: book.rev + 1,
      updatedAt: nowIso,
      parties: [party, ...book.parties],
      tombstones: (book.tombstones || []).filter(
        (t) => !(t.kind === "party" && t.id === party.id),
      ),
      trash: remainingTrash,
    };
  }

  if (entry.kind === "product") {
    const p = entry.product;
    const skuConflict = book.products.some(
      (x) => x.sku.trim().toUpperCase() === p.sku.trim().toUpperCase(),
    );
    const restored: Product = {
      ...p,
      sku: skuConflict
        ? generateSku(p.name, book.products, undefined, p.variant)
        : p.sku,
      updatedAt: nowIso,
    };
    return {
      ...book,
      rev: book.rev + 1,
      updatedAt: nowIso,
      products: [restored, ...book.products],
      tombstones: (book.tombstones || []).filter(
        (t) => !(t.kind === "product" && t.id === restored.id),
      ),
      trash: remainingTrash,
    };
  }

  const tx = entry.transaction;

  // Restoring a standalone Payment -> re-apply its allocations to target invoices
  if (tx.type === "Payment") {
    const kind = tx.paymentKind || "Payment";
    const allocations = getPaymentAllocations(tx);
    const allocMap = new Map<string, number>();
    for (const a of allocations) {
      allocMap.set(a.txId, (allocMap.get(a.txId) || 0) + a.amountMinor);
    }

    const updatedExisting = book.transactions.map((t) => {
      if (kind !== "Payment" && kind !== "CreditApply") return t;
      const amount = allocMap.get(t.id);
      if (!amount || (t.type !== "Sale" && t.type !== "Purchase")) return t;
      const nextPaid = Math.min(t.totalMinor, t.paidMinor + amount);
      return {
        ...t,
        paidMinor: nextPaid,
        creditAppliedMinor:
          kind === "CreditApply"
            ? (t.creditAppliedMinor || 0) + amount
            : t.creditAppliedMinor,
        status: t.status === "Returned" ? ("Returned" as const) : statusForPaid(nextPaid, t.totalMinor),
        updatedAt: nowIso,
      };
    });

    const restoredTxs = [tx, ...updatedExisting].sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt),
    );

    return {
      ...book,
      rev: book.rev + 1,
      updatedAt: nowIso,
      transactions: restoredTxs,
      tombstones: (book.tombstones || []).filter(
        (t) => !(t.kind === "transaction" && t.id === tx.id),
      ),
      counters: seedCountersFromBook(book),
      trash: remainingTrash,
    };
  }

  let nextProducts = book.products.map((p) => ({ ...p }));
  const affectedPurchaseProducts = new Set<string>();
  for (const l of tx.lines) {
    const prod = nextProducts.find((p) => p.id === l.productId);
    if (!prod || prod.trackStock === false) continue;
    if (tx.type === "Sale" && tx.status !== "Returned") {
      prod.stock = Number((prod.stock - l.qty).toFixed(3));
      prod.updatedAt = nowIso;
    } else if (tx.type === "Purchase") {
      affectedPurchaseProducts.add(prod.id);
      prod.stock = Number((prod.stock + l.qty).toFixed(3));
      prod.updatedAt = nowIso;
    }
  }

  const restoredTxs = [
    ...(entry.relatedPayments || []),
    tx,
    ...book.transactions,
  ].sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  let nextCostFlags = book.costFlags;
  if (affectedPurchaseProducts.size > 0) {
    const recalc = recalculateWeightedAverageCosts(
      { ...book, products: nextProducts },
      nextProducts,
      restoredTxs,
      affectedPurchaseProducts,
      nowIso,
    );
    nextProducts = recalc.products;
    nextCostFlags = recalc.costFlags;
  }

  const restoredIds = new Set([tx.id, ...(entry.relatedPayments || []).map((p) => p.id)]);
  return {
    ...book,
    rev: book.rev + 1,
    updatedAt: nowIso,
    products: nextProducts,
    transactions: restoredTxs,
    tombstones: (book.tombstones || []).filter(
      (t) => !(t.kind === "transaction" && restoredIds.has(t.id)),
    ),
    counters: seedCountersFromBook(book),
    costFlags: nextCostFlags,
    trash: remainingTrash,
  };
}

export function permanentlyDeleteTrash(
  book: LedgerBook,
  trashId: string,
  nowMs = Date.now(),
): LedgerBook {
  const nowIso = new Date(nowMs).toISOString();
  return {
    ...book,
    rev: book.rev + 1,
    updatedAt: nowIso,
    trash: activeTrashItems(book, nowMs).filter((e) => e.id !== trashId),
  };
}

export function emptyTrash(book: LedgerBook, nowMs = Date.now()): LedgerBook {
  return {
    ...book,
    rev: book.rev + 1,
    updatedAt: new Date(nowMs).toISOString(),
    trash: [],
  };
}

export function addParty(
  book: LedgerBook,
  input: Omit<Party, "id" | "updatedAt">,
): LedgerBook {
  const name = input.name.trim();
  if (!name) throw Error("Party name is required");
  const rawCode = input.customerCode?.trim().toUpperCase() || "";
  const customerCode = isCustomerKind(input.kind)
    ? rawCode || generateCustomerCode(name, book.parties)
    : rawCode || undefined;
  if (
    customerCode &&
    book.parties.some(
      (p) => (p.customerCode || "").trim().toUpperCase() === customerCode,
    )
  ) {
    throw Error(`Customer ID "${customerCode}" is already in use`);
  }
  const now = new Date().toISOString();
  return {
    ...book,
    rev: book.rev + 1,
    updatedAt: now,
    parties: [
      {
        ...input,
        id: newId("party"),
        name,
        customerCode,
        phone: input.phone?.trim() || undefined,
        email: input.email?.trim() || undefined,
        address: input.address?.trim() || undefined,
        updatedAt: now,
      },
      ...book.parties,
    ],
  };
}

export function updateParty(
  book: LedgerBook,
  input: Omit<Party, "updatedAt">,
): LedgerBook {
  const name = input.name.trim();
  if (!name) throw Error("Name is required");
  const existing = book.parties.find((p) => p.id === input.id);
  if (!existing) throw Error("Party not found");
  const rawCode = input.customerCode?.trim().toUpperCase() || "";
  const customerCode = isCustomerKind(input.kind)
    ? rawCode || existing.customerCode || generateCustomerCode(name, book.parties, input.id)
    : rawCode || undefined;
  if (
    customerCode &&
    book.parties.some(
      (p) =>
        p.id !== input.id &&
        (p.customerCode || "").trim().toUpperCase() === customerCode,
    )
  ) {
    throw Error(`Customer ID "${customerCode}" is already in use`);
  }
  const now = new Date().toISOString();
  return {
    ...book,
    rev: book.rev + 1,
    updatedAt: now,
    parties: book.parties.map((p) =>
      p.id === input.id
        ? {
            ...input,
            name,
            customerCode,
            phone: input.phone?.trim() || undefined,
            email: input.email?.trim() || undefined,
            address: input.address?.trim() || undefined,
            updatedAt: now,
          }
        : p,
    ),
    transactions: book.transactions.map((t) =>
      t.partyId === input.id
        ? {
            ...t,
            partyName: name,
            partyPhone: input.phone?.trim() || t.partyPhone,
            updatedAt: now,
          }
        : t,
    ),
  };
}

export function deleteParty(
  book: LedgerBook,
  partyId: string,
  nowMs = Date.now(),
): LedgerBook {
  const target = book.parties.find((p) => p.id === partyId);
  if (!target) throw Error("Party not found");
  const nowIso = new Date(nowMs).toISOString();
  const expiresIso = new Date(nowMs + TRASH_TTL_MS).toISOString();
  const entry: TrashEntry = {
    id: newId("trash"),
    kind: "party",
    deletedAt: nowIso,
    expiresAt: expiresIso,
    party: { ...target },
  };
  return {
    ...book,
    rev: book.rev + 1,
    updatedAt: nowIso,
    parties: book.parties.filter((p) => p.id !== partyId),
    tombstones: [
      { id: partyId, kind: "party" as const, deletedAt: nowIso },
      ...(book.tombstones || []).filter((t) => !(t.kind === "party" && t.id === partyId)),
    ],
    trash: [entry, ...activeTrashItems(book, nowMs)],
  };
}

export function recordSaleOrOrder(
  book: LedgerBook,
  input: {
    date?: string;
    type: "Sale" | "Order";
    channel: Channel;
    orderRef?: string;
    partyId?: string;
    customerName?: string;
    customerPhone?: string;
    customerCode?: string;
    createNewCustomer?: boolean;
    lines: OrderLine[];
    shippingChargedMinor?: number;
    courierCostMinor?: number;
    commissionMinor?: number;
    packagingCostMinor?: number;
    discountMinor?: number;
    account: Wallet;
    paidMinor?: number;
    applyCreditMinor?: number;
    note?: string;
    fromOrderId?: string;
    allowOversell?: boolean;
    /** Preserves an existing document number when editing so the sequence counter never advances. */
    existingNumber?: string;
  },
): LedgerBook {
  if (!input.lines.length) throw Error("Add at least one item");
  const ref = input.orderRef?.trim() || "";
  if (
    ref &&
    book.transactions.some(
      (t) =>
        t.type === "Sale" &&
        t.status !== "Returned" &&
        (t.channel || "In store") === input.channel &&
        t.orderRef === ref,
    )
  ) {
    throw Error(`Channel ${input.channel} already has order ${ref}`);
  }

  const now = new Date().toISOString();
  const nextProducts = book.products.map((p) => ({ ...p }));
  const normalizedLines: OrderLine[] = input.lines.map((l) => {
    const prod = nextProducts.find((p) => p.id === l.productId);
    if (!prod) throw Error(`Unknown item: ${l.productName}`);
    if (input.type === "Sale" && prod.trackStock !== false) {
      if (!input.allowOversell && prod.stock < l.qty) {
        throw Error(`Insufficient stock for ${prod.name}`);
      }
      prod.stock = Number((prod.stock - l.qty).toFixed(3));
      prod.updatedAt = now;
    }
    return { ...l, unitCostMinor: prod.costMinor };
  });

  const { subtotalMinor, taxMinor, cogsMinor } = computeLines(
    normalizedLines,
    book.profile.taxEnabled,
  );
  const shipping = input.shippingChargedMinor || 0;
  const discount = input.discountMinor || 0;
  const totalMinor = Math.max(0, subtotalMinor + taxMinor + shipping - discount);
  const rawCashPaid =
    input.type === "Order"
      ? 0
      : Math.max(0, Math.min(totalMinor, input.paidMinor ?? totalMinor));
  const requestedCredit =
    input.type === "Order" ? 0 : Math.max(0, input.applyCreditMinor || 0);

  let resolvedPartyId = input.partyId || undefined;
  const existingById = resolvedPartyId
    ? book.parties.find((p) => p.id === resolvedPartyId)
    : undefined;
  let resolvedPartyName = existingById?.name;
  let resolvedPartyPhone =
    input.customerPhone?.trim() || existingById?.phone || undefined;
  let nextParties = book.parties;

  const cleanCustomer = input.customerName?.trim();
  const cleanPhone = input.customerPhone?.trim();
  const requestedCode = input.customerCode?.trim().toUpperCase() || "";

  if (existingById) {
    const needsCode = isCustomerKind(existingById.kind) && !existingById.customerCode;
    const needsPhone = Boolean(cleanPhone && !existingById.phone);
    if (needsCode || needsPhone) {
      const code = needsCode
        ? generateCustomerCode(existingById.name, book.parties, existingById.id)
        : existingById.customerCode;
      nextParties = book.parties.map((p) =>
        p.id === existingById.id
          ? {
              ...p,
              customerCode: code,
              phone: p.phone || cleanPhone || undefined,
              updatedAt: now,
            }
          : p,
      );
    }
  } else if (!resolvedPartyId && cleanCustomer) {
    const cleanPhoneDigits = digitsOnly(cleanPhone);
    const existing = input.createNewCustomer
      ? undefined
      : (cleanPhoneDigits.length >= 6
          ? book.parties.find(
              (p) =>
                isCustomerKind(p.kind) &&
                p.name.toLowerCase() === cleanCustomer.toLowerCase() &&
                digitsOnly(p.phone) === cleanPhoneDigits,
            )
          : undefined) ||
        book.parties.find(
          (p) => p.name.toLowerCase() === cleanCustomer.toLowerCase(),
        );
    if (existing) {
      resolvedPartyId = existing.id;
      resolvedPartyName = existing.name;
      const needsCode = isCustomerKind(existing.kind) && !existing.customerCode;
      const needsPhone = Boolean(cleanPhone && !existing.phone);
      if (needsCode || needsPhone) {
        const code = needsCode
          ? generateCustomerCode(existing.name, book.parties, existing.id)
          : existing.customerCode;
        nextParties = book.parties.map((p) =>
          p.id === existing.id
            ? {
                ...p,
                customerCode: code,
                phone: p.phone || cleanPhone || undefined,
                updatedAt: now,
              }
            : p,
        );
      }
      resolvedPartyPhone = cleanPhone || existing.phone;
    } else {
      const customerCode =
        requestedCode || generateCustomerCode(cleanCustomer, book.parties);
      if (
        book.parties.some(
          (p) => (p.customerCode || "").trim().toUpperCase() === customerCode,
        )
      ) {
        throw Error(`Customer ID "${customerCode}" is already in use`);
      }
      const created: Party = {
        id: newId("party"),
        customerCode,
        name: cleanCustomer,
        kind: "Customer",
        phone: cleanPhone || undefined,
        updatedAt: now,
      };
      nextParties = [created, ...book.parties];
      resolvedPartyId = created.id;
      resolvedPartyName = created.name;
      resolvedPartyPhone = created.phone;
    }
  }

  let appliedCredit = 0;
  if (requestedCredit > 0) {
    if (!resolvedPartyId) {
      throw Error("Select a customer to apply store credit");
    }
    const available = getCustomerCreditBalance(book, resolvedPartyId);
    if (requestedCredit > available) {
      throw Error("Applied credit exceeds customer's available credit balance");
    }
    appliedCredit = Math.min(requestedCredit, totalMinor);
  }
  const initialCashPaid = Math.min(rawCashPaid, Math.max(0, totalMinor - appliedCredit));
  const paidMinor = initialCashPaid + appliedCredit;
  const status =
    input.type === "Order"
      ? "Unbilled"
      : paidMinor >= totalMinor
        ? "Paid"
        : paidMinor > 0
          ? "Partial"
          : "Credit";

  let txNumber: string;
  let nextCounters: Record<string, number>;
  if (input.existingNumber) {
    txNumber = input.existingNumber;
    nextCounters = seedCountersFromBook(book);
  } else {
    const allocated = allocateNumber(
      book,
      input.type === "Order" ? "ORD" : "INV",
    );
    txNumber = allocated.number;
    nextCounters = allocated.counters;
  }

  const tx: Transaction = {
    id: newId("tx"),
    number: txNumber,
    date: input.date || todayISO(),
    type: input.type,
    status,
    channel: input.channel,
    orderRef: ref || undefined,
    partyId: resolvedPartyId,
    partyName: resolvedPartyName || "Walk-in",
    partyPhone: resolvedPartyPhone,
    lines: normalizedLines,
    shippingChargedMinor: shipping,
    courierCostMinor: input.courierCostMinor || 0,
    commissionMinor: input.commissionMinor || 0,
    packagingCostMinor: input.packagingCostMinor || 0,
    discountMinor: discount,
    taxMinor,
    subtotalMinor,
    totalMinor,
    paidMinor,
    initialPaidMinor: input.type === "Sale" ? initialCashPaid : 0,
    creditAppliedMinor: appliedCredit || undefined,
    cogsMinor: input.type === "Sale" ? cogsMinor : 0,
    account: input.account,
    note: input.note?.trim() || undefined,
    refTxId: input.fromOrderId,
    createdAt: now,
    updatedAt: now,
  };

  let transactions = [tx, ...book.transactions];
  if (appliedCredit > 0) {
    const crdAlloc = allocateNumber({ ...book, counters: nextCounters }, "CRD");
    nextCounters = crdAlloc.counters;
    const creditTx: Transaction = {
      id: newId("tx"),
      number: crdAlloc.number,
      date: tx.date,
      type: "Payment",
      paymentKind: "CreditApply",
      status: "Paid",
      partyId: resolvedPartyId,
      partyName: resolvedPartyName,
      partyPhone: resolvedPartyPhone,
      lines: [],
      shippingChargedMinor: 0,
      courierCostMinor: 0,
      commissionMinor: 0,
      packagingCostMinor: 0,
      discountMinor: 0,
      taxMinor: 0,
      subtotalMinor: appliedCredit,
      totalMinor: appliedCredit,
      paidMinor: appliedCredit,
      allocations: [{ txId: tx.id, amountMinor: appliedCredit }],
      cogsMinor: 0,
      account: input.account,
      note: `Store credit applied to ${tx.number}`,
      refTxId: tx.id,
      createdAt: now,
      updatedAt: now,
    };
    transactions = [creditTx, ...transactions];
  }

  if (input.fromOrderId) {
    transactions = transactions.map((t) =>
      t.id === input.fromOrderId ? { ...t, status: "Paid", updatedAt: now } : t,
    );
  }

  return {
    ...book,
    rev: book.rev + 1,
    updatedAt: now,
    parties: nextParties,
    products: nextProducts,
    transactions,
    counters: nextCounters,
  };
}

export function recordPurchase(
  book: LedgerBook,
  input: {
    date?: string;
    partyId?: string;
    supplierName?: string;
    supplierKind?: "Manufacturer" | "Wholesaler" | "Supplier";
    supplierPhone?: string;
    lines: OrderLine[];
    directAmountMinor?: number;
    directItemName?: string;
    directQty?: number;
    linkToStock?: boolean;
    minStock?: number;
    sellingPriceMinor?: number;
    discountMinor?: number;
    account: Wallet;
    paidMinor?: number;
    note?: string;
  },
): LedgerBook {
  const directAmount = Math.max(0, input.directAmountMinor || 0);
  if (!input.lines.length && directAmount <= 0) {
    throw Error("Add at least one item or enter purchase amount");
  }
  const now = new Date().toISOString();
  const nextProducts = book.products.map((p) => ({ ...p }));
  let effectiveLines = [...input.lines];

  if (!effectiveLines.length && directAmount > 0) {
    const qty = Math.max(0.001, Number(input.directQty) || 1);
    const unitMinor = Math.round(directAmount / qty);
    const itemLabel = input.directItemName?.trim();
    if (itemLabel && input.linkToStock !== false) {
      let existing = nextProducts.find(
        (p) => productDisplayName(p).toLowerCase() === itemLabel.toLowerCase(),
      );
      if (!existing) {
        const defaultMin = Math.max(0, Number(book.profile.defaultLowStock ?? 2));
        existing = {
          id: newId("item"),
          name: itemLabel,
          sku: generateSku(itemLabel, nextProducts),
          category: "General",
          unit: "pcs",
          costMinor: unitMinor,
          priceMinor: Math.max(0, input.sellingPriceMinor || 0),
          taxRate: 0,
          stock: 0,
          minStock:
            input.minStock !== undefined && Number.isFinite(Number(input.minStock))
              ? Math.max(0, Number(input.minStock))
              : defaultMin,
          trackStock: true,
          updatedAt: now,
        };
        nextProducts.unshift(existing);
      }
      effectiveLines = [
        {
          productId: existing.id,
          productName: productDisplayName(existing),
          qty,
          unitPriceMinor: unitMinor,
          unitCostMinor: unitMinor,
          discountMinor: 0,
          taxRate: 0,
        },
      ];
    }
  }

  for (const l of effectiveLines) {
    const prod = nextProducts.find((p) => p.id === l.productId);
    if (!prod) throw Error(`Unknown item: ${l.productName}`);
    const netUnitMinor = Math.max(0, l.unitPriceMinor);
    const existingQty = Math.max(0, prod.stock);
    const existingVal = existingQty * prod.costMinor;
    const incomingVal = Math.max(
      0,
      Math.round(l.qty * netUnitMinor) - l.discountMinor,
    );
    const nextQty = existingQty + l.qty;
    prod.costMinor =
      nextQty > 0
        ? Math.round((existingVal + incomingVal) / nextQty)
        : netUnitMinor;
    prod.stock = Number(nextQty.toFixed(3));
    prod.trackStock = true;
    prod.updatedAt = now;
  }

  const computed = effectiveLines.length
    ? computeLines(effectiveLines, book.profile.taxEnabled)
    : { subtotalMinor: directAmount, taxMinor: 0, cogsMinor: 0 };
  const subtotalMinor = computed.subtotalMinor;
  const taxMinor = computed.taxMinor;
  const discount = Math.max(0, input.discountMinor || 0);
  const totalMinor = Math.max(0, subtotalMinor + taxMinor - discount);
  const paidMinor = Math.min(totalMinor, input.paidMinor ?? totalMinor);
  const status =
    paidMinor >= totalMinor ? "Paid" : paidMinor > 0 ? "Partial" : "Credit";

  let resolvedPartyId = input.partyId || undefined;
  const existingById = resolvedPartyId
    ? book.parties.find((p) => p.id === resolvedPartyId)
    : undefined;
  let resolvedPartyName = existingById?.name;
  let nextParties = book.parties;

  const cleanSupplier = input.supplierName?.trim();
  const cleanPhone = input.supplierPhone?.trim();
  if (!resolvedPartyId && cleanSupplier) {
    const existing = book.parties.find(
      (p) => p.name.toLowerCase() === cleanSupplier.toLowerCase(),
    );
    if (existing) {
      resolvedPartyId = existing.id;
      resolvedPartyName = existing.name;
      if (cleanPhone && !existing.phone) {
        nextParties = book.parties.map((p) =>
          p.id === existing.id
            ? { ...p, phone: cleanPhone, updatedAt: now }
            : p,
        );
      }
    } else {
      const created: Party = {
        id: newId("party"),
        name: cleanSupplier,
        kind: input.supplierKind || "Wholesaler",
        phone: cleanPhone || undefined,
        updatedAt: now,
      };
      nextParties = [created, ...book.parties];
      resolvedPartyId = created.id;
      resolvedPartyName = created.name;
    }
  }

  const { number: purNumber, counters: nextCounters } = allocateNumber(book, "PUR");

  const tx: Transaction = {
    id: newId("tx"),
    number: purNumber,
    date: input.date || todayISO(),
    type: "Purchase",
    status,
    partyId: resolvedPartyId,
    partyName: resolvedPartyName || "Supplier",
    partyPhone: cleanPhone || existingById?.phone,
    lines: effectiveLines,
    shippingChargedMinor: 0,
    courierCostMinor: 0,
    commissionMinor: 0,
    packagingCostMinor: 0,
    discountMinor: discount,
    taxMinor,
    subtotalMinor,
    totalMinor,
    paidMinor,
    initialPaidMinor: paidMinor,
    cogsMinor: 0,
    account: input.account,
    note:
      input.linkToStock === false && input.directItemName?.trim()
        ? [
            `${input.directItemName.trim()}${
              input.directQty && Number(input.directQty) !== 1
                ? ` (${input.directQty} pcs)`
                : ""
            }`,
            input.note?.trim(),
          ]
            .filter(Boolean)
            .join(" · ")
        : input.note?.trim() || undefined,
    createdAt: now,
    updatedAt: now,
  };

  return {
    ...book,
    rev: book.rev + 1,
    updatedAt: now,
    parties: nextParties,
    products: nextProducts,
    transactions: [tx, ...book.transactions],
    counters: nextCounters,
  };
}

export function recordExpense(
  book: LedgerBook,
  input: {
    date?: string;
    category: string;
    amountMinor: number;
    account: Wallet;
    note?: string;
  },
): LedgerBook {
  if (input.amountMinor <= 0) throw Error("Expense amount must be positive");
  const now = new Date().toISOString();
  const { number: expNumber, counters: nextCounters } = allocateNumber(book, "EXP");
  const tx: Transaction = {
    id: newId("tx"),
    number: expNumber,
    date: input.date || todayISO(),
    type: "Expense",
    status: "Paid",
    lines: [],
    shippingChargedMinor: 0,
    courierCostMinor: 0,
    commissionMinor: 0,
    packagingCostMinor: 0,
    discountMinor: 0,
    taxMinor: 0,
    subtotalMinor: input.amountMinor,
    totalMinor: input.amountMinor,
    paidMinor: input.amountMinor,
    cogsMinor: 0,
    account: input.account,
    category: input.category.trim() || "General",
    note: input.note?.trim() || undefined,
    createdAt: now,
    updatedAt: now,
  };
  return {
    ...book,
    rev: book.rev + 1,
    updatedAt: now,
    transactions: [tx, ...book.transactions],
    counters: nextCounters,
  };
}

export function updateSaleOrOrder(
  book: LedgerBook,
  input: Parameters<typeof recordSaleOrOrder>[1] & {
    id: string;
    manualInvoiceNumber?: string;
    allowDuplicateNumber?: boolean;
    syncSequenceToManual?: boolean;
  },
): LedgerBook {
  const oldIdx = book.transactions.findIndex((t) => t.id === input.id);
  if (oldIdx < 0) throw Error("Record not found");
  const oldTx = book.transactions[oldIdx];
  const now = new Date().toISOString();

  // Guarded manual invoice number edit: validate before mutating anything
  let resolvedNumber = oldTx.number;
  if (input.manualInvoiceNumber !== undefined) {
    const trimmed = input.manualInvoiceNumber.trim();
    if (!trimmed) {
      throw Error("Invoice number cannot be empty");
    }
    const norm = trimmed.toUpperCase();
    const isDuplicate = book.transactions.some(
      (t) =>
        t.id !== input.id &&
        (t.type === "Sale" || t.type === "Order") &&
        t.number?.trim().toUpperCase() === norm,
    );
    if (isDuplicate && !input.allowDuplicateNumber) {
      throw Error(`Duplicate invoice number "${trimmed}" already exists`);
    }
    resolvedNumber = trimmed;
  }

  // Temporarily reverse old sale stock deduction before applying edited lines
  const reversedProducts = book.products.map((p) => {
    if (p.trackStock === false || oldTx.type !== "Sale" || oldTx.status === "Returned") {
      return p;
    }
    const qtySum = oldTx.lines
      .filter((l) => l.productId === p.id)
      .reduce((s, l) => s + l.qty, 0);
    return qtySum > 0
      ? { ...p, stock: Number((p.stock + qtySum).toFixed(3)), updatedAt: now }
      : p;
  });

  const baseBook: LedgerBook = {
    ...book,
    products: reversedProducts,
    transactions: book.transactions.filter((t) => t.id !== input.id),
  };

  const next = recordSaleOrOrder(baseBook, {
    ...input,
    type: oldTx.status === "Returned" ? "Sale" : input.type,
    existingNumber: resolvedNumber,
  });
  const createdIdx = next.transactions.findIndex(
    (t) => t.type === "Sale" || t.type === "Order",
  );
  const createdTx = next.transactions[createdIdx >= 0 ? createdIdx : 0];
  const restTxs = next.transactions.filter((_, idx) => idx !== (createdIdx >= 0 ? createdIdx : 0));
  const updatedTx: Transaction = {
    ...createdTx,
    id: oldTx.id,
    number: resolvedNumber,
    createdAt: oldTx.createdAt,
    refTxId: oldTx.refTxId,
    status: oldTx.status === "Returned" ? "Returned" : createdTx.status,
    updatedAt: now,
  };
  const transactions = [...restTxs];
  const existingPos = Math.min(oldIdx, transactions.length);
  transactions.splice(existingPos, 0, updatedTx);

  // Never decrement sequence counter; only advance if explicitly confirmed for a higher manual number
  const nextCounters = seedCountersFromBook(book);
  if (input.syncSequenceToManual && input.manualInvoiceNumber !== undefined) {
    const parsed = extractNumberSequence(resolvedNumber);
    if (parsed && parsed.seq > (nextCounters[parsed.prefix] || 0)) {
      nextCounters[parsed.prefix] = parsed.seq;
    }
  }

  return {
    ...next,
    rev: book.rev + 1,
    updatedAt: now,
    transactions,
    counters: nextCounters,
  };
}

export function updatePurchase(
  book: LedgerBook,
  input: Parameters<typeof recordPurchase>[1] & { id: string },
): LedgerBook {
  const oldIdx = book.transactions.findIndex((t) => t.id === input.id);
  if (oldIdx < 0) throw Error("Purchase not found");
  const oldTx = book.transactions[oldIdx];
  const now = new Date().toISOString();

  const affectedProductIds = new Set<string>();
  const reversedProducts = book.products.map((p) => {
    if (p.trackStock === false) return p;
    const qtySum = oldTx.lines
      .filter((l) => l.productId === p.id)
      .reduce((s, l) => s + l.qty, 0);
    if (qtySum > 0) {
      affectedProductIds.add(p.id);
      return {
        ...p,
        stock: Math.max(0, Number((p.stock - qtySum).toFixed(3))),
        updatedAt: now,
      };
    }
    return p;
  });

  const baseBook: LedgerBook = {
    ...book,
    products: reversedProducts,
    transactions: book.transactions.filter((t) => t.id !== input.id),
  };

  const next = recordPurchase(baseBook, input);
  const [createdTx, ...restTxs] = next.transactions;
  for (const l of createdTx.lines) affectedProductIds.add(l.productId);

  const updatedTx: Transaction = {
    ...createdTx,
    id: oldTx.id,
    number: oldTx.number,
    createdAt: oldTx.createdAt,
    updatedAt: now,
  };
  const transactions = [...restTxs];
  transactions.splice(oldIdx, 0, updatedTx);

  // Recalculate weighted average cost chronologically from full history (never reverse!)
  const recalc = recalculateWeightedAverageCosts(
    book,
    next.products,
    transactions,
    affectedProductIds,
    now,
  );

  return {
    ...next,
    rev: book.rev + 1,
    updatedAt: now,
    products: recalc.products,
    costFlags: recalc.costFlags,
    transactions,
    counters: seedCountersFromBook(book),
  };
}

export function updateExpense(
  book: LedgerBook,
  input: {
    id: string;
    date?: string;
    category: string;
    amountMinor: number;
    account: Wallet;
    note?: string;
  },
): LedgerBook {
  if (input.amountMinor <= 0) throw Error("Expense amount must be positive");
  const exists = book.transactions.some((t) => t.id === input.id);
  if (!exists) throw Error("Expense not found");
  const now = new Date().toISOString();
  return {
    ...book,
    rev: book.rev + 1,
    updatedAt: now,
    transactions: book.transactions.map((t) =>
      t.id === input.id
        ? {
            ...t,
            date: input.date || t.date,
            category: input.category.trim() || "General",
            subtotalMinor: input.amountMinor,
            totalMinor: input.amountMinor,
            paidMinor: input.amountMinor,
            account: input.account,
            note: input.note?.trim() || undefined,
            updatedAt: now,
          }
        : t,
    ),
  };
}

export function settleTransaction(
  book: LedgerBook,
  txId: string,
  amountMinor: number,
  account: Wallet,
): LedgerBook {
  const target = book.transactions.find((t) => t.id === txId);
  if (!target) throw Error("Record not found");
  const due = target.totalMinor - target.paidMinor;
  if (amountMinor <= 0 || amountMinor > due) throw Error("Invalid settlement amount");
  const now = new Date().toISOString();
  const { number: payNumber, counters: nextCounters } = allocateNumber(book, "PAY");

  const payment: Transaction = {
    id: newId("tx"),
    number: payNumber,
    date: todayISO(),
    type: "Payment",
    paymentKind: "Payment",
    status: "Paid",
    partyId: target.partyId,
    partyName: target.partyName,
    lines: [],
    shippingChargedMinor: 0,
    courierCostMinor: 0,
    commissionMinor: 0,
    packagingCostMinor: 0,
    discountMinor: 0,
    taxMinor: 0,
    subtotalMinor: amountMinor,
    totalMinor: amountMinor,
    paidMinor: amountMinor,
    allocations: [{ txId: target.id, amountMinor }],
    cogsMinor: 0,
    account,
    note: `Settlement for ${target.number}`,
    refTxId: target.id,
    createdAt: now,
    updatedAt: now,
  };

  const transactions = book.transactions.map((t) => {
    if (t.id !== txId) return t;
    const paidMinor = t.paidMinor + amountMinor;
    return {
      ...t,
      paidMinor,
      status: paidMinor >= t.totalMinor ? ("Paid" as const) : ("Partial" as const),
      updatedAt: now,
    };
  });

  return {
    ...book,
    rev: book.rev + 1,
    updatedAt: now,
    transactions: [payment, ...transactions],
    counters: nextCounters,
  };
}

export type ReturnSaleOptions = {
  mode?: "refund" | "credit";
  account?: Wallet;
  note?: string;
};

export function returnSale(
  book: LedgerBook,
  txId: string,
  options?: ReturnSaleOptions,
): LedgerBook {
  const target = book.transactions.find((t) => t.id === txId);
  if (!target || target.type !== "Sale" || target.status === "Returned") {
    throw Error("Only active sales can be returned");
  }
  const now = new Date().toISOString();

  // Sum ALL matching lines for each product (not just the first via .find())
  const nextProducts = book.products.map((p) => {
    if (p.trackStock === false) return p;
    const qtySum = target.lines
      .filter((l) => l.productId === p.id)
      .reduce((s, l) => s + l.qty, 0);
    return qtySum > 0
      ? { ...p, stock: Number((p.stock + qtySum).toFixed(3)), updatedAt: now }
      : p;
  });

  const paidSoFar = Math.max(0, target.paidMinor);
  const mode = options?.mode || "refund";
  if (paidSoFar > 0 && mode === "credit" && !target.partyId) {
    throw Error("Walk-in sales cannot keep store credit; choose a refund account instead");
  }

  let nextCounters = seedCountersFromBook(book);
  let refundTx: Transaction | undefined;
  let returnSettlement: Transaction["returnSettlement"];

  if (paidSoFar > 0) {
    if (mode === "credit") {
      returnSettlement = {
        mode: "credit",
        amountMinor: paidSoFar,
        settledAt: now,
      };
    } else {
      const paymentsForSale = book.transactions.filter(
        (t) =>
          t.type === "Payment" &&
          (t.paymentKind || "Payment") === "Payment" &&
          (t.refTxId === target.id || t.allocations?.some((a) => a.txId === target.id)),
      );
      const refundAccount =
        options?.account ||
        ((target.initialPaidMinor ?? 0) === 0 && paymentsForSale.length
          ? paymentsForSale[0].account
          : target.account);
      const alloc = allocateNumber({ ...book, counters: nextCounters }, "REF");
      nextCounters = alloc.counters;
      refundTx = {
        id: newId("tx"),
        number: alloc.number,
        date: todayISO(),
        type: "Payment",
        paymentKind: "Refund",
        status: "Paid",
        partyId: target.partyId,
        partyName: target.partyName,
        partyPhone: target.partyPhone,
        lines: [],
        shippingChargedMinor: 0,
        courierCostMinor: 0,
        commissionMinor: 0,
        packagingCostMinor: 0,
        discountMinor: 0,
        taxMinor: 0,
        subtotalMinor: paidSoFar,
        totalMinor: paidSoFar,
        paidMinor: paidSoFar,
        allocations: [{ txId: target.id, amountMinor: paidSoFar }],
        cogsMinor: 0,
        account: refundAccount,
        note: options?.note?.trim() || `Refund for returned ${target.number}`,
        refTxId: target.id,
        createdAt: now,
        updatedAt: now,
      };
      returnSettlement = {
        mode: "refund",
        amountMinor: paidSoFar,
        account: refundAccount,
        paymentTxId: refundTx.id,
        settledAt: now,
      };
    }
  }

  const updatedTransactions = book.transactions.map((t) =>
    t.id === txId
      ? {
          ...t,
          status: "Returned" as const,
          returnSettlement: returnSettlement || t.returnSettlement,
          updatedAt: now,
        }
      : t,
  );

  return {
    ...book,
    rev: book.rev + 1,
    updatedAt: now,
    products: nextProducts,
    transactions: refundTx ? [refundTx, ...updatedTransactions] : updatedTransactions,
    counters: nextCounters,
  };
}

export function applyCustomerCredit(
  book: LedgerBook,
  customerKey: string,
  txId: string,
  amountMinor: number,
  note?: string,
): LedgerBook {
  const target = book.transactions.find(
    (t) => t.id === txId && t.type === "Sale" && t.status !== "Returned" && t.partyId === customerKey,
  );
  if (!target) throw Error("Customer invoice not found");
  const available = getCustomerCreditBalance(book, customerKey);
  const due = Math.max(0, target.totalMinor - target.paidMinor);
  if (amountMinor <= 0 || amountMinor > available || amountMinor > due) {
    throw Error("Invalid credit amount");
  }
  const now = new Date().toISOString();
  const { number: crdNumber, counters: nextCounters } = allocateNumber(book, "CRD");

  const creditTx: Transaction = {
    id: newId("tx"),
    number: crdNumber,
    date: todayISO(),
    type: "Payment",
    paymentKind: "CreditApply",
    status: "Paid",
    partyId: target.partyId,
    partyName: target.partyName,
    partyPhone: target.partyPhone,
    lines: [],
    shippingChargedMinor: 0,
    courierCostMinor: 0,
    commissionMinor: 0,
    packagingCostMinor: 0,
    discountMinor: 0,
    taxMinor: 0,
    subtotalMinor: amountMinor,
    totalMinor: amountMinor,
    paidMinor: amountMinor,
    allocations: [{ txId: target.id, amountMinor }],
    cogsMinor: 0,
    account: target.account,
    note: note?.trim() || `Store credit applied to ${target.number}`,
    refTxId: target.id,
    createdAt: now,
    updatedAt: now,
  };

  const nextTransactions = book.transactions.map((t) => {
    if (t.id !== txId) return t;
    const paidMinor = t.paidMinor + amountMinor;
    return {
      ...t,
      paidMinor,
      creditAppliedMinor: (t.creditAppliedMinor || 0) + amountMinor,
      status: statusForPaid(paidMinor, t.totalMinor),
      updatedAt: now,
    };
  });

  return {
    ...book,
    rev: book.rev + 1,
    updatedAt: now,
    transactions: [creditTx, ...nextTransactions],
    counters: nextCounters,
  };
}

export function refundCustomerCredit(
  book: LedgerBook,
  customerKey: string,
  amountMinor: number,
  account: Wallet,
  note?: string,
): LedgerBook {
  const available = getCustomerCreditBalance(book, customerKey);
  if (amountMinor <= 0 || amountMinor > available) {
    throw Error("Invalid refund amount");
  }
  const party = book.parties.find((p) => p.id === customerKey);
  const now = new Date().toISOString();
  const { number: refNumber, counters: nextCounters } = allocateNumber(book, "REF");

  const refundTx: Transaction = {
    id: newId("tx"),
    number: refNumber,
    date: todayISO(),
    type: "Payment",
    paymentKind: "CreditRefund",
    status: "Paid",
    partyId: customerKey,
    partyName: party?.name || "Customer",
    partyPhone: party?.phone,
    lines: [],
    shippingChargedMinor: 0,
    courierCostMinor: 0,
    commissionMinor: 0,
    packagingCostMinor: 0,
    discountMinor: 0,
    taxMinor: 0,
    subtotalMinor: amountMinor,
    totalMinor: amountMinor,
    paidMinor: amountMinor,
    cogsMinor: 0,
    account,
    note: note?.trim() || "Refund of customer store credit",
    createdAt: now,
    updatedAt: now,
  };

  return {
    ...book,
    rev: book.rev + 1,
    updatedAt: now,
    transactions: [refundTx, ...book.transactions],
    counters: nextCounters,
  };
}

export function orderProfitMinor(t: Transaction): number {
  if (t.type !== "Sale" || t.status === "Returned") return 0;
  const netSales =
    t.subtotalMinor + t.shippingChargedMinor - t.discountMinor;
  const orderCosts =
    t.courierCostMinor + t.commissionMinor + t.packagingCostMinor;
  return netSales - t.cogsMinor - orderCosts;
}

export type DayPoint = {
  date: string;
  revenueMinor: number;
  profitMinor: number;
  expensesMinor: number;
  cashFlowMinor: number;
  txCount: number;
};

export function computeSummary(book: LedgerBook, fromDate = "0000", toDate = "9999") {
  const periodTx = book.transactions.filter(
    (t) => t.date >= fromDate && t.date <= toDate,
  );

  let revenueMinor = 0;
  let cogsMinor = 0;
  let orderCostsMinor = 0;
  let expensesMinor = 0;
  const channelTotals = new Map<Channel, number>();

  for (const t of periodTx) {
    if (t.type === "Sale" && t.status !== "Returned") {
      const net = t.subtotalMinor + t.shippingChargedMinor - t.discountMinor;
      revenueMinor += net;
      cogsMinor += t.cogsMinor;
      orderCostsMinor +=
        t.courierCostMinor + t.commissionMinor + t.packagingCostMinor;
      const ch = normalizeChannel(t.channel);
      channelTotals.set(ch, (channelTotals.get(ch) || 0) + t.totalMinor);
    } else if (t.type === "Expense") {
      expensesMinor += t.totalMinor;
    }
  }

  const grossProfitMinor = revenueMinor - cogsMinor;
  const netProfitMinor = grossProfitMinor - orderCostsMinor - expensesMinor;

  // All-time balances via v2 rules (billing-time paid once, later payments once,
  // legacy already-returned sales preserved, unmatched payments kept in cash).
  const { receivableMinor, payableMinor, walletBalances, cashTotalMinor } =
    computeV2Balances(book);
  const allocatedByTx = getAllocatedSumByTx(book.transactions);

  const inventoryValueMinor = book.products.reduce(
    (sum, p) => sum + Math.round(p.stock * p.costMinor),
    0,
  );

  // Daily chart points
  const byId = new Map(book.transactions.map((t) => [t.id, t]));
  const byDay = new Map<string, DayPoint>();
  for (const t of periodTx) {
    if (t.type === "Order") continue;
    // Skip legacy already-returned sales (their billing-time cash was excluded in v1)
    if (t.type === "Sale" && t.status === "Returned" && !t.returnSettlement) continue;
    const p = byDay.get(t.date) || {
      date: t.date,
      revenueMinor: 0,
      profitMinor: 0,
      expensesMinor: 0,
      cashFlowMinor: 0,
      txCount: 0,
    };
    p.txCount += 1;
    if (t.type === "Sale") {
      const costs = t.courierCostMinor + t.commissionMinor + t.packagingCostMinor;
      const initialCash = getInitialCashPaid(t, allocatedByTx);
      if (t.status !== "Returned") {
        const net = t.subtotalMinor + t.shippingChargedMinor - t.discountMinor;
        p.revenueMinor += net;
        p.profitMinor += net - t.cogsMinor - costs;
        p.expensesMinor += t.cogsMinor + costs;
      }
      // Include billing-time cash once on the sale's date (for active sales AND v2-settled returns)
      p.cashFlowMinor += initialCash - costs;
    } else if (t.type === "Expense") {
      p.profitMinor -= t.totalMinor;
      p.expensesMinor += t.totalMinor;
      p.cashFlowMinor -= t.paidMinor;
    } else if (t.type === "Purchase") {
      p.cashFlowMinor -= getInitialCashPaid(t, allocatedByTx);
    } else if (t.type === "Payment") {
      const kind = t.paymentKind || "Payment";
      if (kind === "CreditApply") {
        // Non-cash credit application
      } else if (kind === "Refund" || kind === "CreditRefund") {
        p.cashFlowMinor -= t.paidMinor;
      } else {
        const firstTargetId = t.allocations?.[0]?.txId || t.refTxId;
        const ref = firstTargetId ? byId.get(firstTargetId) : undefined;
        p.cashFlowMinor += ref?.type === "Purchase" ? -t.paidMinor : t.paidMinor;
      }
    }
    byDay.set(t.date, p);
  }

  const series = [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date));
  const channels = [...channelTotals.entries()].sort((a, b) => b[1] - a[1]);

  return {
    periodTx,
    revenueMinor,
    cogsMinor,
    orderCostsMinor,
    expensesMinor,
    grossProfitMinor,
    netProfitMinor,
    receivableMinor,
    payableMinor,
    inventoryValueMinor,
    cashTotalMinor,
    walletBalances,
    series,
    channels,
  };
}

export type SupplierLedger = {
  key: string;
  partyId?: string;
  name: string;
  kind: PartyKind;
  phone?: string;
  email?: string;
  address?: string;
  totalPurchasedMinor: number;
  paidMinor: number;
  balanceDueMinor: number;
  bills: Transaction[];
  payments: Transaction[];
};

export function computeSupplierLedgers(book: LedgerBook): SupplierLedger[] {
  const map = new Map<string, SupplierLedger>();

  for (const p of book.parties) {
    if (!isSupplierKind(p.kind)) continue;
    map.set(p.id, {
      key: p.id,
      partyId: p.id,
      name: p.name,
      kind: p.kind,
      phone: p.phone,
      email: p.email,
      address: p.address,
      totalPurchasedMinor: 0,
      paidMinor: 0,
      balanceDueMinor: 0,
      bills: [],
      payments: [],
    });
  }

  const purchaseTxIds = new Map<string, string>();
  for (const t of book.transactions) {
    if (t.type !== "Purchase") continue;
    const key = t.partyId && map.has(t.partyId) ? t.partyId : t.partyId || "general-supplier";
    purchaseTxIds.set(t.id, key);
    let entry = map.get(key);
    if (!entry) {
      entry = {
        key,
        partyId: t.partyId,
        name: t.partyName || "General Supplier",
        kind: "Supplier",
        phone: t.partyPhone,
        totalPurchasedMinor: 0,
        paidMinor: 0,
        balanceDueMinor: 0,
        bills: [],
        payments: [],
      };
      map.set(key, entry);
    }
    entry.bills.push(t);
    entry.totalPurchasedMinor += t.totalMinor;
    entry.paidMinor += t.paidMinor;
    entry.balanceDueMinor += Math.max(0, t.totalMinor - t.paidMinor);
  }

  for (const t of book.transactions) {
    if (t.type !== "Payment") continue;
    const seenKeys = new Set<string>();
    for (const a of getPaymentAllocations(t)) {
      const key = purchaseTxIds.get(a.txId);
      if (key && map.has(key) && !seenKeys.has(key)) {
        seenKeys.add(key);
        map.get(key)!.payments.push(t);
      }
    }
  }

  return [...map.values()].sort(
    (a, b) =>
      b.balanceDueMinor - a.balanceDueMinor ||
      b.totalPurchasedMinor - a.totalPurchasedMinor ||
      a.name.localeCompare(b.name),
  );
}

export function settleSupplierAccount(
  book: LedgerBook,
  supplierKey: string,
  amountMinor: number,
  account: Wallet,
  note?: string,
): LedgerBook {
  const unpaid = book.transactions
    .filter(
      (t) =>
        t.type === "Purchase" &&
        (t.partyId || "general-supplier") === supplierKey &&
        t.totalMinor > t.paidMinor,
    )
    .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));

  const totalDue = unpaid.reduce((s, t) => s + (t.totalMinor - t.paidMinor), 0);
  if (!unpaid.length || totalDue <= 0) {
    throw Error("No pending balance for this supplier");
  }
  if (amountMinor <= 0 || amountMinor > totalDue) {
    throw Error("Invalid payment amount");
  }

  let remaining = amountMinor;
  const now = new Date().toISOString();
  const settledBills: string[] = [];
  const allocations: PaymentAllocation[] = [];
  const appliedByTx = new Map<string, number>();
  // Allocate FIFO (oldest unpaid bill first)
  for (const u of unpaid) {
    if (remaining <= 0) break;
    const due = u.totalMinor - u.paidMinor;
    const apply = Math.min(due, remaining);
    remaining -= apply;
    settledBills.push(u.number);
    allocations.push({ txId: u.id, amountMinor: apply });
    appliedByTx.set(u.id, apply);
  }
  const nextTx = book.transactions.map((t) => {
    const apply = appliedByTx.get(t.id);
    if (!apply) return t;
    const paidMinor = t.paidMinor + apply;
    return {
      ...t,
      paidMinor,
      status: paidMinor >= t.totalMinor ? ("Paid" as const) : ("Partial" as const),
      updatedAt: now,
    };
  });

  const primaryBill = unpaid[0];
  const { number: payNumber, counters: nextCounters } = allocateNumber(book, "PAY");
  const payment: Transaction = {
    id: newId("tx"),
    number: payNumber,
    date: todayISO(),
    type: "Payment",
    paymentKind: "Payment",
    status: "Paid",
    partyId: primaryBill.partyId,
    partyName: primaryBill.partyName,
    lines: [],
    shippingChargedMinor: 0,
    courierCostMinor: 0,
    commissionMinor: 0,
    packagingCostMinor: 0,
    discountMinor: 0,
    taxMinor: 0,
    subtotalMinor: amountMinor,
    totalMinor: amountMinor,
    paidMinor: amountMinor,
    allocations,
    cogsMinor: 0,
    account,
    note: note?.trim() || `Supplier payment (${settledBills.join(", ")})`,
    refTxId: primaryBill.id,
    createdAt: now,
    updatedAt: now,
  };

  return {
    ...book,
    rev: book.rev + 1,
    updatedAt: now,
    transactions: [payment, ...nextTx],
    counters: nextCounters,
  };
}

export type CustomerLedger = {
  key: string;
  partyId?: string;
  customerCode: string;
  name: string;
  kind: PartyKind;
  phone?: string;
  email?: string;
  address?: string;
  totalBilledMinor: number;
  paidMinor: number;
  balanceDueMinor: number;
  creditBalanceMinor: number;
  orderCount: number;
  lastOrderDate?: string;
  orders: Transaction[];
  payments: Transaction[];
};

export function computeCustomerLedgers(book: LedgerBook): CustomerLedger[] {
  const map = new Map<string, CustomerLedger>();

  for (const p of book.parties) {
    if (!isCustomerKind(p.kind)) continue;
    map.set(p.id, {
      key: p.id,
      partyId: p.id,
      customerCode: getPartyCustomerCode(p),
      name: p.name,
      kind: p.kind,
      phone: p.phone,
      email: p.email,
      address: p.address,
      totalBilledMinor: 0,
      paidMinor: 0,
      balanceDueMinor: 0,
      creditBalanceMinor: getCustomerCreditBalance(book, p.id),
      orderCount: 0,
      orders: [],
      payments: [],
    });
  }

  const saleTxIds = new Map<string, string>();
  for (const t of book.transactions) {
    if (t.type !== "Sale" && t.type !== "Order") continue;
    const key = t.partyId && map.has(t.partyId) ? t.partyId : t.partyId || "";
    if (!key) continue; // Walk-in sales without customer account stay in general sales list
    saleTxIds.set(t.id, key);
    let entry = map.get(key);
    if (!entry) {
      const party = book.parties.find((p) => p.id === key);
      entry = {
        key,
        partyId: party?.id || t.partyId,
        customerCode: party ? getPartyCustomerCode(party) : `CUST-${key.slice(-4).toUpperCase()}`,
        name: party?.name || t.partyName || "Customer",
        kind: party?.kind || "Customer",
        phone: party?.phone || t.partyPhone,
        email: party?.email,
        address: party?.address,
        totalBilledMinor: 0,
        paidMinor: 0,
        balanceDueMinor: 0,
        creditBalanceMinor: getCustomerCreditBalance(book, key),
        orderCount: 0,
        orders: [],
        payments: [],
      };
      map.set(key, entry);
    }
    entry.orders.push(t);
    entry.orderCount += 1;
    if (!entry.lastOrderDate || t.date > entry.lastOrderDate) {
      entry.lastOrderDate = t.date;
    }
    if (t.type === "Sale" && t.status !== "Returned") {
      entry.totalBilledMinor += t.totalMinor;
      entry.paidMinor += t.paidMinor;
      entry.balanceDueMinor += Math.max(0, t.totalMinor - t.paidMinor);
    }
  }

  for (const t of book.transactions) {
    if (t.type !== "Payment") continue;
    const seenKeys = new Set<string>();
    const allocs = getPaymentAllocations(t);
    if (allocs.length) {
      for (const a of allocs) {
        const key = saleTxIds.get(a.txId);
        if (key && map.has(key) && !seenKeys.has(key)) {
          seenKeys.add(key);
          map.get(key)!.payments.push(t);
        }
      }
    } else if (t.partyId && map.has(t.partyId) && t.paymentKind === "CreditRefund") {
      map.get(t.partyId)!.payments.push(t);
    }
  }

  return [...map.values()].sort(
    (a, b) =>
      b.balanceDueMinor - a.balanceDueMinor ||
      (b.lastOrderDate || "").localeCompare(a.lastOrderDate || "") ||
      b.totalBilledMinor - a.totalBilledMinor ||
      a.name.localeCompare(b.name),
  );
}

export function settleCustomerAccount(
  book: LedgerBook,
  customerKey: string,
  amountMinor: number,
  account: Wallet,
  note?: string,
): LedgerBook {
  const unpaid = book.transactions
    .filter(
      (t) =>
        t.type === "Sale" &&
        t.status !== "Returned" &&
        t.partyId === customerKey &&
        t.totalMinor > t.paidMinor,
    )
    .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));

  const totalDue = unpaid.reduce((s, t) => s + (t.totalMinor - t.paidMinor), 0);
  if (!unpaid.length || totalDue <= 0) {
    throw Error("No pending balance for this customer");
  }
  if (amountMinor <= 0 || amountMinor > totalDue) {
    throw Error("Invalid payment amount");
  }

  let remaining = amountMinor;
  const now = new Date().toISOString();
  const settledInvoices: string[] = [];
  const allocations: PaymentAllocation[] = [];
  const appliedByTx = new Map<string, number>();
  // Allocate FIFO (oldest unpaid invoice first)
  for (const u of unpaid) {
    if (remaining <= 0) break;
    const due = u.totalMinor - u.paidMinor;
    const apply = Math.min(due, remaining);
    remaining -= apply;
    settledInvoices.push(u.number);
    allocations.push({ txId: u.id, amountMinor: apply });
    appliedByTx.set(u.id, apply);
  }
  const nextTx = book.transactions.map((t) => {
    const apply = appliedByTx.get(t.id);
    if (!apply) return t;
    const paidMinor = t.paidMinor + apply;
    return {
      ...t,
      paidMinor,
      status: paidMinor >= t.totalMinor ? ("Paid" as const) : ("Partial" as const),
      updatedAt: now,
    };
  });

  const primarySale = unpaid[0];
  const { number: payNumber, counters: nextCounters } = allocateNumber(book, "PAY");
  const payment: Transaction = {
    id: newId("tx"),
    number: payNumber,
    date: todayISO(),
    type: "Payment",
    paymentKind: "Payment",
    status: "Paid",
    partyId: primarySale.partyId,
    partyName: primarySale.partyName,
    partyPhone: primarySale.partyPhone,
    lines: [],
    shippingChargedMinor: 0,
    courierCostMinor: 0,
    commissionMinor: 0,
    packagingCostMinor: 0,
    discountMinor: 0,
    taxMinor: 0,
    subtotalMinor: amountMinor,
    totalMinor: amountMinor,
    paidMinor: amountMinor,
    allocations,
    cogsMinor: 0,
    account,
    note: note?.trim() || `Customer payment (${settledInvoices.join(", ")})`,
    refTxId: primarySale.id,
    createdAt: now,
    updatedAt: now,
  };

  return {
    ...book,
    rev: book.rev + 1,
    updatedAt: now,
    transactions: [payment, ...nextTx],
    counters: nextCounters,
  };
}
