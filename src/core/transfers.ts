import { newId, todayISO } from "./money.ts";
import { computeV2Balances } from "./migration.ts";
import type { AccountTransfer, LedgerBook, Wallet } from "./types.ts";

export type TransferInput = {
  fromAccount: Wallet;
  toAccount: Wallet;
  amountMinor: number;
  date?: string;
  note?: string;
  reference?: string;
  idempotencyKey?: string;
  allowOverdraft?: boolean;
};

function nextTransferRef(book: LedgerBook): string {
  const existing = (book.transfers || []).length;
  return `TRF-${String(existing + 1).padStart(4, "0")}`;
}

export function createAccountTransfer(
  book: LedgerBook,
  input: TransferInput,
): LedgerBook {
  if (input.fromAccount === input.toAccount) {
    throw new Error("Source and destination accounts must be different.");
  }
  const amountMinor = Math.round(input.amountMinor);
  if (!Number.isFinite(amountMinor) || amountMinor <= 0) {
    throw new Error("Transfer amount must be greater than zero.");
  }

  // Prevent duplicate submissions with matching idempotency key
  if (input.idempotencyKey) {
    const dup = (book.transfers || []).find(
      (t) => !t.cancelled && t.idempotencyKey === input.idempotencyKey,
    );
    if (dup) {
      throw new Error("Duplicate transfer ignored (already recorded).");
    }
  }

  if (!input.allowOverdraft) {
    const { walletBalances } = computeV2Balances(book);
    const available = walletBalances[input.fromAccount] ?? 0;
    if (available < amountMinor) {
      throw new Error(
        `Insufficient balance in ${input.fromAccount}. Available: ${(available / 100).toFixed(2)}.`,
      );
    }
  }

  const now = new Date().toISOString();
  const transfer: AccountTransfer = {
    id: newId("trf"),
    reference: input.reference?.trim() || nextTransferRef(book),
    date: input.date?.trim() || todayISO(),
    fromAccount: input.fromAccount,
    toAccount: input.toAccount,
    amountMinor,
    note: input.note?.trim() || undefined,
    idempotencyKey: input.idempotencyKey || undefined,
    createdAt: now,
    updatedAt: now,
  };

  return {
    ...book,
    rev: book.rev + 1,
    updatedAt: now,
    transfers: [transfer, ...(book.transfers || [])],
  };
}

export function updateAccountTransfer(
  book: LedgerBook,
  transferId: string,
  patch: Partial<
    Pick<
      TransferInput,
      "fromAccount" | "toAccount" | "amountMinor" | "date" | "note" | "reference" | "allowOverdraft"
    >
  >,
): LedgerBook {
  const transfers = book.transfers || [];
  const idx = transfers.findIndex((t) => t.id === transferId);
  if (idx === -1) throw new Error("Transfer not found.");
  const current = transfers[idx];
  if (current.cancelled) {
    throw new Error("Cancelled transfers cannot be edited.");
  }

  const fromAccount = patch.fromAccount ?? current.fromAccount;
  const toAccount = patch.toAccount ?? current.toAccount;
  const amountMinor =
    patch.amountMinor !== undefined
      ? Math.round(patch.amountMinor)
      : current.amountMinor;

  if (fromAccount === toAccount) {
    throw new Error("Source and destination accounts must be different.");
  }
  if (!Number.isFinite(amountMinor) || amountMinor <= 0) {
    throw new Error("Transfer amount must be greater than zero.");
  }

  if (!patch.allowOverdraft) {
    // Recompute balance without the current transfer applied
    const withoutCurrent: LedgerBook = {
      ...book,
      transfers: transfers.filter((t) => t.id !== transferId),
    };
    const { walletBalances } = computeV2Balances(withoutCurrent);
    const available = walletBalances[fromAccount] ?? 0;
    if (available < amountMinor) {
      throw new Error(
        `Insufficient balance in ${fromAccount}. Available: ${(available / 100).toFixed(2)}.`,
      );
    }
  }

  const now = new Date().toISOString();
  const updated: AccountTransfer = {
    ...current,
    fromAccount,
    toAccount,
    amountMinor,
    date: patch.date?.trim() || current.date,
    note: patch.note !== undefined ? patch.note.trim() || undefined : current.note,
    reference:
      patch.reference !== undefined
        ? patch.reference.trim() || current.reference
        : current.reference,
    updatedAt: now,
  };

  const next = [...transfers];
  next[idx] = updated;
  return {
    ...book,
    rev: book.rev + 1,
    updatedAt: now,
    transfers: next,
  };
}

export function cancelAccountTransfer(
  book: LedgerBook,
  transferId: string,
): LedgerBook {
  const transfers = book.transfers || [];
  const idx = transfers.findIndex((t) => t.id === transferId);
  if (idx === -1) throw new Error("Transfer not found.");
  if (transfers[idx].cancelled) return book;

  const now = new Date().toISOString();
  const next = [...transfers];
  next[idx] = {
    ...transfers[idx],
    cancelled: true,
    cancelledAt: now,
    updatedAt: now,
  };

  return {
    ...book,
    rev: book.rev + 1,
    updatedAt: now,
    transfers: next,
  };
}
