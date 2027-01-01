import { newId } from "./money.ts";
import { migrateBookToV2, seedCountersFromBook } from "./migration.ts";
import type {
  LedgerBook,
  Party,
  Product,
  StockAdjustment,
  SyncConflict,
  SyncTombstone,
  Transaction,
} from "./types.ts";

function stableJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => k !== "updatedAt" && k !== "stock" && obj[k] !== undefined)
    .sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableJson(obj[k])}`).join(",")}}`;
}

function recordsEqual(a: unknown, b: unknown): boolean {
  return stableJson(a) === stableJson(b);
}

function txRecordsEqual(a: Transaction, b: Transaction): boolean {
  const stripDerived = (t: Transaction) => ({
    ...t,
    // paidMinor/status/creditAppliedMinor are recomputed after merging payments
    paidMinor: undefined,
    status: t.status === "Returned" || t.status === "Unbilled" ? t.status : undefined,
    creditAppliedMinor: undefined,
  });
  return recordsEqual(stripDerived(a), stripDerived(b));
}

function stableIdForConflict(kind: SyncConflict["kind"], entityType: SyncConflict["entityType"], entityId: string, a?: unknown, b?: unknown): string {
  const sig = `${kind}:${entityType}:${entityId}:${a ? stableJson(a).length : 0}:${b ? stableJson(b).length : 0}`;
  return `cf_${sig.replace(/[^a-zA-Z0-9:_-]/g, "")}`;
}

function makeConflict(
  partial: Omit<SyncConflict, "id" | "createdAt"> & { id?: string },
): SyncConflict {
  return {
    ...partial,
    id: partial.id || newId("conflict"),
    createdAt: new Date().toISOString(),
  };
}

function mergeStockAdjustments(
  a?: StockAdjustment[],
  b?: StockAdjustment[],
): StockAdjustment[] {
  const map = new Map<string, StockAdjustment>();
  for (const adj of [...(a || []), ...(b || [])]) {
    if (!map.has(adj.id)) map.set(adj.id, adj);
  }
  return [...map.values()];
}

function mergeResolvedIds(a?: string[], b?: string[]): string[] {
  return Array.from(new Set([...(a || []), ...(b || [])]));
}

function mergeCounters(
  a?: Record<string, number>,
  b?: Record<string, number>,
): Record<string, number> {
  const out: Record<string, number> = { ...(a || {}) };
  for (const [k, v] of Object.entries(b || {})) {
    const prev = out[k] || 0;
    if (v > prev) out[k] = v;
  }
  return out;
}

function mergeTombstones(
  a?: SyncTombstone[],
  b?: SyncTombstone[],
): SyncTombstone[] {
  const map = new Map<string, SyncTombstone>();
  for (const t of [...(a || []), ...(b || [])]) {
    const key = `${t.kind}:${t.id}`;
    const prev = map.get(key);
    if (!prev || t.deletedAt > prev.deletedAt) {
      map.set(key, t);
    }
  }
  return [...map.values()];
}

function mergeTrash(local: LedgerBook, remote: LedgerBook) {
  const map = new Map<string, NonNullable<LedgerBook["trash"]>[number]>();
  for (const entry of [...(local.trash || []), ...(remote.trash || [])]) {
    if (!map.has(entry.id)) map.set(entry.id, entry);
  }
  return [...map.values()];
}

/**
 * Derives each product's stock deterministically from openingStock +
 * purchases + returned sales - active sales, so two offline sales of the
 * same item both subtract accurately.
 */
function deriveOpeningStock(product: Product, book: LedgerBook): number {
  if (product.openingStock !== undefined) return product.openingStock;
  let purchased = 0;
  let sold = 0;
  for (const t of book.transactions) {
    const qty = t.lines
      .filter((l) => l.productId === product.id)
      .reduce((s, l) => s + l.qty, 0);
    if (qty <= 0) continue;
    if (t.type === "Purchase") purchased += qty;
    else if (t.type === "Sale" && t.status !== "Returned") sold += qty;
  }
  return Number((product.stock - purchased + sold).toFixed(3));
}

function recomputeStockFromMovements(
  products: Product[],
  transactions: Transaction[],
  adjustments: StockAdjustment[],
  localBook: LedgerBook,
  remoteBook: LedgerBook,
  conflicts: SyncConflict[],
  resolvedIds: Set<string>,
): Product[] {
  const localById = new Map(localBook.products.map((p) => [p.id, p]));
  const remoteById = new Map(remoteBook.products.map((p) => [p.id, p]));

  return products.map((p) => {
    if (p.trackStock === false) return p;
    const lp = localById.get(p.id);
    const rp = remoteById.get(p.id);
    let opening = p.openingStock;
    if (opening === undefined) {
      const lpOpen = lp ? deriveOpeningStock(lp, localBook) : undefined;
      const rpOpen = rp ? deriveOpeningStock(rp, remoteBook) : undefined;
      if (lpOpen !== undefined && rpOpen !== undefined && lpOpen !== rpOpen) {
        const cid = `opening_stock:${p.id}`;
        if (!resolvedIds.has(cid) && !conflicts.some((c) => c.id === cid)) {
          conflicts.push(
            makeConflict({
              id: cid,
              kind: "edit-conflict",
              entityType: "product",
              entityId: p.id,
              summary: `Opening stock for "${p.name}" is unknown and differs across devices (${lpOpen} vs ${rpOpen}). Please verify shelf count.`,
              localRecord: lp,
              remoteRecord: rp,
            }),
          );
        }
        return p;
      }
      opening = lpOpen ?? rpOpen ?? p.stock;
    }

    let purchased = 0;
    let activeSold = 0;
    for (const t of transactions) {
      const qty = t.lines
        .filter((l) => l.productId === p.id)
        .reduce((s, l) => s + l.qty, 0);
      if (qty <= 0) continue;
      if (t.type === "Purchase") purchased += qty;
      else if (t.type === "Sale" && t.status !== "Returned") activeSold += qty;
    }
    const adjDelta = adjustments
      .filter((a) => a.productId === p.id)
      .reduce((s, a) => s + a.delta, 0);
    const nextStock = Math.max(
      0,
      Number((opening + purchased - activeSold + adjDelta).toFixed(3)),
    );
    return {
      ...p,
      openingStock: opening,
      stock: nextStock,
    };
  });
}

function recomputeInvoiceTotalsAndFlag(
  transactions: Transaction[],
  conflicts: SyncConflict[],
): Transaction[] {
  const allocatedByTx = new Map<string, number>();
  const creditByTx = new Map<string, number>();
  const earnedCreditByParty = new Map<string, number>();
  const usedCreditByParty = new Map<string, number>();

  for (const t of transactions) {
    if (t.type === "Sale" && t.status === "Returned" && t.partyId && t.returnSettlement?.mode === "credit") {
      earnedCreditByParty.set(
        t.partyId,
        (earnedCreditByParty.get(t.partyId) || 0) + t.returnSettlement.amountMinor,
      );
    }
    if (t.type !== "Payment") continue;
    const kind = t.paymentKind || "Payment";
    if ((kind === "CreditApply" || kind === "CreditRefund") && t.partyId) {
      usedCreditByParty.set(
        t.partyId,
        (usedCreditByParty.get(t.partyId) || 0) + t.totalMinor,
      );
    }
    if (kind === "Payment" || kind === "CreditApply") {
      const allocs = t.allocations?.length
        ? t.allocations
        : t.refTxId
          ? [{ txId: t.refTxId, amountMinor: t.paidMinor }]
          : [];
      for (const a of allocs) {
        allocatedByTx.set(a.txId, (allocatedByTx.get(a.txId) || 0) + a.amountMinor);
        if (kind === "CreditApply") {
          creditByTx.set(a.txId, (creditByTx.get(a.txId) || 0) + a.amountMinor);
        }
      }
    }
  }

  // Flag double-spent store credit per customer
  for (const [partyId, used] of usedCreditByParty.entries()) {
    const earned = earnedCreditByParty.get(partyId) || 0;
    if (used > earned) {
      const key = `credit-overdraft:${partyId}`;
      if (!conflicts.some((c) => c.kind === "credit-overdraft" && c.entityId === partyId && c.summary.includes(key) || (c.kind === "credit-overdraft" && c.entityId === partyId))) {
        conflicts.push(
          makeConflict({
            kind: "credit-overdraft",
            entityType: "party",
            entityId: partyId,
            summary: "Store credit was used more than once on different devices. Please review this customer's payments.",
          }),
        );
      }
    }
  }

  return transactions.map((t) => {
    if (t.type !== "Sale" && t.type !== "Purchase") return t;
    if (t.type === "Sale" && t.status === "Returned") return t;

    const allocPaid = allocatedByTx.get(t.id) || 0;
    const allocCredit = creditByTx.get(t.id) || 0;
    const initialCash = t.initialPaidMinor ?? 0;
    const totalPaid = t.initialPaidMinor !== undefined ? initialCash + allocPaid : Math.max(t.paidMinor, allocPaid);

    if (totalPaid > t.totalMinor) {
      if (!conflicts.some((c) => c.kind === "overpayment" && c.entityId === t.id)) {
        conflicts.push(
          makeConflict({
            kind: "overpayment",
            entityType: "transaction",
            entityId: t.id,
            summary: `${t.number} received more than the total bill across offline devices. Please review payments.`,
          }),
        );
      }
    }

    const nextStatus =
      totalPaid >= t.totalMinor ? "Paid" : totalPaid > 0 ? "Partial" : "Credit";
    return {
      ...t,
      paidMinor: totalPaid,
      creditAppliedMinor: allocCredit || t.creditAppliedMinor,
      status: nextStatus,
    };
  });
}

function mergeConflictLists(a?: SyncConflict[], b?: SyncConflict[]): SyncConflict[] {
  const map = new Map<string, SyncConflict>();
  for (const c of [...(a || []), ...(b || [])]) {
    map.set(c.id, c);
  }
  return [...map.values()];
}

export function getOrCreateDeviceCode(): string {
  try {
    if (typeof localStorage !== "undefined") {
      const existing = localStorage.getItem("folioDeviceCode");
      if (existing && /^[A-Z0-9]{2,6}$/.test(existing)) return existing;
      const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
      const bytes = crypto.getRandomValues(new Uint8Array(6));
      const code = Array.from(bytes, (b) => chars[b % chars.length]).join("");
      localStorage.setItem("folioDeviceCode", code);
      return code;
    }
  } catch {
    // ignore storage errors
  }
  return "DEV001";
}

/**
 * Record-by-record merge of two LedgerBooks.
 * - Never trusts device clocks to pick a winner when both devices edit the same record.
 * - Never renames invoice numbers that may already have been shared.
 * - After a restore (syncEpoch mismatch), surfaces other device entries for review.
 * - Flags duplicate invoice numbers, overpayments, and double-spent store credit.
 */
export function mergeBooks(
  local: LedgerBook,
  remote: LedgerBook,
): { book: LedgerBook; conflicts: SyncConflict[]; changed: boolean } {
  const resolvedList = mergeResolvedIds(local.resolvedConflictIds, remote.resolvedConflictIds);
  const resolvedSet = new Set(resolvedList);
  const conflicts = mergeConflictLists(local.syncConflicts, remote.syncConflicts).filter(
    (c) => !resolvedSet.has(c.id),
  );
  const localEpoch = local.syncEpoch || 0;
  const remoteEpoch = remote.syncEpoch || 0;

  // Case A: Local restored a safety copy (higher syncEpoch). Keep local state and
  // surface any records present on remote that differ or are missing for review!
  if (localEpoch > remoteEpoch) {
    const localTxMap = new Map(local.transactions.map((t) => [t.id, t]));
    for (const rt of remote.transactions) {
      const lt = localTxMap.get(rt.id);
      if (!lt) {
        const cid = stableIdForConflict("restore-review", "transaction", rt.id, undefined, rt);
        if (!resolvedSet.has(cid) && !conflicts.some((c) => c.id === cid || (c.kind === "restore-review" && c.entityId === rt.id))) {
          conflicts.push(
            makeConflict({
              id: cid,
              kind: "restore-review",
              entityType: "transaction",
              entityId: rt.id,
              summary: `${rt.number} (${rt.type}) was saved on another device before restore. Keep or discard it?`,
              remoteRecord: rt,
            }),
          );
        }
      } else if (!txRecordsEqual(lt, rt)) {
        const cid = stableIdForConflict("restore-review", "transaction", rt.id, lt, rt);
        if (!resolvedSet.has(cid) && !conflicts.some((c) => c.id === cid || (c.kind === "restore-review" && c.entityId === rt.id))) {
          conflicts.push(
            makeConflict({
              id: cid,
              kind: "restore-review",
              entityType: "transaction",
              entityId: rt.id,
              summary: `${rt.number} (${rt.type}) has a different version on another device. Choose which to keep.`,
              localRecord: lt,
              remoteRecord: rt,
            }),
          );
        }
      }
    }
    const nextBook: LedgerBook = {
      ...local,
      syncConflicts: conflicts,
      resolvedConflictIds: resolvedList,
      counters: mergeCounters(local.counters, remote.counters),
    };
    return { book: nextBook, conflicts, changed: conflicts.length !== (local.syncConflicts?.length || 0) };
  }

  // Case B: Remote restored a safety copy (higher syncEpoch). Flip roles cleanly so
  // remote's restored state is base and local's newer entries are surfaced for review.
  if (remoteEpoch > localEpoch) {
    const flipped = mergeBooks(remote, local);
    return { ...flipped, changed: true };
  }

  // Normal record-by-record merge (same syncEpoch)
  const tombstones = mergeTombstones(local.tombstones, remote.tombstones);
  const deadProducts = new Set(tombstones.filter((t) => t.kind === "product").map((t) => t.id));
  const deadParties = new Set(tombstones.filter((t) => t.kind === "party").map((t) => t.id));
  const deadTxs = new Set(tombstones.filter((t) => t.kind === "transaction").map((t) => t.id));

  // Merge Products
  const localProdMap = new Map(local.products.map((p) => [p.id, p]));
  const remoteProdMap = new Map(remote.products.map((p) => [p.id, p]));
  const allProdIds = new Set([...localProdMap.keys(), ...remoteProdMap.keys()]);
  const mergedProducts: Product[] = [];
  for (const id of allProdIds) {
    if (deadProducts.has(id)) continue;
    const lp = localProdMap.get(id);
    const rp = remoteProdMap.get(id);
    if (lp && rp) {
      if (!recordsEqual(lp, rp)) {
        const cid = stableIdForConflict("edit-conflict", "product", id, lp, rp);
        if (!resolvedSet.has(cid) && !conflicts.some((c) => c.id === cid || (c.kind === "edit-conflict" && c.entityType === "product" && c.entityId === id))) {
          conflicts.push(
            makeConflict({
              id: cid,
              kind: "edit-conflict",
              entityType: "product",
              entityId: id,
              summary: `Item "${lp.name}" was edited on both devices. Choose which version to keep.`,
              localRecord: lp,
              remoteRecord: rp,
            }),
          );
        }
      }
      mergedProducts.push(lp);
    } else if (lp) {
      mergedProducts.push(lp);
    } else if (rp) {
      mergedProducts.push(rp);
    }
  }

  // Merge Parties
  const localPartyMap = new Map(local.parties.map((p) => [p.id, p]));
  const remotePartyMap = new Map(remote.parties.map((p) => [p.id, p]));
  const allPartyIds = new Set([...localPartyMap.keys(), ...remotePartyMap.keys()]);
  const mergedParties: Party[] = [];
  for (const id of allPartyIds) {
    if (deadParties.has(id)) continue;
    const lp = localPartyMap.get(id);
    const rp = remotePartyMap.get(id);
    if (lp && rp) {
      if (!recordsEqual(lp, rp)) {
        const cid = stableIdForConflict("edit-conflict", "party", id, lp, rp);
        if (!resolvedSet.has(cid) && !conflicts.some((c) => c.id === cid || (c.kind === "edit-conflict" && c.entityType === "party" && c.entityId === id))) {
          conflicts.push(
            makeConflict({
              id: cid,
              kind: "edit-conflict",
              entityType: "party",
              entityId: id,
              summary: `Contact "${lp.name}" was edited on both devices. Choose which version to keep.`,
              localRecord: lp,
              remoteRecord: rp,
            }),
          );
        }
      }
      mergedParties.push(lp);
    } else if (lp) {
      mergedParties.push(lp);
    } else if (rp) {
      mergedParties.push(rp);
    }
  }

  // Merge Transactions (never rename shared invoice numbers!)
  const localTxMap = new Map(local.transactions.map((t) => [t.id, t]));
  const remoteTxMap = new Map(remote.transactions.map((t) => [t.id, t]));
  const allTxIds = new Set([...localTxMap.keys(), ...remoteTxMap.keys()]);
  let mergedTxs: Transaction[] = [];
  for (const id of allTxIds) {
    if (deadTxs.has(id)) continue;
    const lt = localTxMap.get(id);
    const rt = remoteTxMap.get(id);
    if (lt && rt) {
      if (!txRecordsEqual(lt, rt)) {
        const cid = stableIdForConflict("edit-conflict", "transaction", id, lt, rt);
        if (!resolvedSet.has(cid) && !conflicts.some((c) => c.id === cid || (c.kind === "edit-conflict" && c.entityType === "transaction" && c.entityId === id))) {
          conflicts.push(
            makeConflict({
              id: cid,
              kind: "edit-conflict",
              entityType: "transaction",
              entityId: id,
              summary: `${lt.number} (${lt.type}) was edited on both devices. Choose which version to keep.`,
              localRecord: lt,
              remoteRecord: rt,
            }),
          );
        }
      }
      mergedTxs.push(lt);
    } else if (lt) {
      mergedTxs.push(lt);
    } else if (rt) {
      mergedTxs.push(rt);
    }
  }

  mergedTxs.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  // Flag duplicate invoice/bill numbers without renaming either shared number
  const byNumber = new Map<string, Transaction[]>();
  for (const t of mergedTxs) {
    if (!t.number) continue;
    const key = t.number.toUpperCase();
    const list = byNumber.get(key) || [];
    list.push(t);
    byNumber.set(key, list);
  }
  for (const [num, list] of byNumber.entries()) {
    if (list.length > 1) {
      if (!conflicts.some((c) => c.kind === "duplicate-number" && c.entityId === num)) {
        conflicts.push(
          makeConflict({
            kind: "duplicate-number",
            entityType: "transaction",
            entityId: num,
            summary: `Two records share number ${num}. Neither number was changed automatically — please review.`,
          }),
        );
      }
    }
  }

  // Recompute invoice totals & flag overpayment / credit overdraft
  mergedTxs = recomputeInvoiceTotalsAndFlag(mergedTxs, conflicts);

  // Recompute stock deterministically from movements + manual adjustments
  const mergedAdjustments = mergeStockAdjustments(local.stockAdjustments, remote.stockAdjustments);
  const finalProducts = recomputeStockFromMovements(
    mergedProducts,
    mergedTxs,
    mergedAdjustments,
    local,
    remote,
    conflicts,
    resolvedSet,
  );

  // Merge Business Profile (preserves Payment Details, UPI, Bank info & Thank-You note across devices)
  const localProfileTime = Date.parse(local.profile.updatedAt || "") || 0;
  const remoteProfileTime = Date.parse(remote.profile.updatedAt || "") || 0;
  const primaryProfile = remoteProfileTime > localProfileTime ? remote.profile : local.profile;
  const secondaryProfile = remoteProfileTime > localProfileTime ? local.profile : remote.profile;
  const mergedProfile = { ...secondaryProfile, ...primaryProfile };
  // Never let explicit undefined on newer partial profile erase fields from secondary
  for (const key of Object.keys(secondaryProfile) as Array<keyof typeof secondaryProfile>) {
    if (mergedProfile[key] === undefined && secondaryProfile[key] !== undefined) {
      (mergedProfile as Record<string, unknown>)[key] = secondaryProfile[key];
    }
  }
  const profileChanged = JSON.stringify(mergedProfile) !== JSON.stringify(local.profile);

  // Merge Account Transfers by id (latest updatedAt wins)
  const transferMap = new Map<string, NonNullable<LedgerBook["transfers"]>[number]>();
  for (const tr of local.transfers || []) transferMap.set(tr.id, tr);
  for (const tr of remote.transfers || []) {
    const prev = transferMap.get(tr.id);
    if (!prev || (Date.parse(tr.updatedAt || "") || 0) >= (Date.parse(prev.updatedAt || "") || 0)) {
      transferMap.set(tr.id, tr);
    }
  }
  const mergedTransfers = Array.from(transferMap.values());
  const transfersChanged = JSON.stringify(mergedTransfers) !== JSON.stringify(local.transfers || []);

  // Merge Purchase Orders by id (latest updatedAt wins)
  const poMap = new Map<string, NonNullable<LedgerBook["purchaseOrders"]>[number]>();
  for (const po of local.purchaseOrders || []) poMap.set(po.id, po);
  for (const po of remote.purchaseOrders || []) {
    const prev = poMap.get(po.id);
    if (!prev || (Date.parse(po.updatedAt || "") || 0) >= (Date.parse(prev.updatedAt || "") || 0)) {
      poMap.set(po.id, po);
    }
  }
  const mergedPurchaseOrders = Array.from(poMap.values());
  const purchaseOrdersChanged = JSON.stringify(mergedPurchaseOrders) !== JSON.stringify(local.purchaseOrders || []);

  const mergedCounters = seedCountersFromBook({
    ...local,
    transactions: mergedTxs,
    counters: mergeCounters(local.counters, remote.counters),
  });

  // Merge hashed App Lock PIN lock state (last-write-wins by timestamp; never plaintext)
  const localPinTs = local.pinLockUpdatedAt || local.pinLock?.updatedAt || "";
  const remotePinTs = remote.pinLockUpdatedAt || remote.pinLock?.updatedAt || "";
  const pickRemotePin = Boolean(
    remotePinTs && (!localPinTs || Date.parse(remotePinTs) > Date.parse(localPinTs)),
  );
  const mergedPinLock = pickRemotePin ? remote.pinLock ?? null : local.pinLock;
  const mergedPinLockUpdatedAt = pickRemotePin
    ? remotePinTs
    : localPinTs || undefined;
  const pinChanged =
    mergedPinLockUpdatedAt !== local.pinLockUpdatedAt ||
    (mergedPinLock?.hash || null) !== (local.pinLock?.hash || null);

  const changed =
    mergedTxs.length !== local.transactions.length ||
    finalProducts.length !== local.products.length ||
    mergedParties.length !== local.parties.length ||
    conflicts.length !== (local.syncConflicts?.length || 0) ||
    profileChanged ||
    transfersChanged ||
    purchaseOrdersChanged ||
    pinChanged ||
    remote.rev > local.rev;

  const book: LedgerBook = {
    ...local,
    rev: Math.max(local.rev, remote.rev) + (changed ? 1 : 0),
    updatedAt: changed ? new Date().toISOString() : local.updatedAt,
    profile: mergedProfile,
    products: finalProducts,
    parties: mergedParties,
    transactions: mergedTxs,
    stockAdjustments: mergedAdjustments,
    transfers: mergedTransfers.length ? mergedTransfers : undefined,
    purchaseOrders: mergedPurchaseOrders.length ? mergedPurchaseOrders : undefined,
    trash: mergeTrash(local, remote),
    tombstones,
    syncConflicts: conflicts,
    resolvedConflictIds: resolvedList,
    counters: mergedCounters,
    ...(mergedPinLockUpdatedAt
      ? { pinLock: mergedPinLock, pinLockUpdatedAt: mergedPinLockUpdatedAt }
      : {}),
  };

  return { book, conflicts, changed };
}

/**
 * Safely imports entries from an updated legacy v1 Drive file without
 * modifying or overwriting the legacy v1 file.
 * - New records are merged in safely.
 * - Edits and deletes made on the old device are surfaced for review.
 */
export function mergeLegacyV1Book(
  v2Book: LedgerBook,
  rawV1Book: LedgerBook,
  meta: { fileId: string; rev: number; updatedAt: string },
): { book: LedgerBook; conflicts: SyncConflict[]; changed: boolean } {
  const { book: migratedV1 } = migrateBookToV2(rawV1Book);
  const conflicts = [...(v2Book.syncConflicts || [])];
  const prevCursorTxIds = new Set(v2Book.legacySyncCursor?.txIds || []);

  const v2TxMap = new Map(v2Book.transactions.map((t) => [t.id, t]));
  const v1TxIds = new Set(migratedV1.transactions.map((t) => t.id));
  const addedTxs: Transaction[] = [];

  for (const t of migratedV1.transactions) {
    const existing = v2TxMap.get(t.id);
    if (!existing) {
      addedTxs.push(t);
    } else if (!txRecordsEqual(existing, t)) {
      if (!conflicts.some((c) => c.kind === "legacy-edit" && c.entityId === t.id)) {
        conflicts.push(
          makeConflict({
            kind: "legacy-edit",
            entityType: "transaction",
            entityId: t.id,
            summary: `${t.number} was edited on an older Folio app. Choose which version to keep.`,
            localRecord: existing,
            remoteRecord: t,
          }),
        );
      }
    }
  }

  // Detect records deleted on the old device relative to the last legacy snapshot
  for (const oldId of prevCursorTxIds) {
    if (!v1TxIds.has(oldId) && v2TxMap.has(oldId)) {
      const existing = v2TxMap.get(oldId)!;
      if (!conflicts.some((c) => c.kind === "legacy-delete" && c.entityId === oldId)) {
        conflicts.push(
          makeConflict({
            kind: "legacy-delete",
            entityType: "transaction",
            entityId: oldId,
            summary: `${existing.number} was deleted on an older Folio app. Keep or delete it?`,
            localRecord: existing,
          }),
        );
      }
    }
  }

  let nextTxs = [...addedTxs, ...v2Book.transactions].sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt),
  );
  nextTxs = recomputeInvoiceTotalsAndFlag(nextTxs, conflicts);

  // Import any missing products/parties safely
  const resolvedSet = new Set(v2Book.resolvedConflictIds || []);
  const prodIds = new Set(v2Book.products.map((p) => p.id));
  const nextProducts = recomputeStockFromMovements(
    [...v2Book.products, ...migratedV1.products.filter((p) => !prodIds.has(p.id))],
    nextTxs,
    v2Book.stockAdjustments || [],
    v2Book,
    migratedV1,
    conflicts,
    resolvedSet,
  );
  const partyIds = new Set(v2Book.parties.map((p) => p.id));
  const nextParties = [
    ...v2Book.parties,
    ...migratedV1.parties.filter((p) => !partyIds.has(p.id)),
  ];

  const changed =
    addedTxs.length > 0 ||
    nextProducts.length !== v2Book.products.length ||
    nextParties.length !== v2Book.parties.length ||
    conflicts.length !== (v2Book.syncConflicts?.length || 0);

  return {
    book: {
      ...v2Book,
      rev: changed ? v2Book.rev + 1 : v2Book.rev,
      updatedAt: changed ? new Date().toISOString() : v2Book.updatedAt,
      products: nextProducts,
      parties: nextParties,
      transactions: nextTxs,
      syncConflicts: conflicts,
      counters: seedCountersFromBook({
        ...v2Book,
        transactions: nextTxs,
        counters: mergeCounters(v2Book.counters, migratedV1.counters),
      }),
      legacySyncCursor: {
        fileId: meta.fileId,
        rev: meta.rev,
        updatedAt: meta.updatedAt,
        txIds: [...v1TxIds],
      },
    },
    conflicts,
    changed,
  };
}

export function resolveSyncConflict(
  book: LedgerBook,
  conflictId: string,
  choice: "local" | "remote" | "dismiss",
): LedgerBook {
  const conflict = (book.syncConflicts || []).find((c) => c.id === conflictId);
  if (!conflict) return book;
  const nowIso = new Date().toISOString();
  let nextProducts = book.products;
  let nextParties = book.parties;
  let nextTxs = book.transactions;
  let nextTombstones = book.tombstones;

  if (choice === "remote" && conflict.remoteRecord) {
    if (conflict.entityType === "product") {
      const rp = conflict.remoteRecord as Product;
      nextProducts = nextProducts.some((p) => p.id === rp.id)
        ? nextProducts.map((p) => (p.id === rp.id ? { ...rp, updatedAt: nowIso } : p))
        : [{ ...rp, updatedAt: nowIso }, ...nextProducts];
    } else if (conflict.entityType === "party") {
      const rp = conflict.remoteRecord as Party;
      nextParties = nextParties.some((p) => p.id === rp.id)
        ? nextParties.map((p) => (p.id === rp.id ? { ...rp, updatedAt: nowIso } : p))
        : [{ ...rp, updatedAt: nowIso }, ...nextParties];
    } else if (conflict.entityType === "transaction") {
      const rt = conflict.remoteRecord as Transaction;
      nextTxs = nextTxs.some((t) => t.id === rt.id)
        ? nextTxs.map((t) => (t.id === rt.id ? { ...rt, updatedAt: nowIso } : t))
        : [{ ...rt, updatedAt: nowIso }, ...nextTxs];
    }
  } else if (choice === "remote" && conflict.kind === "legacy-delete") {
    nextTxs = nextTxs.filter((t) => t.id !== conflict.entityId);
    nextTombstones = [
      { id: conflict.entityId, kind: "transaction" as const, deletedAt: nowIso },
      ...(nextTombstones || []),
    ];
  }

  return {
    ...book,
    rev: book.rev + 1,
    updatedAt: nowIso,
    products: nextProducts,
    parties: nextParties,
    transactions: nextTxs,
    tombstones: nextTombstones,
    syncConflicts: (book.syncConflicts || []).filter((c) => c.id !== conflictId),
    resolvedConflictIds: mergeResolvedIds(book.resolvedConflictIds, [conflictId]),
  };
}
