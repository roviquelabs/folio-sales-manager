import { newId, todayISO } from "./money.ts";
import {
  TRASH_RETENTION_DAYS,
  type BusinessProfile,
  type Channel,
  type LedgerBook,
  type OrderLine,
  type Party,
  type PartyKind,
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
    version: 1,
    rev: 1,
    updatedAt: now,
    profile,
    products: [],
    parties: [],
    transactions: [],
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

export function nextNumber(book: LedgerBook, prefix: string): string {
  const count = book.transactions.filter((t) => t.number.startsWith(prefix)).length + 1;
  return `${prefix}-${String(count).padStart(4, "0")}`;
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
  if (input.id) {
    const idx = nextProducts.findIndex((p) => p.id === input.id);
    if (idx < 0) throw Error("Product not found");
    nextProducts[idx] = {
      ...input,
      id: input.id,
      name,
      variant,
      sku,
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
      trackStock,
      updatedAt: now,
    });
  }
  return {
    ...book,
    rev: book.rev + 1,
    updatedAt: now,
    products: nextProducts,
  };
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
    trash: [entry, ...activeTrashItems(book, nowMs)],
  };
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

  const nextProducts = book.products.map((p) => {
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
      return {
        ...p,
        stock: Math.max(0, Number((p.stock - qtySum).toFixed(3))),
        updatedAt: nowIso,
      };
    }
    return p;
  });

  const relatedPayments = book.transactions.filter(
    (t) => t.type === "Payment" && t.refTxId === txId,
  );
  const removedIds = new Set([txId, ...relatedPayments.map((p) => p.id)]);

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
    transactions: book.transactions.filter((t) => !removedIds.has(t.id)),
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
      trash: remainingTrash,
    };
  }

  const tx = entry.transaction;
  const nextProducts = book.products.map((p) => ({ ...p }));
  for (const l of tx.lines) {
    const prod = nextProducts.find((p) => p.id === l.productId);
    if (!prod || prod.trackStock === false) continue;
    if (tx.type === "Sale" && tx.status !== "Returned") {
      if (prod.stock < l.qty) {
        throw Error(`Not enough stock to restore ${tx.number} (${prod.name})`);
      }
      prod.stock = Number((prod.stock - l.qty).toFixed(3));
      prod.updatedAt = nowIso;
    } else if (tx.type === "Purchase") {
      prod.stock = Number((prod.stock + l.qty).toFixed(3));
      prod.updatedAt = nowIso;
    }
  }

  const restoredTxs = [
    ...(entry.relatedPayments || []),
    tx,
    ...book.transactions,
  ].sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return {
    ...book,
    rev: book.rev + 1,
    updatedAt: nowIso,
    products: nextProducts,
    transactions: restoredTxs,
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
    note?: string;
    fromOrderId?: string;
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
      if (prod.stock < l.qty) throw Error(`Insufficient stock for ${prod.name}`);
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
  const paidMinor =
    input.type === "Order"
      ? 0
      : Math.min(totalMinor, input.paidMinor ?? totalMinor);
  const status =
    input.type === "Order"
      ? "Unbilled"
      : paidMinor >= totalMinor
        ? "Paid"
        : paidMinor > 0
          ? "Partial"
          : "Credit";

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

  const tx: Transaction = {
    id: newId("tx"),
    number: nextNumber(book, input.type === "Order" ? "ORD" : "INV"),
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
    cogsMinor: input.type === "Sale" ? cogsMinor : 0,
    account: input.account,
    note: input.note?.trim() || undefined,
    refTxId: input.fromOrderId,
    createdAt: now,
    updatedAt: now,
  };

  let transactions = [tx, ...book.transactions];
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
        existing = {
          id: newId("item"),
          name: itemLabel,
          sku: generateSku(itemLabel, nextProducts),
          category: "Raw Material",
          unit: "pcs",
          costMinor: unitMinor,
          priceMinor: 0,
          taxRate: 0,
          stock: 0,
          minStock: 0,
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

  const tx: Transaction = {
    id: newId("tx"),
    number: nextNumber(book, "PUR"),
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
    cogsMinor: 0,
    account: input.account,
    note: input.note?.trim() || undefined,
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
  const tx: Transaction = {
    id: newId("tx"),
    number: nextNumber(book, "EXP"),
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
  };
}

export function updateSaleOrOrder(
  book: LedgerBook,
  input: Parameters<typeof recordSaleOrOrder>[1] & { id: string },
): LedgerBook {
  const oldIdx = book.transactions.findIndex((t) => t.id === input.id);
  if (oldIdx < 0) throw Error("Record not found");
  const oldTx = book.transactions[oldIdx];
  const now = new Date().toISOString();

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
  });
  const [createdTx, ...restTxs] = next.transactions;
  const updatedTx: Transaction = {
    ...createdTx,
    id: oldTx.id,
    number: oldTx.number,
    createdAt: oldTx.createdAt,
    refTxId: oldTx.refTxId,
    status: oldTx.status === "Returned" ? "Returned" : createdTx.status,
    updatedAt: now,
  };
  const transactions = [...restTxs];
  transactions.splice(oldIdx, 0, updatedTx);

  return {
    ...next,
    rev: book.rev + 1,
    updatedAt: now,
    transactions,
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

  const reversedProducts = book.products.map((p) => {
    if (p.trackStock === false) return p;
    const qtySum = oldTx.lines
      .filter((l) => l.productId === p.id)
      .reduce((s, l) => s + l.qty, 0);
    return qtySum > 0
      ? {
          ...p,
          stock: Math.max(0, Number((p.stock - qtySum).toFixed(3))),
          updatedAt: now,
        }
      : p;
  });

  const baseBook: LedgerBook = {
    ...book,
    products: reversedProducts,
    transactions: book.transactions.filter((t) => t.id !== input.id),
  };

  const next = recordPurchase(baseBook, input);
  const [createdTx, ...restTxs] = next.transactions;
  const updatedTx: Transaction = {
    ...createdTx,
    id: oldTx.id,
    number: oldTx.number,
    createdAt: oldTx.createdAt,
    updatedAt: now,
  };
  const transactions = [...restTxs];
  transactions.splice(oldIdx, 0, updatedTx);

  return {
    ...next,
    rev: book.rev + 1,
    updatedAt: now,
    transactions,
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

  const payment: Transaction = {
    id: newId("tx"),
    number: nextNumber(book, "PAY"),
    date: todayISO(),
    type: "Payment",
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
  };
}

export function returnSale(book: LedgerBook, txId: string): LedgerBook {
  const target = book.transactions.find((t) => t.id === txId);
  if (!target || target.type !== "Sale" || target.status === "Returned") {
    throw Error("Only active sales can be returned");
  }
  const now = new Date().toISOString();
  const nextProducts = book.products.map((p) => {
    if (p.trackStock === false) return p;
    const line = target.lines.find((l) => l.productId === p.id);
    return line
      ? { ...p, stock: Number((p.stock + line.qty).toFixed(3)), updatedAt: now }
      : p;
  });

  return {
    ...book,
    rev: book.rev + 1,
    updatedAt: now,
    products: nextProducts,
    transactions: book.transactions.map((t) =>
      t.id === txId ? { ...t, status: "Returned", updatedAt: now } : t,
    ),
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
      const ch = t.channel || "In store";
      channelTotals.set(ch, (channelTotals.get(ch) || 0) + t.totalMinor);
    } else if (t.type === "Expense") {
      expensesMinor += t.totalMinor;
    }
  }

  const grossProfitMinor = revenueMinor - cogsMinor;
  const netProfitMinor = grossProfitMinor - orderCostsMinor - expensesMinor;

  // All-time balances
  let receivableMinor = 0;
  let payableMinor = 0;
  const walletBalances: Record<Wallet, number> = {
    Cash: 0,
    Bank: 0,
    UPI: 0,
    Wallet: 0,
  };

  for (const t of book.transactions) {
    if (t.type === "Sale" && t.status !== "Returned") {
      receivableMinor += Math.max(0, t.totalMinor - t.paidMinor);
      const initialPaid = t.paidMinor;
      walletBalances[t.account] += initialPaid;
      walletBalances[t.account] -=
        t.courierCostMinor + t.commissionMinor + t.packagingCostMinor;
    } else if (t.type === "Purchase") {
      payableMinor += Math.max(0, t.totalMinor - t.paidMinor);
      walletBalances[t.account] -= t.paidMinor;
    } else if (t.type === "Expense") {
      walletBalances[t.account] -= t.paidMinor;
    } else if (t.type === "Payment") {
      const ref = book.transactions.find((x) => x.id === t.refTxId);
      if (ref?.type === "Sale") walletBalances[t.account] += t.paidMinor;
      else if (ref?.type === "Purchase") walletBalances[t.account] -= t.paidMinor;
    }
  }

  const inventoryValueMinor = book.products.reduce(
    (sum, p) => sum + Math.round(p.stock * p.costMinor),
    0,
  );
  const cashTotalMinor = Object.values(walletBalances).reduce((a, b) => a + b, 0);

  // Daily chart points
  const byDay = new Map<string, DayPoint>();
  for (const t of periodTx) {
    if (t.type === "Order" || t.status === "Returned") continue;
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
      const net = t.subtotalMinor + t.shippingChargedMinor - t.discountMinor;
      const costs = t.courierCostMinor + t.commissionMinor + t.packagingCostMinor;
      p.revenueMinor += net;
      p.profitMinor += net - t.cogsMinor - costs;
      p.expensesMinor += t.cogsMinor + costs;
      p.cashFlowMinor += t.paidMinor - costs;
    } else if (t.type === "Expense") {
      p.profitMinor -= t.totalMinor;
      p.expensesMinor += t.totalMinor;
      p.cashFlowMinor -= t.paidMinor;
    } else if (t.type === "Purchase") {
      p.cashFlowMinor -= t.paidMinor;
    } else if (t.type === "Payment") {
      const ref = book.transactions.find((x) => x.id === t.refTxId);
      p.cashFlowMinor += ref?.type === "Purchase" ? -t.paidMinor : t.paidMinor;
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
    const refKey = t.refTxId ? purchaseTxIds.get(t.refTxId) : undefined;
    if (refKey && map.has(refKey)) {
      map.get(refKey)!.payments.push(t);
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
  const nextTx = book.transactions.map((t) => {
    const idx = unpaid.findIndex((u) => u.id === t.id);
    if (idx < 0 || remaining <= 0) return t;
    const due = t.totalMinor - t.paidMinor;
    const apply = Math.min(due, remaining);
    remaining -= apply;
    settledBills.push(t.number);
    const paidMinor = t.paidMinor + apply;
    return {
      ...t,
      paidMinor,
      status: paidMinor >= t.totalMinor ? ("Paid" as const) : ("Partial" as const),
      updatedAt: now,
    };
  });

  const primaryBill = unpaid[0];
  const payment: Transaction = {
    id: newId("tx"),
    number: nextNumber(book, "PAY"),
    date: todayISO(),
    type: "Payment",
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
    const refKey = t.refTxId ? saleTxIds.get(t.refTxId) : undefined;
    if (refKey && map.has(refKey)) {
      map.get(refKey)!.payments.push(t);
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
  const nextTx = book.transactions.map((t) => {
    const idx = unpaid.findIndex((u) => u.id === t.id);
    if (idx < 0 || remaining <= 0) return t;
    const due = t.totalMinor - t.paidMinor;
    const apply = Math.min(due, remaining);
    remaining -= apply;
    settledInvoices.push(t.number);
    const paidMinor = t.paidMinor + apply;
    return {
      ...t,
      paidMinor,
      status: paidMinor >= t.totalMinor ? ("Paid" as const) : ("Partial" as const),
      updatedAt: now,
    };
  });

  const primarySale = unpaid[0];
  const payment: Transaction = {
    id: newId("tx"),
    number: nextNumber(book, "PAY"),
    date: todayISO(),
    type: "Payment",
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
  };
}
