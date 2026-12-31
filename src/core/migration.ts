import {
  CURRENT_BOOK_VERSION,
  WALLETS,
  type BalanceDifference,
  type BalanceSnapshot,
  type LedgerBook,
  type MigrationReport,
  type PaymentAllocation,
  type Transaction,
  type TrashEntry,
  type UnmatchedPayment,
  type Wallet,
} from "./types.ts";

function emptyWallets(): Record<Wallet, number> {
  return { Cash: 0, Bank: 0, UPI: 0, Wallet: 0 };
}

/**
 * Computes balances using the legacy v1 formula so migration reports show
 * the exact numbers the user saw before migrating.
 */
export function computeLegacyV1Balances(book: LedgerBook): BalanceSnapshot {
  let receivableMinor = 0;
  let payableMinor = 0;
  const walletBalances = emptyWallets();
  const byId = new Map(book.transactions.map((t) => [t.id, t]));

  for (const t of book.transactions) {
    if (t.type === "Sale" && t.status !== "Returned") {
      receivableMinor += Math.max(0, t.totalMinor - t.paidMinor);
      walletBalances[t.account] += t.paidMinor;
      walletBalances[t.account] -=
        t.courierCostMinor + t.commissionMinor + t.packagingCostMinor;
    } else if (t.type === "Purchase") {
      payableMinor += Math.max(0, t.totalMinor - t.paidMinor);
      walletBalances[t.account] -= t.paidMinor;
    } else if (t.type === "Expense") {
      walletBalances[t.account] -= t.paidMinor;
    } else if (t.type === "Payment") {
      const ref = t.refTxId ? byId.get(t.refTxId) : undefined;
      if (ref?.type === "Sale") walletBalances[t.account] += t.paidMinor;
      else if (ref?.type === "Purchase") walletBalances[t.account] -= t.paidMinor;
    }
  }

  const cashTotalMinor = Object.values(walletBalances).reduce((a, b) => a + b, 0);
  return { walletBalances, cashTotalMinor, receivableMinor, payableMinor };
}

/**
 * Computes balances using the v2 formula (each billing-time payment once,
 * each later Payment once in its own account, unmatched payments still counted).
 */
export function computeV2Balances(book: LedgerBook): BalanceSnapshot {
  let receivableMinor = 0;
  let payableMinor = 0;
  const walletBalances = emptyWallets();
  const byId = new Map(book.transactions.map((t) => [t.id, t]));

  // Map invoice id -> sum of allocated Payment/CreditApply amounts
  const allocatedByTx = new Map<string, number>();
  for (const t of book.transactions) {
    if (t.type !== "Payment") continue;
    const kind = t.paymentKind || "Payment";
    if (kind === "Payment" || kind === "CreditApply") {
      if (t.allocations?.length) {
        for (const a of t.allocations) {
          allocatedByTx.set(a.txId, (allocatedByTx.get(a.txId) || 0) + a.amountMinor);
        }
      } else if (t.refTxId) {
        allocatedByTx.set(
          t.refTxId,
          (allocatedByTx.get(t.refTxId) || 0) + t.paidMinor,
        );
      }
    }
  }

  for (const t of book.transactions) {
    if (t.type === "Sale") {
      const costs = t.courierCostMinor + t.commissionMinor + t.packagingCostMinor;
      if (t.status === "Returned") {
        // Only include billing-time cash if this return was recorded with a v2 settlement.
        // Legacy v1 already-returned sales excluded billing-time cash (as if refunded).
        if (t.returnSettlement) {
          const initialCash =
            t.initialPaidMinor !== undefined
              ? t.initialPaidMinor
              : Math.max(0, t.paidMinor - (allocatedByTx.get(t.id) || 0) - (t.creditAppliedMinor || 0));
          walletBalances[t.account] += initialCash;
          walletBalances[t.account] -= costs;
        }
      } else {
        receivableMinor += Math.max(0, t.totalMinor - t.paidMinor);
        const initialCash =
          t.initialPaidMinor !== undefined
            ? t.initialPaidMinor
            : Math.max(0, t.paidMinor - (allocatedByTx.get(t.id) || 0) - (t.creditAppliedMinor || 0));
        walletBalances[t.account] += initialCash;
        walletBalances[t.account] -= costs;
      }
    } else if (t.type === "Purchase") {
      payableMinor += Math.max(0, t.totalMinor - t.paidMinor);
      const initialCash =
        t.initialPaidMinor !== undefined
          ? t.initialPaidMinor
          : Math.max(0, t.paidMinor - (allocatedByTx.get(t.id) || 0));
      walletBalances[t.account] -= initialCash;
    } else if (t.type === "Expense") {
      walletBalances[t.account] -= t.paidMinor;
    } else if (t.type === "Payment") {
      const kind = t.paymentKind || "Payment";
      if (kind === "CreditApply") {
        // Applying customer credit moves balance from credit to invoice, no cash change.
        continue;
      }
      if (kind === "Refund" || kind === "CreditRefund") {
        walletBalances[t.account] -= t.paidMinor;
        continue;
      }
      // Regular payment: check direction from allocated or referenced transaction
      const firstTargetId = t.allocations?.[0]?.txId || t.refTxId;
      const ref = firstTargetId ? byId.get(firstTargetId) : undefined;
      if (ref?.type === "Purchase") {
        walletBalances[t.account] -= t.paidMinor;
      } else {
        // Sale payment OR unmatched payment: still counts in cash (never dropped).
        walletBalances[t.account] += t.paidMinor;
      }
    }
  }

  // Apply non-cancelled account-to-account transfers (never counted as revenue/expense).
  for (const tr of book.transfers || []) {
    if (tr.cancelled) continue;
    if (tr.fromAccount === tr.toAccount || tr.amountMinor <= 0) continue;
    walletBalances[tr.fromAccount] -= tr.amountMinor;
    walletBalances[tr.toAccount] += tr.amountMinor;
  }

  const cashTotalMinor = Object.values(walletBalances).reduce((a, b) => a + b, 0);
  return { walletBalances, cashTotalMinor, receivableMinor, payableMinor };
}

function parseNumberListFromNote(note?: string): string[] {
  if (!note) return [];
  const match = note.match(/\(([^)]+)\)/);
  if (!match) return [];
  return match[1]
    .split(",")
    .map((s) => s.trim())
    .filter((s) => /^(INV|PUR)-[0-9]+$/i.test(s));
}

export function extractNumberSequence(number: string): { prefix: string; seq: number } | null {
  const m = /^([A-Z]+(?:-[A-Z0-9]+)?)-(\d+)$/i.exec(number.trim());
  if (!m) return null;
  return { prefix: m[1].toUpperCase(), seq: Number(m[2]) };
}

export function seedCountersFromBook(book: LedgerBook): Record<string, number> {
  const counters: Record<string, number> = { ...(book.counters || {}) };
  const record = (num?: string) => {
    if (!num) return;
    const parsed = extractNumberSequence(num);
    if (!parsed) return;
    const prev = counters[parsed.prefix] || 0;
    if (parsed.seq > prev) counters[parsed.prefix] = parsed.seq;
  };
  for (const t of book.transactions) record(t.number);
  for (const e of book.trash || []) {
    if (e.kind === "transaction") {
      record(e.transaction.number);
      for (const rp of e.relatedPayments || []) record(rp.number);
    }
  }
  return counters;
}

function resolvePaymentAllocation(
  payment: Transaction,
  txById: Map<string, Transaction>,
  txByNumber: Map<string, Transaction>,
): { allocations?: PaymentAllocation[]; unmatchedReason?: string } {
  if (payment.allocations?.length) {
    return { allocations: payment.allocations };
  }

  const noteNumbers = parseNumberListFromNote(payment.note);
  if (noteNumbers.length > 1) {
    return {
      unmatchedReason: `Bulk payment covered multiple invoices (${noteNumbers.join(", ")}) without per-invoice amounts. Kept in cash; review manually.`,
    };
  }
  if (noteNumbers.length === 1) {
    const found = txByNumber.get(noteNumbers[0].toUpperCase());
    if (found && (found.type === "Sale" || found.type === "Purchase")) {
      return { allocations: [{ txId: found.id, amountMinor: payment.paidMinor }] };
    }
  }

  if (payment.refTxId) {
    const ref = txById.get(payment.refTxId);
    if (ref && (ref.type === "Sale" || ref.type === "Purchase")) {
      return { allocations: [{ txId: ref.id, amountMinor: payment.paidMinor }] };
    }
    return {
      unmatchedReason: "Referenced invoice no longer exists. Kept in cash; review manually.",
    };
  }

  return {
    unmatchedReason: "Payment has no linked invoice. Kept in cash; review manually.",
  };
}

/**
 * Safely migrates a v1 LedgerBook to v2 without losing any data.
 * Also migrates Trash records so restoring old payments works cleanly.
 */
export function migrateBookToV2(book: LedgerBook): {
  book: LedgerBook;
  migrated: boolean;
  report?: MigrationReport;
} {
  if (book.version === CURRENT_BOOK_VERSION) {
    const seeded = seedCountersFromBook(book);
    const countersChanged = Object.keys(seeded).some(
      (k) => seeded[k] !== book.counters?.[k],
    );
    if (!countersChanged) return { book, migrated: false };
    return {
      book: { ...book, counters: seeded },
      migrated: false,
    };
  }

  const migratedAt = new Date().toISOString();
  const before = computeLegacyV1Balances(book);

  // Build lookup across both active and trashed transactions
  const allById = new Map<string, Transaction>();
  const allByNumber = new Map<string, Transaction>();
  for (const t of book.transactions) {
    allById.set(t.id, t);
    allByNumber.set(t.number.toUpperCase(), t);
  }
  for (const e of book.trash || []) {
    if (e.kind === "transaction") {
      allById.set(e.transaction.id, e.transaction);
      allByNumber.set(e.transaction.number.toUpperCase(), e.transaction);
      for (const rp of e.relatedPayments || []) {
        allById.set(rp.id, rp);
        allByNumber.set(rp.number.toUpperCase(), rp);
      }
    }
  }

  const unmatchedPayments: UnmatchedPayment[] = [];
  const allocatedByTx = new Map<string, number>();
  let migratedPaymentCount = 0;
  let migratedTrashPaymentCount = 0;

  // Step 1: Migrate active payment transactions
  const txWithPayments: Transaction[] = book.transactions.map((t) => {
    if (t.type !== "Payment") return t;
    migratedPaymentCount += 1;
    const { allocations, unmatchedReason } = resolvePaymentAllocation(
      t,
      allById,
      allByNumber,
    );
    if (allocations?.length) {
      for (const a of allocations) {
        allocatedByTx.set(a.txId, (allocatedByTx.get(a.txId) || 0) + a.amountMinor);
      }
      return {
        ...t,
        paymentKind: t.paymentKind || "Payment",
        allocations,
      };
    }
    unmatchedPayments.push({
      paymentId: t.id,
      number: t.number,
      date: t.date,
      amountMinor: t.paidMinor,
      account: t.account,
      partyId: t.partyId,
      partyName: t.partyName,
      note: t.note,
      reason: unmatchedReason || "Could not match payment safely.",
    });
    return {
      ...t,
      paymentKind: t.paymentKind || "Payment",
    };
  });

  // Step 2: Set initialPaidMinor on active Sales & Purchases
  const nextTransactions: Transaction[] = txWithPayments.map((t) => {
    if (t.type === "Sale") {
      if (t.status === "Returned" && !t.returnSettlement) {
        // Legacy already-returned sale: leave initialPaidMinor unset to preserve cash balance
        return t;
      }
      const allocated = allocatedByTx.get(t.id) || 0;
      const initialPaidMinor =
        t.initialPaidMinor !== undefined
          ? t.initialPaidMinor
          : Math.max(0, t.paidMinor - allocated);
      return { ...t, initialPaidMinor };
    }
    if (t.type === "Purchase") {
      const allocated = allocatedByTx.get(t.id) || 0;
      const initialPaidMinor =
        t.initialPaidMinor !== undefined
          ? t.initialPaidMinor
          : Math.max(0, t.paidMinor - allocated);
      return { ...t, initialPaidMinor };
    }
    return t;
  });

  // Step 3: Migrate Trash entries so restoring old payments works cleanly
  const nextTrash: TrashEntry[] | undefined = book.trash?.map((entry) => {
    if (entry.kind !== "transaction") return entry;
    const tx = entry.transaction;
    let migratedTx = tx;
    let migratedRelated = entry.relatedPayments;

    if (migratedRelated?.length) {
      let relAllocated = 0;
      migratedRelated = migratedRelated.map((rp) => {
        migratedTrashPaymentCount += 1;
        if (rp.allocations?.length) {
          relAllocated += rp.allocations.reduce((s, a) => s + a.amountMinor, 0);
          return { ...rp, paymentKind: rp.paymentKind || "Payment" };
        }
        const { allocations } = resolvePaymentAllocation(rp, allById, allByNumber);
        if (allocations?.length) {
          for (const a of allocations) {
            if (a.txId === tx.id) relAllocated += a.amountMinor;
          }
          return { ...rp, paymentKind: rp.paymentKind || "Payment", allocations };
        }
        return {
          ...rp,
          paymentKind: rp.paymentKind || "Payment",
          allocations: [{ txId: tx.id, amountMinor: rp.paidMinor }],
        };
      });
      if ((tx.type === "Sale" || tx.type === "Purchase") && !(tx.status === "Returned" && !tx.returnSettlement)) {
        migratedTx = {
          ...tx,
          initialPaidMinor:
            tx.initialPaidMinor !== undefined
              ? tx.initialPaidMinor
              : Math.max(0, tx.paidMinor - relAllocated),
        };
      }
    } else if (tx.type === "Payment") {
      migratedTrashPaymentCount += 1;
      const { allocations } = resolvePaymentAllocation(tx, allById, allByNumber);
      migratedTx = {
        ...tx,
        paymentKind: tx.paymentKind || "Payment",
        allocations: allocations || tx.allocations,
      };
    }

    return {
      ...entry,
      transaction: migratedTx,
      relatedPayments: migratedRelated,
    };
  });

  const migratedBook: LedgerBook = {
    ...book,
    version: CURRENT_BOOK_VERSION,
    rev: book.rev + 1,
    updatedAt: migratedAt,
    transactions: nextTransactions,
    trash: nextTrash,
    counters: seedCountersFromBook(book),
  };

  const after = computeV2Balances(migratedBook);
  const differences: BalanceDifference[] = [];

  for (const w of WALLETS) {
    if (before.walletBalances[w] !== after.walletBalances[w]) {
      const diff = after.walletBalances[w] - before.walletBalances[w];
      differences.push({
        field: w,
        beforeMinor: before.walletBalances[w],
        afterMinor: after.walletBalances[w],
        reason:
          diff < 0
            ? "Removed double-counted later payment(s) from the original invoice wallet."
            : "Counted previously unlinked or adjusted payment(s) in this wallet.",
      });
    }
  }
  if (before.cashTotalMinor !== after.cashTotalMinor) {
    differences.push({
      field: "Total cash",
      beforeMinor: before.cashTotalMinor,
      afterMinor: after.cashTotalMinor,
      reason:
        after.cashTotalMinor < before.cashTotalMinor
          ? "Removed double-counted settlement payment(s) previously counted on both the invoice and the payment record."
          : "Included previously unmatched payment(s) in cash total.",
    });
  }
  if (before.receivableMinor !== after.receivableMinor) {
    differences.push({
      field: "Receivable",
      beforeMinor: before.receivableMinor,
      afterMinor: after.receivableMinor,
      reason: "Adjusted receivable balance during migration.",
    });
  }
  if (before.payableMinor !== after.payableMinor) {
    differences.push({
      field: "Payable",
      beforeMinor: before.payableMinor,
      afterMinor: after.payableMinor,
      reason: "Adjusted payable balance during migration.",
    });
  }

  const report: MigrationReport = {
    fromVersion: book.version || 1,
    toVersion: CURRENT_BOOK_VERSION,
    migratedAt,
    before,
    after,
    differences,
    unmatchedPayments,
    migratedPaymentCount,
    migratedTrashPaymentCount,
    costFlags: book.costFlags || [],
  };

  return {
    book: { ...migratedBook, migrationReport: report },
    migrated: true,
    report,
  };
}
