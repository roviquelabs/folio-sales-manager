import { memo, useDeferredValue, useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  Building2,
  CheckCircle2,
  Package,
  Pencil,
  Plus,
  Search,
  Trash2,
  Wallet as WalletIcon,
} from "lucide-react";
import {
  computeSupplierLedgers,
  type SupplierLedger,
} from "../core/ledger.ts";
import { formatMoney, toMinor } from "../core/money.ts";
import {
  WALLETS,
  type LedgerBook,
  type Party,
  type Transaction,
  type Wallet,
} from "../core/types.ts";
import { SegmentedControl } from "../components/UI.tsx";
import { SwipeToDelete } from "../components/SwipeToDelete.tsx";
import { PurchaseOrdersSection } from "../components/PurchaseOrdersSection.tsx";
import { SortSelect } from "../components/SortViewControls.tsx";
import {
  compareDate,
  compareNumber,
  compareText,
  loadSortPref,
  saveSortPref,
  stableSort,
  type SortOptionId,
} from "../core/preferences.ts";
import type { ComposerMode } from "../components/Composer.tsx";

const PAGE_SIZE = 50;

export const PurchasesPage = memo(function PurchasesPage({
  book,
  rows,
  trashCount,
  onOpenComposer,
  onOpenTrash,
  onSelectTx,
  onDeleteTx,
  onEditParty,
  onDeleteParty,
  onSettleSupplier,
  onSaveBook,
  staffMode = false,
}: {
  book: LedgerBook;
  rows: Transaction[];
  trashCount: number;
  onOpenComposer: (mode: ComposerMode, supplierPartyId?: string) => void;
  onOpenTrash: () => void;
  onSelectTx: (tx: Transaction) => void;
  onDeleteTx: (txId: string) => Promise<void>;
  onEditParty: (party: Party) => void;
  onDeleteParty: (partyId: string) => Promise<void>;
  onSettleSupplier: (
    supplierKey: string,
    amountMinor: number,
    account: Wallet,
    note?: string,
  ) => Promise<void>;
  onSaveBook?: (next: LedgerBook) => Promise<void>;
  staffMode?: boolean;
}) {
  const ccy = book.profile.currency;
  const [view, setView] = useState<"Accounts" | "All Bills" | "Purchase Orders">("Accounts");
  const [supplierSort, setSupplierSort] = useState<SortOptionId>(() =>
    loadSortPref("suppliers.sort"),
  );
  const [purchaseSort, setPurchaseSort] = useState<SortOptionId>(() =>
    loadSortPref("purchases.sort"),
  );
  const [selectedKey, setSelectedKey] = useState<string>("");
  const [filter, setFilter] = useState("");
  const deferredFilter = useDeferredValue(filter);
  const [billLimit, setBillLimit] = useState(PAGE_SIZE);
  const [confirmDeleteParty, setConfirmDeleteParty] = useState(false);

  // Quick supplier payment bar state
  const [paying, setPaying] = useState(false);
  const [payAmount, setPayAmount] = useState("");
  const [payWallet, setPayWallet] = useState<Wallet>("Bank");
  const [payNote, setPayNote] = useState("");
  const [payErr, setPayErr] = useState("");
  const [payBusy, setPayBusy] = useState(false);

  // Reset selected account when switching business
  useEffect(() => {
    setSelectedKey("");
    setPaying(false);
    setFilter("");
  }, [book.id]);

  const ledgers = useMemo(() => computeSupplierLedgers(book), [book]);

  const totals = useMemo(
    () =>
      ledgers.reduce(
        (acc, l) => {
          acc.purchased += l.totalPurchasedMinor;
          acc.paid += l.paidMinor;
          acc.due += l.balanceDueMinor;
          return acc;
        },
        { purchased: 0, paid: 0, due: 0 },
      ),
    [ledgers],
  );

  const visibleLedgers = useMemo(() => {
    const q = deferredFilter.trim().toLowerCase();
    const list = !q
      ? ledgers
      : ledgers.filter((l) =>
          `${l.name} ${l.kind} ${l.phone || ""}`.toLowerCase().includes(q),
        );
    return stableSort(list, (a, b) => {
      switch (supplierSort) {
        case "name_asc":
          return compareText(a.name, b.name);
        case "name_desc":
          return compareText(b.name, a.name);
        case "due_desc":
          return compareNumber(a.balanceDueMinor, b.balanceDueMinor, true);
        case "amount_desc":
          return compareNumber(a.totalPurchasedMinor, b.totalPurchasedMinor, true);
        case "oldest":
          return compareDate(a.bills[a.bills.length - 1]?.date, b.bills[b.bills.length - 1]?.date, false);
        case "updated":
        case "newest":
        default:
          return compareDate(a.bills[0]?.date, b.bills[0]?.date, true);
      }
    });
  }, [ledgers, deferredFilter, supplierSort]);

  const activeAccount: SupplierLedger | undefined = useMemo(
    () => ledgers.find((l) => l.key === selectedKey),
    [ledgers, selectedKey],
  );

  const allBills = useMemo(() => {
    const list = rows.filter((t) => t.type === "Purchase");
    return stableSort(list, (a, b) => {
      switch (purchaseSort) {
        case "oldest":
          return compareDate(a.date, b.date, false) || compareDate(a.createdAt, b.createdAt, false);
        case "amount_desc":
          return compareNumber(a.totalMinor, b.totalMinor, true);
        case "amount_asc":
          return compareNumber(a.totalMinor, b.totalMinor, false);
        case "updated":
          return compareDate(a.updatedAt, b.updatedAt, true);
        case "newest":
        default:
          return compareDate(a.date, b.date, true) || compareDate(a.createdAt, b.createdAt, true);
      }
    });
  }, [rows, purchaseSort]);

  const activeParty = useMemo(
    () =>
      activeAccount?.partyId
        ? book.parties.find((p) => p.id === activeAccount.partyId)
        : undefined,
    [book.parties, activeAccount?.partyId],
  );

  if (activeAccount) {
    return (
      <div className="stack" style={{ gap: 16 }}>
        <div className="between" style={{ flexWrap: "wrap", gap: 10 }}>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => {
              setSelectedKey("");
              setPaying(false);
              setConfirmDeleteParty(false);
            }}
          >
            <ArrowLeft size={14} />
            All suppliers
          </button>

          <div className="strip">
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={() => onOpenComposer("Purchase", activeAccount.partyId)}
            >
              <Plus size={14} />
              Purchase from {activeAccount.name}
            </button>
            {activeAccount.balanceDueMinor > 0 && (
              <button
                type="button"
                className="btn btn-sm btn-accent"
                onClick={() => {
                  setPayAmount((activeAccount.balanceDueMinor / 100).toFixed(2));
                  setPayNote("");
                  setPayErr("");
                  setPaying((v) => !v);
                }}
              >
                <WalletIcon size={14} />
                Pay balance
              </button>
            )}
            {activeParty && (
              <>
                <button
                  type="button"
                  className="btn btn-sm"
                  aria-label={`Edit ${activeParty.name}`}
                  onClick={() => onEditParty(activeParty)}
                >
                  <Pencil size={13} />
                  Edit
                </button>
                {confirmDeleteParty ? (
                  <>
                    <button
                      type="button"
                      className="btn btn-sm btn-danger"
                      onClick={async () => {
                        await onDeleteParty(activeParty.id);
                        setSelectedKey("");
                        setConfirmDeleteParty(false);
                      }}
                    >
                      Confirm delete
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      onClick={() => setConfirmDeleteParty(false)}
                    >
                      Cancel
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    style={{ color: "var(--red)" }}
                    aria-label={`Delete ${activeParty.name}`}
                    onClick={() => setConfirmDeleteParty(true)}
                  >
                    <Trash2 size={13} />
                    Delete
                  </button>
                )}
              </>
            )}
          </div>
        </div>

        {/* Supplier Account Header & Outstanding Balance Breakdown */}
        <section className="surface stack">
          <div className="between" style={{ flexWrap: "wrap", gap: 8 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <span
                className="row-icon"
                style={{
                  background: "var(--accent-soft)",
                  color: "var(--accent)",
                }}
              >
                <Building2 size={18} />
              </span>
              <div>
                <div className="strip" style={{ gap: 8 }}>
                  <h3 style={{ margin: 0 }}>{activeAccount.name}</h3>
                  <span className="badge accent">{activeAccount.kind}</span>
                </div>
                <small className="muted">
                  {[activeAccount.phone, activeAccount.address, `${activeAccount.bills.length} bill${activeAccount.bills.length === 1 ? "" : "s"}`]
                    .filter(Boolean)
                    .join(" · ")}
                </small>
              </div>
            </div>

            <span
              className={`badge ${activeAccount.balanceDueMinor > 0 ? "bad" : "good"}`}
            >
              {activeAccount.balanceDueMinor > 0 ? (
                <>Due: {formatMoney(activeAccount.balanceDueMinor, ccy)}</>
              ) : (
                <>
                  <CheckCircle2 size={12} />
                  Settled
                </>
              )}
            </span>
          </div>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(145px, 1fr))",
              gap: 10,
            }}
          >
            <div className="kpi-tile" style={{ cursor: "default", padding: 14 }}>
              <span className="muted" style={{ fontWeight: 600 }}>
                Total purchased
              </span>
              <strong style={{ fontSize: 18 }}>
                {formatMoney(activeAccount.totalPurchasedMinor, ccy)}
              </strong>
            </div>
            <div className="kpi-tile" style={{ cursor: "default", padding: 14 }}>
              <span className="muted" style={{ fontWeight: 600 }}>
                Total paid
              </span>
              <strong style={{ fontSize: 18, color: "var(--green)" }}>
                {formatMoney(activeAccount.paidMinor, ccy)}
              </strong>
            </div>
            <div className="kpi-tile" style={{ cursor: "default", padding: 14 }}>
              <span className="muted" style={{ fontWeight: 600 }}>
                Outstanding balance
              </span>
              <strong
                style={{
                  fontSize: 18,
                  color:
                    activeAccount.balanceDueMinor > 0
                      ? "var(--red)"
                      : "var(--green)",
                }}
              >
                {formatMoney(activeAccount.balanceDueMinor, ccy)}
              </strong>
            </div>
          </div>

          {paying && activeAccount.balanceDueMinor > 0 && (
            <form
              className="surface stack"
              style={{
                padding: 14,
                borderRadius: 16,
                background: "var(--subtle)",
              }}
              onSubmit={async (e) => {
                e.preventDefault();
                setPayBusy(true);
                setPayErr("");
                try {
                  await onSettleSupplier(
                    activeAccount.key,
                    toMinor(payAmount),
                    payWallet,
                    payNote,
                  );
                  setPaying(false);
                } catch (err) {
                  setPayErr((err as Error).message);
                } finally {
                  setPayBusy(false);
                }
              }}
            >
              <strong style={{ fontSize: 13.5 }}>
                Pay {activeAccount.name}
              </strong>
              <div className="form-grid">
                <label className="field">
                  Amount ({ccy})
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    required
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                  />
                </label>
                <label className="field">
                  Paid from
                  <select
                    value={payWallet}
                    onChange={(e) => setPayWallet(e.target.value as Wallet)}
                  >
                    {WALLETS.map((w) => (
                      <option key={w}>{w}</option>
                    ))}
                  </select>
                </label>
                <label className="field full">
                  Note (optional)
                  <input
                    value={payNote}
                    onChange={(e) => setPayNote(e.target.value)}
                    placeholder="e.g. UPI ref or cheque number"
                  />
                </label>
              </div>
              {payErr && (
                <p className="alert-banner" role="alert" style={{ margin: 0 }}>
                  {payErr}
                </p>
              )}
              <div className="strip">
                <button
                  type="submit"
                  className="btn btn-sm btn-accent"
                  disabled={payBusy}
                >
                  {payBusy ? "Saving…" : "Record payment"}
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  onClick={() => setPaying(false)}
                >
                  Cancel
                </button>
              </div>
            </form>
          )}
        </section>

        {/* Bills & Payment History for this Supplier */}
        <div className="split-2">
          <section className="surface stack">
            <div className="between">
              <h3 style={{ margin: 0, fontSize: 16 }}>Purchase bills</h3>
              <span className="badge">{activeAccount.bills.length}</span>
            </div>
            {activeAccount.bills.length ? (
              <div className="row-list">
                {activeAccount.bills.map((tx) => {
                  const due = Math.max(0, tx.totalMinor - tx.paidMinor);
                  const itemsSummary = tx.lines
                    .map((l) => `${l.productName} × ${l.qty}`)
                    .join(", ");
                  return (
                    <SwipeToDelete
                      key={tx.id}
                      label={tx.number}
                      onDelete={() => onDeleteTx(tx.id)}
                    >
                      <button
                        type="button"
                        className="row-item"
                        onClick={() => onSelectTx(tx)}
                      >
                        <span className="row-icon">
                          <Package size={16} />
                        </span>
                        <span
                          style={{
                            flex: 1,
                            minWidth: 0,
                            display: "flex",
                            flexDirection: "column",
                            gap: 2,
                          }}
                        >
                          <strong style={{ fontSize: 13.5 }}>
                            {tx.number} · {itemsSummary || "Raw material"}
                          </strong>
                          <small className="muted" style={{ fontSize: 12 }}>
                            {tx.date} · Paid {formatMoney(tx.paidMinor, ccy)}
                            {tx.discountMinor > 0
                              ? ` · Disc -${formatMoney(tx.discountMinor, ccy)}`
                              : ""}
                          </small>
                        </span>
                        <span
                          style={{
                            display: "flex",
                            flexDirection: "column",
                            alignItems: "flex-end",
                            gap: 2,
                            flexShrink: 0,
                          }}
                        >
                          <strong style={{ fontSize: 13.5 }}>
                            {formatMoney(tx.totalMinor, ccy)}
                          </strong>
                          <small
                            style={{
                              fontSize: 11.5,
                              fontWeight: 600,
                              color: due > 0 ? "var(--red)" : "var(--green)",
                            }}
                          >
                            {due > 0
                              ? `Due ${formatMoney(due, ccy)}`
                              : "Paid"}
                          </small>
                        </span>
                      </button>
                    </SwipeToDelete>
                  );
                })}
              </div>
            ) : (
              <p className="muted" style={{ margin: 0 }}>
                No purchases recorded from {activeAccount.name} yet.
              </p>
            )}
          </section>

          <section className="surface stack">
            <div className="between">
              <h3 style={{ margin: 0, fontSize: 16 }}>Payments</h3>
              <span className="badge">{activeAccount.payments.length}</span>
            </div>
            {activeAccount.payments.length ? (
              <div className="row-list">
                {activeAccount.payments.map((p) => (
                  <div
                    key={p.id}
                    className="row-item"
                    style={{ cursor: "default" }}
                  >
                    <span className="row-icon">
                      <WalletIcon size={16} />
                    </span>
                    <span style={{ flex: 1, minWidth: 0 }}>
                      <strong style={{ fontSize: 13.5 }}>{p.number}</strong>
                      <div className="muted" style={{ fontSize: 12 }}>
                        {p.date} · {p.account}
                        {p.note ? ` · ${p.note}` : ""}
                      </div>
                    </span>
                    <strong style={{ color: "var(--green)" }}>
                      {formatMoney(p.paidMinor, ccy)}
                    </strong>
                  </div>
                ))}
              </div>
            ) : (
              <p className="muted" style={{ margin: 0 }}>
                Settlement payments will appear here.
              </p>
            )}
          </section>
        </div>
      </div>
    );
  }

  const visibleBills = allBills.slice(0, billLimit);

  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="between" style={{ flexWrap: "wrap", gap: 10 }}>
        <div className="strip">
          <button
            type="button"
            className="btn btn-sm btn-primary"
            onClick={() => onOpenComposer("Purchase")}
          >
            <Plus size={14} />
            New purchase
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => onOpenComposer("Supplier")}
          >
            <Plus size={14} />
            Add Manufacturer / Wholesaler
          </button>
          {trashCount > 0 && (
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={onOpenTrash}
            >
              <Trash2 size={14} />
              Trash ({trashCount})
            </button>
          )}
        </div>

        <SegmentedControl
          label="Purchases view"
          options={onSaveBook ? ["Accounts", "All Bills", "Purchase Orders"] : ["Accounts", "All Bills"]}
          value={view}
          onChange={(v) => setView(v as "Accounts" | "All Bills" | "Purchase Orders")}
        />
      </div>

      {/* Private Purchases Summary (kept off the main Home dashboard) */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
          gap: 12,
        }}
      >
        <div className="kpi-tile" style={{ cursor: "default", padding: 15 }}>
          <span className="muted" style={{ fontWeight: 600 }}>
            Manufacturers &amp; Wholesalers
          </span>
          <strong>{ledgers.length}</strong>
        </div>
        <div className="kpi-tile" style={{ cursor: "default", padding: 15 }}>
          <span className="muted" style={{ fontWeight: 600 }}>
            Total purchased
          </span>
          <strong>{formatMoney(totals.purchased, ccy)}</strong>
        </div>
        <div className="kpi-tile" style={{ cursor: "default", padding: 15 }}>
          <span className="muted" style={{ fontWeight: 600 }}>
            Total paid
          </span>
          <strong style={{ color: "var(--green)" }}>
            {formatMoney(totals.paid, ccy)}
          </strong>
        </div>
        <div className="kpi-tile" style={{ cursor: "default", padding: 15 }}>
          <span className="muted" style={{ fontWeight: 600 }}>
            Total payable
          </span>
          <strong
            style={{
              color: totals.due > 0 ? "var(--red)" : "var(--green)",
            }}
          >
            {formatMoney(totals.due, ccy)}
          </strong>
        </div>
      </div>

      {view === "Purchase Orders" && onSaveBook ? (
        <PurchaseOrdersSection
          book={book}
          onSaveBook={onSaveBook}
          staffMode={staffMode}
        />
      ) : view === "Accounts" ? (
        <section className="surface stack">
          <div className="between" style={{ flexWrap: "wrap", gap: 10 }}>
            <div className="strip">
              <h3 style={{ margin: 0, fontSize: 16 }}>Supplier accounts</h3>
              <span className="badge">{ledgers.length}</span>
            </div>
            <div className="strip" style={{ gap: 8, flexWrap: "wrap" }}>
              <SortSelect
                sortKey="suppliers.sort"
                value={supplierSort}
                onChange={(next) => {
                  setSupplierSort(next);
                  saveSortPref("suppliers.sort", next);
                }}
              />
              {ledgers.length > 0 && (
              <label className="search-pill" style={{ width: "100%", maxWidth: 260, flex: "1 1 180px" }}>
                <Search size={14} style={{ color: "var(--ink-3)" }} />
                <input
                  type="search"
                  placeholder="Filter manufacturer, wholesaler…"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                />
              </label>
            )}
            </div>
          </div>

          {visibleLedgers.length ? (
            <div className="row-list">
              {visibleLedgers.map((acc) => {
                const row = (
                  <button
                    type="button"
                    className="row-item"
                    onClick={() => setSelectedKey(acc.key)}
                  >
                    <span className="row-icon">
                      <Building2 size={16} />
                    </span>
                    <span
                      style={{
                        flex: 1,
                        minWidth: 0,
                        display: "flex",
                        flexDirection: "column",
                        gap: 2,
                      }}
                    >
                      <span className="strip" style={{ gap: 6 }}>
                        <strong style={{ fontSize: 14 }}>{acc.name}</strong>
                        <span className="badge" style={{ fontSize: 11 }}>
                          {acc.kind}
                        </span>
                      </span>
                      <small className="muted" style={{ fontSize: 12 }}>
                        {acc.bills.length} bill
                        {acc.bills.length === 1 ? "" : "s"} · Paid{" "}
                        {formatMoney(acc.paidMinor, ccy)}
                        {acc.phone ? ` · ${acc.phone}` : ""}
                      </small>
                    </span>
                    <span
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        alignItems: "flex-end",
                        gap: 2,
                        flexShrink: 0,
                      }}
                    >
                      <strong style={{ fontSize: 13.5 }}>
                        {formatMoney(acc.totalPurchasedMinor, ccy)}
                      </strong>
                      <small
                        style={{
                          fontSize: 11.5,
                          fontWeight: 600,
                          color:
                            acc.balanceDueMinor > 0
                              ? "var(--red)"
                              : "var(--green)",
                        }}
                      >
                        {acc.balanceDueMinor > 0
                          ? `Due ${formatMoney(acc.balanceDueMinor, ccy)}`
                          : "Settled"}
                      </small>
                    </span>
                  </button>
                );
                return acc.partyId ? (
                  <SwipeToDelete
                    key={acc.key}
                    label={acc.name}
                    onDelete={() => onDeleteParty(acc.partyId!)}
                  >
                    {row}
                  </SwipeToDelete>
                ) : (
                  <div key={acc.key}>{row}</div>
                );
              })}
            </div>
          ) : (
            <p className="muted" style={{ margin: 0 }}>
              {ledgers.length
                ? "No suppliers match your filter."
                : "Add a Manufacturer or Wholesaler, or record a purchase to keep supplier accounts & stock linked cleanly."}
            </p>
          )}
        </section>
      ) : (
        <section className="surface stack">
          <div className="between">
            <div className="strip">
              <h3 style={{ margin: 0, fontSize: 16 }}>All purchase bills</h3>
              <span className="badge">{allBills.length}</span>
            </div>
            <SortSelect
              sortKey="purchases.sort"
              value={purchaseSort}
              onChange={(next) => {
                setPurchaseSort(next);
                saveSortPref("purchases.sort", next);
              }}
            />
          </div>
          {visibleBills.length ? (
            <>
              <div className="row-list">
                {visibleBills.map((tx) => {
                  const due = Math.max(0, tx.totalMinor - tx.paidMinor);
                  const items = tx.lines
                    .map((l) => `${l.productName} × ${l.qty}`)
                    .join(", ");
                  return (
                    <SwipeToDelete
                      key={tx.id}
                      label={tx.number}
                      onDelete={() => onDeleteTx(tx.id)}
                    >
                      <button
                        type="button"
                        className="row-item"
                        onClick={() => onSelectTx(tx)}
                      >
                        <span className="row-icon">
                          <Package size={16} />
                        </span>
                        <span
                          style={{
                            flex: 1,
                            minWidth: 0,
                            display: "flex",
                            flexDirection: "column",
                            gap: 2,
                          }}
                        >
                          <strong style={{ fontSize: 13.5 }}>
                            {tx.number} · {tx.partyName || "Supplier"}
                          </strong>
                          <small className="muted" style={{ fontSize: 12 }}>
                            {tx.date} · {items} · Paid{" "}
                            {formatMoney(tx.paidMinor, ccy)}
                          </small>
                        </span>
                        <span
                          style={{
                            display: "flex",
                            flexDirection: "column",
                            alignItems: "flex-end",
                            gap: 2,
                            flexShrink: 0,
                          }}
                        >
                          <strong style={{ fontSize: 13.5 }}>
                            {formatMoney(tx.totalMinor, ccy)}
                          </strong>
                          <small
                            style={{
                              fontSize: 11.5,
                              fontWeight: 600,
                              color: due > 0 ? "var(--red)" : "var(--green)",
                            }}
                          >
                            {due > 0
                              ? `Due ${formatMoney(due, ccy)}`
                              : "Paid"}
                          </small>
                        </span>
                      </button>
                    </SwipeToDelete>
                  );
                })}
              </div>
              {allBills.length > billLimit && (
                <div style={{ marginTop: 12, textAlign: "center" }}>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => setBillLimit((n) => n + PAGE_SIZE)}
                  >
                    Show more ({allBills.length - billLimit} remaining)
                  </button>
                </div>
              )}
            </>
          ) : (
            <p className="muted" style={{ margin: 0 }}>
              No purchase bills recorded in this period yet.
            </p>
          )}
        </section>
      )}
    </div>
  );
});
