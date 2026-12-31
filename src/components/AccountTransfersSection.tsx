import { useMemo, useState } from "react";
import { ArrowLeftRight, Ban, Pencil, Plus } from "lucide-react";
import { formatMoney, todayISO, toMinor } from "../core/money.ts";
import {
  cancelAccountTransfer,
  createAccountTransfer,
  updateAccountTransfer,
} from "../core/transfers.ts";
import {
  compareDate,
  compareNumber,
  loadSortPref,
  saveSortPref,
  stableSort,
  type SortOptionId,
} from "../core/preferences.ts";
import {
  WALLETS,
  type AccountTransfer,
  type LedgerBook,
  type Wallet,
} from "../core/types.ts";
import { SortSelect } from "./SortViewControls.tsx";

export function AccountTransfersSection({
  book,
  walletBalances,
  onSaveBook,
  staffMode = false,
}: {
  book: LedgerBook;
  walletBalances: Record<Wallet, number>;
  onSaveBook: (next: LedgerBook) => Promise<void>;
  staffMode?: boolean;
}) {
  const ccy = book.profile.currency;
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<AccountTransfer | null>(null);
  const [fromAccount, setFromAccount] = useState<Wallet>("Cash");
  const [toAccount, setToAccount] = useState<Wallet>("Bank");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(todayISO());
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [walletFilter, setWalletFilter] = useState<Wallet | "all">("all");
  const [sort, setSort] = useState<SortOptionId>(() =>
    loadSortPref("transfers.sort"),
  );

  const visibleTransfers = useMemo(() => {
    const raw = (book.transfers || []).filter((t) => {
      if (walletFilter === "all") return true;
      return t.fromAccount === walletFilter || t.toAccount === walletFilter;
    });
    return stableSort(raw, (a, b) => {
      switch (sort) {
        case "oldest":
          return compareDate(a.date, b.date, false);
        case "amount_desc":
          return compareNumber(a.amountMinor, b.amountMinor, true);
        case "amount_asc":
          return compareNumber(a.amountMinor, b.amountMinor, false);
        case "newest":
        default:
          return compareDate(a.date, b.date, true) || compareDate(a.createdAt, b.createdAt, true);
      }
    });
  }, [book.transfers, walletFilter, sort]);

  const resetForm = () => {
    setEditing(null);
    setFromAccount("Cash");
    setToAccount("Bank");
    setAmount("");
    setDate(todayISO());
    setNote("");
    setError("");
  };

  const handleSubmit = async () => {
    setError("");
    const parsed = Number(amount);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setError("Enter a valid transfer amount.");
      return;
    }
    const amountMinor = toMinor(parsed);
    setBusy(true);
    try {
      const next = editing
        ? updateAccountTransfer(book, editing.id, {
            fromAccount,
            toAccount,
            amountMinor,
            date,
            note,
          })
        : createAccountTransfer(book, {
            fromAccount,
            toAccount,
            amountMinor,
            date,
            note,
            idempotencyKey: `${fromAccount}-${toAccount}-${amountMinor}-${date}-${note.trim()}`,
          });
      await onSaveBook(next);
      resetForm();
      setOpen(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save transfer.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="surface stack" style={{ gap: 12 }}>
      <div className="between" style={{ flexWrap: "wrap", gap: 8 }}>
        <div>
          <h3 style={{ margin: 0, display: "flex", alignItems: "center", gap: 8 }}>
            <ArrowLeftRight size={16} />
            Account transfers
          </h3>
          <small className="muted">
            Move funds between Cash, Bank, UPI, and Wallet without affecting revenue or expenses.
          </small>
        </div>
        {!staffMode && (
          <button
            type="button"
            className="btn btn-sm btn-primary"
            onClick={() => {
              resetForm();
              setOpen((v) => !v);
            }}
          >
            <Plus size={14} />
            {open ? "Close" : "New transfer"}
          </button>
        )}
      </div>

      {open && (
        <div
          className="stack"
          style={{
            gap: 10,
            padding: 12,
            borderRadius: 12,
            border: "1px solid var(--border)",
            background: "var(--surface-2, var(--bg))",
          }}
        >
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 8 }}>
            <label className="stack" style={{ gap: 4 }}>
              <small className="muted">From account</small>
              <select
                className="input"
                value={fromAccount}
                onChange={(e) => setFromAccount(e.target.value as Wallet)}
              >
                {WALLETS.map((w) => (
                  <option key={w} value={w}>
                    {w} ({formatMoney(walletBalances[w] ?? 0, ccy)})
                  </option>
                ))}
              </select>
            </label>
            <label className="stack" style={{ gap: 4 }}>
              <small className="muted">To account</small>
              <select
                className="input"
                value={toAccount}
                onChange={(e) => setToAccount(e.target.value as Wallet)}
              >
                {WALLETS.map((w) => (
                  <option key={w} value={w}>
                    {w}
                  </option>
                ))}
              </select>
            </label>
            <label className="stack" style={{ gap: 4 }}>
              <small className="muted">Amount</small>
              <input
                className="input"
                type="number"
                step="0.01"
                min="0"
                placeholder="0.00"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </label>
            <label className="stack" style={{ gap: 4 }}>
              <small className="muted">Date</small>
              <input
                className="input"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </label>
          </div>
          <input
            className="input"
            placeholder="Optional note or reference"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          {error && (
            <div style={{ color: "var(--red)", fontSize: 12.5 }} role="alert">
              {error}
            </div>
          )}
          <div className="strip" style={{ gap: 8 }}>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              disabled={busy}
              onClick={handleSubmit}
            >
              {editing ? "Save changes" : "Record transfer"}
            </button>
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => {
                resetForm();
                setOpen(false);
              }}
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      <div className="between" style={{ flexWrap: "wrap", gap: 8 }}>
        <select
          className="input"
          aria-label="Filter transfers by account"
          value={walletFilter}
          onChange={(e) => setWalletFilter(e.target.value as Wallet | "all")}
          style={{ width: "auto", height: 36, minHeight: 36, fontSize: 12.5, padding: "0 10px" }}
        >
          <option value="all">All accounts</option>
          {WALLETS.map((w) => (
            <option key={w} value={w}>{w}</option>
          ))}
        </select>
        <SortSelect
          sortKey="transfers.sort"
          value={sort}
          onChange={(next) => {
            setSort(next);
            saveSortPref("transfers.sort", next);
          }}
        />
      </div>

      {visibleTransfers.length === 0 ? (
        <small className="muted" style={{ padding: "8px 0" }}>
          No account transfers recorded yet.
        </small>
      ) : (
        <div className="stack" style={{ gap: 6 }}>
          {visibleTransfers.map((tr) => (
            <div
              key={tr.id}
              className="row-item"
              style={{
                cursor: "default",
                opacity: tr.cancelled ? 0.55 : 1,
              }}
            >
              <span className="row-icon">
                <ArrowLeftRight size={15} />
              </span>
              <span style={{ flex: 1, minWidth: 0 }}>
                <strong style={{ fontSize: 13.5 }}>
                  {tr.fromAccount} → {tr.toAccount}
                  {tr.cancelled ? " (Cancelled)" : ""}
                </strong>
                <div className="muted" style={{ fontSize: 12 }}>
                  {tr.reference} · {tr.date}
                  {tr.note ? ` · ${tr.note}` : ""}
                </div>
              </span>
              <strong style={{ fontSize: 13.5 }}>
                {formatMoney(tr.amountMinor, ccy)}
              </strong>
              {!staffMode && !tr.cancelled && (
                <span className="strip" style={{ gap: 4 }}>
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    aria-label="Edit transfer"
                    onClick={() => {
                      setEditing(tr);
                      setFromAccount(tr.fromAccount);
                      setToAccount(tr.toAccount);
                      setAmount((tr.amountMinor / 100).toFixed(2));
                      setDate(tr.date);
                      setNote(tr.note || "");
                      setError("");
                      setOpen(true);
                    }}
                  >
                    <Pencil size={13} />
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    style={{ color: "var(--red)" }}
                    aria-label="Cancel transfer"
                    onClick={async () => {
                      const next = cancelAccountTransfer(book, tr.id);
                      await onSaveBook(next);
                    }}
                  >
                    <Ban size={13} />
                  </button>
                </span>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
