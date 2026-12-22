import { memo, useDeferredValue, useMemo, useState } from "react";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Cloud,
  Copy,
  CreditCard,
  Download,
  Globe,
  Lock,
  LogOut,
  Mail,
  Package,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Shield,
  ShoppingBag,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import { isAdminEmail } from "../core/appMeta.ts";
import {
  SUBSCRIPTION_PLANS,
  evaluateSubscription,
  type SubscriptionRecord,
} from "../core/subscription.ts";
import { LANGUAGE_OPTIONS, useI18n, type LangCode } from "../core/i18n.ts";
import {
  buildRecoveryEmailUrls,
  clearPinForScope,
  savePinForScope,
  verifyPinAgainstRecord,
  type PinLength,
  type PinRecord,
} from "../core/pin.ts";
import { formatMoney, todayISO } from "../core/money.ts";
import { orderProfitMinor, productDisplayName, type computeSummary } from "../core/ledger.ts";
import {
  WALLETS,
  type LedgerBook,
  type Party,
  type Product,
  type Transaction,
} from "../core/types.ts";
import { decodeCompact, encodeCompact } from "../storage/compact.ts";
import { googleConfigured, type DriveSession } from "../storage/drive.ts";
import { SegmentedControl } from "../components/UI.tsx";
import { SwipeToDelete } from "../components/SwipeToDelete.tsx";
import { TransactionsChart } from "../components/TransactionsChart.tsx";
import type { ComposerMode } from "../components/Composer.tsx";

const PAGE_SIZE = 50;

const TxRow = memo(function TxRow({
  tx,
  currency,
  onSelect,
}: {
  tx: Transaction;
  currency: string;
  onSelect: (tx: Transaction) => void;
}) {
  const profit = tx.type === "Sale" && tx.status !== "Returned" ? orderProfitMinor(tx) : null;
  return (
    <button
      type="button"
      className="row-item"
      onClick={() => onSelect(tx)}
    >
      <span className="row-icon">
        {tx.type === "Sale" || tx.type === "Order" ? (
          <ShoppingBag size={16} />
        ) : tx.type === "Purchase" ? (
          <Package size={16} />
        ) : tx.type === "Expense" ? (
          <ArrowUpRight size={16} />
        ) : (
          <ArrowDownLeft size={16} />
        )}
      </span>
      <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
        <strong
          style={{
            fontSize: 13.5,
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
          }}
        >
          {tx.number} · {tx.partyName || tx.category || tx.type}
        </strong>
        <small className="muted" style={{ fontSize: 12 }}>
          {tx.date}
          {tx.channel ? ` · ${tx.channel}` : ""}
          {tx.orderRef ? ` #${tx.orderRef}` : ""}
          {tx.status !== "Paid" ? ` · ${tx.status}` : ""}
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
          {formatMoney(tx.totalMinor, currency)}
        </strong>
        {profit !== null && (
          <small
            style={{
              fontSize: 11.5,
              fontWeight: 600,
              color: profit >= 0 ? "var(--green)" : "var(--red)",
            }}
          >
            Profit {formatMoney(profit, currency)}
          </small>
        )}
      </span>
    </button>
  );
});

export const HomePage = memo(function HomePage({
  book,
  summary,
  onOpenComposer,
  onSelectTx,
  onNavigate,
}: {
  book: LedgerBook;
  summary: ReturnType<typeof computeSummary>;
  onOpenComposer: (mode: ComposerMode) => void;
  onSelectTx: (tx: Transaction) => void;
  onNavigate: (tab: "Sales" | "Stock" | "Money") => void;
}) {
  const ccy = book.profile.currency;
  const purchaseBillIds = new Set(
    book.transactions.filter((t) => t.type === "Purchase").map((t) => t.id),
  );
  const homeActivity = summary.periodTx.filter(
    (t) =>
      t.type !== "Purchase" &&
      !(t.type === "Payment" && t.refTxId && purchaseBillIds.has(t.refTxId)),
  );
  const dueList = book.transactions.filter(
    (t) =>
      t.type === "Sale" &&
      t.status !== "Returned" &&
      t.totalMinor > t.paidMinor,
  );

  const tiles: { label: string; value: number; tab: "Sales" | "Stock" | "Money" }[] = [
    { label: "Receivable", value: summary.receivableMinor, tab: "Sales" },
    { label: "Gross profit", value: summary.grossProfitMinor, tab: "Sales" },
    { label: "Inventory", value: summary.inventoryValueMinor, tab: "Stock" },
    { label: "Cash & Bank", value: summary.cashTotalMinor, tab: "Money" },
  ];

  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="hero-grid">
        <TransactionsChart
          currency={ccy}
          series={summary.series}
          channels={summary.channels}
          totals={{
            ...summary,
            txCount: summary.periodTx.length,
          }}
          onNewSale={() => onOpenComposer("Sale")}
          onOpenMoney={() => onNavigate("Money")}
        />

        <div className="kpi-grid">
          {tiles.map((t, i) => (
            <button
              key={t.label}
              type="button"
              className="kpi-tile"
              style={{ animationDelay: `${i * 45}ms` }}
              onClick={() => onNavigate(t.tab)}
            >
              <div className="between" style={{ width: "100%" }}>
                <span className="muted" style={{ fontWeight: 600 }}>
                  {t.label}
                </span>
                <ArrowUpRight size={15} style={{ color: "var(--ink-3)" }} />
              </div>
              <strong>{formatMoney(t.value, ccy)}</strong>
            </button>
          ))}
        </div>
      </div>

      <div className="split-2">
        <section className="surface">
          <div className="between" style={{ marginBottom: 10 }}>
            <h3 style={{ margin: 0, fontSize: 16 }}>Recent activity</h3>
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => onNavigate("Sales")}
            >
              View all
            </button>
          </div>
          {homeActivity.length ? (
            <div className="row-list">
              {homeActivity.slice(0, 7).map((tx) => (
                <TxRow
                  key={tx.id}
                  tx={tx}
                  currency={ccy}
                  onSelect={onSelectTx}
                />
              ))}
            </div>
          ) : (
            <p className="muted" style={{ margin: 0 }}>
              No entries recorded yet.
            </p>
          )}
        </section>

        <section className="surface stack">
          <div className="between">
            <h3 style={{ margin: 0, fontSize: 16 }}>
              Due settlements · {dueList.length}
            </h3>
          </div>
          {dueList.length ? (
            <div className="row-list">
              {dueList.slice(0, 4).map((tx) => (
                <TxRow
                  key={tx.id}
                  tx={tx}
                  currency={ccy}
                  onSelect={onSelectTx}
                />
              ))}
            </div>
          ) : (
            <p className="muted" style={{ margin: 0 }}>
              All customer invoices are settled.
            </p>
          )}

          <div
            className="stack"
            style={{
              gap: 8,
              paddingTop: 12,
              borderTop: "1px solid var(--line)",
            }}
          >
            <strong style={{ fontSize: 13.5 }}>Accounts</strong>
            {WALLETS.map((w) => (
              <div key={w} className="between" style={{ fontSize: 13.5 }}>
                <span className="muted">{w}</span>
                <strong>{formatMoney(summary.walletBalances[w], ccy)}</strong>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
});

export const SalesPage = memo(function SalesPage({
  book,
  rows,
  trashCount,
  onOpenComposer,
  onOpenTrash,
  onSelectTx,
  onDeleteTx,
}: {
  book: LedgerBook;
  rows: Transaction[];
  trashCount: number;
  onOpenComposer: (mode: ComposerMode) => void;
  onOpenTrash: () => void;
  onSelectTx: (tx: Transaction) => void;
  onDeleteTx: (txId: string) => Promise<void>;
}) {
  const [channel, setChannel] = useState("All");
  const [limit, setLimit] = useState(PAGE_SIZE);
  const salesRows = useMemo(
    () =>
      rows.filter((t) => {
        if (t.type !== "Sale" && t.type !== "Order") return false;
        if (channel === "All") return true;
        return (t.channel || "In store") === channel;
      }),
    [rows, channel],
  );
  const visibleSales = salesRows.slice(0, limit);

  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="between" style={{ flexWrap: "wrap" }}>
        <div className="strip">
          <button
            type="button"
            className="btn btn-sm btn-primary"
            onClick={() => onOpenComposer("Sale")}
          >
            <Plus size={14} />
            New sale
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => onOpenComposer("Order")}
          >
            <Plus size={14} />
            New order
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

        <div style={{ maxWidth: "100%", overflowX: "auto", scrollbarWidth: "none" }}>
          <SegmentedControl
            label="Filter channel"
            options={[
              "All",
              "In store",
              "Instagram",
              "WhatsApp",
              "Amazon",
              "Meesho",
            ]}
            value={channel}
            onChange={(next) => {
              setChannel(next);
              setLimit(PAGE_SIZE);
            }}
          />
        </div>
      </div>

      <section className="surface">
        <div className="between" style={{ marginBottom: 10 }}>
          <h3 style={{ margin: 0, fontSize: 16 }}>
            {channel === "All"
              ? "Sales & channel orders"
              : `${channel} orders`}
          </h3>
          <span className="badge">{salesRows.length}</span>
        </div>
        {visibleSales.length ? (
          <>
            <div className="row-list">
              {visibleSales.map((tx) => (
                <SwipeToDelete
                  key={tx.id}
                  label={tx.number}
                  onDelete={() => onDeleteTx(tx.id)}
                >
                  <TxRow
                    tx={tx}
                    currency={book.profile.currency}
                    onSelect={onSelectTx}
                  />
                </SwipeToDelete>
              ))}
            </div>
            {salesRows.length > limit && (
              <div style={{ marginTop: 12, textAlign: "center" }}>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setLimit((n) => n + PAGE_SIZE)}
                >
                  Show more ({salesRows.length - limit} remaining)
                </button>
              </div>
            )}
          </>
        ) : (
          <p className="muted" style={{ margin: 0 }}>
            No sales or orders in this channel yet.
          </p>
        )}
      </section>
    </div>
  );
});

export const StockPage = memo(function StockPage({
  book,
  trashCount,
  onOpenComposer,
  onOpenTrash,
  onEditProduct,
  onAddVariant,
  onDeleteProduct,
}: {
  book: LedgerBook;
  trashCount: number;
  onOpenComposer: (mode: ComposerMode) => void;
  onOpenTrash: () => void;
  onEditProduct: (p: Product) => void;
  onAddVariant: (p: Product) => void;
  onDeleteProduct: (productId: string) => Promise<void>;
}) {
  const ccy = book.profile.currency;
  const [filter, setFilter] = useState("");
  const deferredFilter = useDeferredValue(filter);
  const [confirmId, setConfirmId] = useState("");
  const [limit, setLimit] = useState(PAGE_SIZE);

  const lowCount = useMemo(
    () =>
      book.products.filter(
        (p) => p.trackStock !== false && p.stock <= p.minStock,
      ).length,
    [book.products],
  );

  const visibleProducts = useMemo(() => {
    const q = deferredFilter.trim().toLowerCase();
    if (!q) return book.products;
    return book.products.filter((p) =>
      `${p.name} ${p.variant || ""} ${p.sku} ${p.category}`
        .toLowerCase()
        .includes(q),
    );
  }, [book.products, deferredFilter]);
  const pagedProducts = visibleProducts.slice(0, limit);

  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="between" style={{ flexWrap: "wrap" }}>
        <div className="strip">
          <button
            type="button"
            className="btn btn-sm btn-primary"
            onClick={() => onOpenComposer("Product")}
          >
            <Plus size={14} />
            Add product
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => onOpenComposer("Purchase")}
          >
            <Plus size={14} />
            Record purchase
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
        {lowCount > 0 && (
          <span className="badge warn">{lowCount} low stock</span>
        )}
      </div>

      <section className="surface stack">
        <div className="between" style={{ flexWrap: "wrap" }}>
          <div className="strip">
            <h3 style={{ margin: 0, fontSize: 16 }}>Catalog</h3>
            <span className="badge">{book.products.length}</span>
          </div>
          {book.products.length > 0 && (
            <label className="search-pill" style={{ width: "100%", maxWidth: 260, flex: "1 1 180px" }}>
              <Search size={14} style={{ color: "var(--ink-3)" }} />
              <input
                type="search"
                placeholder="Filter products, SKU…"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              />
            </label>
          )}
        </div>
        {pagedProducts.length ? (
          <>
            <div className="row-list">
              {pagedProducts.map((p) => (
              <SwipeToDelete
                key={p.id}
                label={productDisplayName(p)}
                onDelete={() => onDeleteProduct(p.id)}
              >
              <div
                className="row-item"
                style={{ cursor: "default", flexWrap: "wrap" }}
              >
                <span className="row-icon">
                  <Package size={16} />
                </span>
                <span
                  style={{
                    flex: "1 1 180px",
                    minWidth: 0,
                    display: "flex",
                    flexDirection: "column",
                    gap: 3,
                  }}
                >
                  <strong style={{ fontSize: 13.5 }}>
                    {productDisplayName(p)}
                  </strong>
                  <small className="muted" style={{ fontSize: 12 }}>
                    {p.category}
                    {p.sku ? ` · ${p.sku}` : ""} · Cost{" "}
                    {formatMoney(p.costMinor, ccy)}
                  </small>
                </span>
                <span
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "flex-end",
                    gap: 3,
                  }}
                >
                  <strong style={{ fontSize: 13.5 }}>
                    {formatMoney(p.priceMinor, ccy)}
                  </strong>
                  {p.trackStock === false ? (
                    <span className="badge">Untracked</span>
                  ) : (
                    <span
                      className={`badge ${p.stock <= p.minStock ? "warn" : "good"}`}
                    >
                      {p.stock} {p.unit}
                    </span>
                  )}
                </span>
                <div className="strip">
                  <button
                    type="button"
                    className="btn btn-sm"
                    title="Add another variant of this item"
                    onClick={() => onAddVariant(p)}
                  >
                    <Plus size={13} />
                    Variant
                  </button>
                  <button
                    type="button"
                    className="btn btn-icon btn-ghost"
                    aria-label={`Edit ${productDisplayName(p)}`}
                    title="Edit product"
                    onClick={() => onEditProduct(p)}
                  >
                    <Pencil size={15} />
                  </button>
                  {confirmId === p.id ? (
                    <div className="strip">
                      <button
                        type="button"
                        className="btn btn-sm btn-danger"
                        onClick={async () => {
                          await onDeleteProduct(p.id);
                          setConfirmId("");
                        }}
                      >
                        Remove
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        onClick={() => setConfirmId("")}
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-icon btn-ghost"
                      aria-label={`Remove ${productDisplayName(p)}`}
                      title="Remove product"
                      onClick={() => setConfirmId(p.id)}
                    >
                      <Trash2 size={15} />
                    </button>
                  )}
                </div>
              </div>
              </SwipeToDelete>
            ))}
            </div>
            {visibleProducts.length > limit && (
              <div style={{ marginTop: 12, textAlign: "center" }}>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setLimit((n) => n + PAGE_SIZE)}
                >
                  Show more ({visibleProducts.length - limit} remaining)
                </button>
              </div>
            )}
          </>
        ) : (
          <p className="muted" style={{ margin: 0 }}>
            {book.products.length
              ? "No products match your filter."
              : "Add your first product to track prices, SKUs, and optional inventory."}
          </p>
        )}
      </section>
    </div>
  );
});

export const MoneyPage = memo(function MoneyPage({
  book,
  summary,
  trashCount,
  onOpenComposer,
  onOpenTrash,
  onEditParty,
  onDeleteParty,
  onDeleteTx,
  onSelectTx,
}: {
  book: LedgerBook;
  summary: ReturnType<typeof computeSummary>;
  trashCount: number;
  onOpenComposer: (mode: ComposerMode) => void;
  onOpenTrash: () => void;
  onEditParty: (party: Party) => void;
  onDeleteParty: (partyId: string) => Promise<void>;
  onDeleteTx: (txId: string) => Promise<void>;
  onSelectTx: (tx: Transaction) => void;
}) {
  const ccy = book.profile.currency;
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [partyLimit, setPartyLimit] = useState(20);
  const [confirmPartyId, setConfirmPartyId] = useState("");
  const expenses = useMemo(
    () => summary.periodTx.filter((t) => t.type === "Expense"),
    [summary.periodTx],
  );
  const visibleExpenses = expenses.slice(0, limit);
  const visibleParties = book.parties.slice(0, partyLimit);

  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="strip">
        <button
          type="button"
          className="btn btn-sm btn-primary"
          onClick={() => onOpenComposer("Expense")}
        >
          <Plus size={14} />
          Add expense
        </button>
        <button
          type="button"
          className="btn btn-sm"
          onClick={() => onOpenComposer("Party")}
        >
          <Plus size={14} />
          Add customer / party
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

      <div className="split-2">
        <section className="surface stack">
          <h3 style={{ margin: 0, fontSize: 16 }}>Profit &amp; Loss</h3>
          <div className="between">
            <span className="muted">Net revenue</span>
            <strong>{formatMoney(summary.revenueMinor, ccy)}</strong>
          </div>
          <div className="between">
            <span className="muted">Cost of goods sold</span>
            <span>-{formatMoney(summary.cogsMinor, ccy)}</span>
          </div>
          <div className="between">
            <span className="muted">Courier, commission &amp; packing</span>
            <span>-{formatMoney(summary.orderCostsMinor, ccy)}</span>
          </div>
          <div className="between">
            <span className="muted">Operating expenses</span>
            <span>-{formatMoney(summary.expensesMinor, ccy)}</span>
          </div>
          <div
            className="between"
            style={{
              paddingTop: 10,
              borderTop: "1px solid var(--line)",
              fontSize: 16,
            }}
          >
            <strong>Net profit</strong>
            <strong
              style={{
                color:
                  summary.netProfitMinor >= 0 ? "var(--green)" : "var(--red)",
              }}
            >
              {formatMoney(summary.netProfitMinor, ccy)}
            </strong>
          </div>
        </section>

        <section className="surface stack">
          <div className="between">
            <h3 style={{ margin: 0, fontSize: 16 }}>
              Customers &amp; Parties · {book.parties.length}
            </h3>
          </div>
          {visibleParties.length ? (
            <>
              <div className="row-list">
                {visibleParties.map((p) => (
                  <SwipeToDelete
                    key={p.id}
                    label={p.name}
                    onDelete={() => onDeleteParty(p.id)}
                  >
                  <div
                    className="row-item"
                    style={{ cursor: "default", flexWrap: "wrap" }}
                  >
                    <span style={{ flex: "1 1 160px", minWidth: 0 }}>
                      <strong style={{ fontSize: 13.5 }}>{p.name}</strong>
                      <div className="muted" style={{ fontSize: 12 }}>
                        {p.kind}
                        {p.phone ? ` · ${p.phone}` : ""}
                      </div>
                    </span>
                    <div className="strip">
                      <button
                        type="button"
                        className="btn btn-icon btn-ghost"
                        aria-label={`Edit ${p.name}`}
                        title="Edit party"
                        onClick={() => onEditParty(p)}
                      >
                        <Pencil size={15} />
                      </button>
                      {confirmPartyId === p.id ? (
                        <div className="strip">
                          <button
                            type="button"
                            className="btn btn-sm btn-danger"
                            onClick={async () => {
                              await onDeleteParty(p.id);
                              setConfirmPartyId("");
                            }}
                          >
                            Remove
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm btn-ghost"
                            onClick={() => setConfirmPartyId("")}
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-icon btn-ghost"
                          aria-label={`Delete ${p.name}`}
                          title="Move to Trash"
                          onClick={() => setConfirmPartyId(p.id)}
                        >
                          <Trash2 size={15} />
                        </button>
                      )}
                    </div>
                  </div>
                  </SwipeToDelete>
                ))}
              </div>
              {book.parties.length > partyLimit && (
                <div style={{ textAlign: "center" }}>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => setPartyLimit((n) => n + 20)}
                  >
                    Show more ({book.parties.length - partyLimit} remaining)
                  </button>
                </div>
              )}
            </>
          ) : (
            <p className="muted" style={{ margin: 0 }}>
              Add customers, wholesalers, or manufacturers to manage accounts.
            </p>
          )}
        </section>
      </div>

      <section className="surface">
        <div className="between" style={{ marginBottom: 10 }}>
          <h3 style={{ margin: 0, fontSize: 16 }}>Expenses</h3>
          <span className="badge">{expenses.length}</span>
        </div>
        {visibleExpenses.length ? (
          <>
            <div className="row-list">
              {visibleExpenses.map((tx) => (
                <SwipeToDelete
                  key={tx.id}
                  label={tx.number}
                  onDelete={() => onDeleteTx(tx.id)}
                >
                  <TxRow tx={tx} currency={ccy} onSelect={onSelectTx} />
                </SwipeToDelete>
              ))}
            </div>
            {expenses.length > limit && (
              <div style={{ marginTop: 12, textAlign: "center" }}>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setLimit((n) => n + PAGE_SIZE)}
                >
                  Show more ({expenses.length - limit} remaining)
                </button>
              </div>
            )}
          </>
        ) : (
          <p className="muted" style={{ margin: 0 }}>
            No expenses recorded in this period.
          </p>
        )}
      </section>
    </div>
  );
});

export const SettingsPage = memo(function SettingsPage({
  book,
  books,
  session,
  trashCount,
  pinRecord,
  subRecord,
  syncState,
  syncLabel,
  lastSyncedAt,
  onConnectGoogle,
  onSyncNow,
  onSignOut,
  onRestoreBooks,
  onOpenComposer,
  onOpenTrash,
  onPinUpdated,
  onLockNow,
  onOpenPlans,
  onOpenAdmin,
}: {
  book: LedgerBook;
  books: LedgerBook[];
  session?: DriveSession;
  trashCount: number;
  pinRecord: PinRecord | null;
  subRecord: SubscriptionRecord;
  syncState: "synced" | "saving" | "warn" | "error" | "offline";
  syncLabel: string;
  lastSyncedAt?: string;
  onConnectGoogle: () => Promise<void>;
  onSyncNow: () => Promise<void>;
  onSignOut: () => void;
  onRestoreBooks: (books: LedgerBook[]) => Promise<void>;
  onOpenComposer: (mode: ComposerMode) => void;
  onOpenTrash: () => void;
  onPinUpdated: (next: PinRecord | null) => void;
  onLockNow: () => void;
  onOpenPlans: () => void;
  onOpenAdmin?: () => void;
}) {
  const { lang, setLang, t } = useI18n();
  const [pass, setPass] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  const subStatus = useMemo(() => evaluateSubscription(subRecord), [subRecord]);

  // App Lock PIN settings state
  const [pinMode, setPinMode] = useState<"idle" | "set" | "update" | "remove">("idle");
  const [currentPin, setCurrentPin] = useState("");
  const [pinLen, setPinLen] = useState<PinLength>(pinRecord?.length || 4);
  const [newPin, setNewPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [recoveryEmail, setRecoveryEmail] = useState(
    pinRecord?.recoveryEmail || session?.user.email || "",
  );
  const [issuedCode, setIssuedCode] = useState("");
  const [pinErr, setPinErr] = useState("");

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setMsg("");
    try {
      await fn();
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function saveBackup(allBooks: boolean) {
    const selected = allBooks ? books : [book];
    const bytes = await encodeCompact(selected, pass);
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const blob = new Blob([copy], {
      type: pass ? "application/json" : "application/gzip",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download =
      (allBooks
        ? "Folio Sales Manager Backup - All - "
        : "Folio Sales Manager Backup - ") +
      todayISO() +
      (pass ? ".ledgerly" : ".lgz");
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    const kb = Math.max(1, Math.round(bytes.byteLength / 1024));
    setMsg(`Saved compact backup (${kb} KB).`);
  }

  async function restoreFile(file: File) {
    const restored = await decodeCompact(await file.arrayBuffer(), pass);
    await onRestoreBooks(restored);
    setMsg(
      `Restored ${restored.length} business${restored.length === 1 ? "" : "es"}.`,
    );
  }

  return (
    <div className="stack" style={{ gap: 18 }}>
      {/* Business Profile */}
      <section className="surface between" style={{ flexWrap: "wrap" }}>
        <div>
          <h3 style={{ margin: "0 0 4px" }}>{book.profile.name}</h3>
          <p className="muted" style={{ margin: 0 }}>
            {book.profile.businessType} · {book.profile.currency} ·{" "}
            {book.profile.taxEnabled
              ? `Tax (${book.profile.taxId || "Enabled"})`
              : "Tax off"}
          </p>
          {(book.profile.address || book.profile.phone || book.profile.instagram) && (
            <p className="muted" style={{ margin: "4px 0 0", fontSize: "0.82rem" }}>
              {[book.profile.address, book.profile.phone, book.profile.instagram]
                .filter(Boolean)
                .join(" · ")}
            </p>
          )}
        </div>
        <div className="strip">
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => onOpenComposer("Profile")}
          >
            Edit business
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => onOpenComposer("NewBusiness")}
          >
            New business
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={onOpenTrash}
          >
            <Trash2 size={14} />
            Trash ({trashCount})
          </button>
        </div>
      </section>

      {/* Google Account Sync */}
      <section className="surface stack">
        <div className="between" style={{ flexWrap: "wrap" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <span
              className="row-icon"
              style={{
                background: "var(--accent-soft)",
                color: "var(--accent)",
              }}
            >
              <Cloud size={18} />
            </span>
            <div>
              <h3 style={{ margin: 0 }}>Google Account Sync</h3>
              <small className="muted">
                {session
                  ? `${session.user.email} · ${syncLabel}${lastSyncedAt ? ` (${lastSyncedAt})` : ""}`
                  : 'Saves directly to "Folio Sales Manager Backup" in your Google Drive.'}
              </small>
            </div>
          </div>
          <span
            className={`badge ${
              syncState === "synced"
                ? "good"
                : syncState === "saving"
                  ? "accent"
                  : syncState === "warn"
                    ? "warn"
                    : syncState === "error"
                      ? "bad"
                      : ""
            }`}
          >
            {syncLabel}
          </span>
        </div>

        {!googleConfigured && (
          <p className="info-banner" style={{ margin: 0 }}>
            <span>
              Add <code>VITE_GOOGLE_CLIENT_ID</code> to <code>.env.local</code>{" "}
              and rebuild to enable direct Google sign-in.
            </span>
          </p>
        )}

        <div className="strip">
          {session ? (
            <>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                disabled={busy}
                onClick={() => run(onSyncNow)}
              >
                <RefreshCw size={14} />
                Sync now
              </button>
              <button
                type="button"
                className="btn btn-sm"
                disabled={busy}
                onClick={() => run(onConnectGoogle)}
              >
                Switch account
              </button>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={onSignOut}
              >
                <LogOut size={14} />
                Log out
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className="btn btn-sm btn-accent"
                disabled={busy || !googleConfigured}
                onClick={() => run(onConnectGoogle)}
              >
                <Cloud size={14} />
                Connect Google account
              </button>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={onSignOut}
              >
                <LogOut size={14} />
                Log out
              </button>
            </>
          )}
        </div>
      </section>

      {/* Minimal Compact Backup */}
      <section className="surface stack">
        <div>
          <h3 style={{ margin: "0 0 4px" }}>Backup &amp; Restore</h3>
          <p className="muted" style={{ margin: 0 }}>
            Saves a single compact gzipped <code>.lgz</code> snapshot (~80%
            smaller than JSON) with zero clutter.
          </p>
        </div>

        <div className="strip">
          <button
            type="button"
            className="btn btn-sm btn-primary"
            disabled={busy}
            onClick={() => run(() => saveBackup(false))}
          >
            <Download size={14} />
            Save backup
          </button>
          {books.length > 1 && (
            <button
              type="button"
              className="btn btn-sm"
              disabled={busy}
              onClick={() => run(() => saveBackup(true))}
            >
              <Download size={14} />
              Save all ({books.length})
            </button>
          )}
          <label className="btn btn-sm" style={{ position: "relative" }}>
            <Upload size={14} />
            Restore backup
            <input
              type="file"
              accept=".lgz,.ledgerly"
              style={{
                position: "absolute",
                inset: 0,
                opacity: 0,
                cursor: "pointer",
              }}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) run(() => restoreFile(f));
                e.target.value = "";
              }}
            />
          </label>
        </div>

        <details
          style={{
            border: "1px solid var(--line)",
            borderRadius: 14,
            padding: "10px 14px",
            background: "var(--bg)",
          }}
        >
          <summary style={{ fontSize: 13, fontWeight: 600 }}>
            Optional password lock
          </summary>
          <label className="field" style={{ marginTop: 10 }}>
            Backup password (min 6 characters, leave blank for instant backup)
            <input
              type="password"
              autoComplete="off"
              value={pass}
              onChange={(e) => setPass(e.target.value)}
            />
          </label>
        </details>

        {msg && (
          <p className="muted" role="status" style={{ margin: 0 }}>
            {msg}
          </p>
        )}
      </section>

      {/* App Lock PIN (Optional 4 or 6 digits) */}
      <section className="surface stack">
        <div className="between" style={{ flexWrap: "wrap", gap: 10 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <span
              className="row-icon"
              style={{
                background: pinRecord ? "var(--green-soft)" : "var(--subtle)",
                color: pinRecord ? "var(--green)" : "var(--ink)",
              }}
            >
              <Lock size={18} />
            </span>
            <div>
              <h3 style={{ margin: 0 }}>App Lock PIN (Optional)</h3>
              <small className="muted">
                {pinRecord
                  ? `Active · ${pinRecord.length}-digit PIN asked on app open & reload`
                  : "Optionally protect your workspace with a 4- or 6-digit PIN"}
              </small>
            </div>
          </div>

          <div className="strip">
            <span className={`badge ${pinRecord ? "good" : ""}`}>
              {pinRecord ? `${pinRecord.length}-digit PIN On` : "Off"}
            </span>
            {pinRecord ? (
              <>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={onLockNow}
                >
                  <Lock size={13} />
                  Lock now
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => {
                    setPinErr("");
                    setCurrentPin("");
                    setNewPin("");
                    setConfirmPin("");
                    setPinLen(pinRecord.length);
                    setRecoveryEmail(
                      pinRecord.recoveryEmail || session?.user.email || "",
                    );
                    setPinMode((m) => (m === "update" ? "idle" : "update"));
                  }}
                >
                  Update PIN
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  style={{ color: "var(--red)" }}
                  onClick={() => {
                    setPinErr("");
                    setCurrentPin("");
                    setPinMode((m) => (m === "remove" ? "idle" : "remove"));
                  }}
                >
                  Remove
                </button>
              </>
            ) : (
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => {
                  setPinErr("");
                  setNewPin("");
                  setConfirmPin("");
                  setRecoveryEmail(session?.user.email || "");
                  setPinMode((m) => (m === "set" ? "idle" : "set"));
                }}
              >
                <Lock size={13} />
                Set PIN
              </button>
            )}
          </div>
        </div>

        {(pinMode === "set" || pinMode === "update") && (
          <form
            className="surface stack"
            style={{ padding: 14, borderRadius: 16, background: "var(--subtle)" }}
            onSubmit={async (e) => {
              e.preventDefault();
              setPinErr("");
              try {
                if (pinMode === "update" && pinRecord) {
                  const validOld = await verifyPinAgainstRecord(
                    currentPin,
                    pinRecord,
                  );
                  if (!validOld) {
                    throw Error("Current PIN is incorrect");
                  }
                }
                if (newPin !== confirmPin) {
                  throw Error("PIN confirmation does not match");
                }
                const saved = await savePinForScope({
                  email: session?.user.email,
                  pin: newPin,
                  length: pinLen,
                  recoveryEmail:
                    recoveryEmail.trim() || session?.user.email || undefined,
                });
                onPinUpdated(saved.record);
                setIssuedCode(saved.recoveryCode);
                setPinMode("idle");
                setCurrentPin("");
                setNewPin("");
                setConfirmPin("");
              } catch (error) {
                setPinErr((error as Error).message);
              }
            }}
          >
            <div className="form-grid">
              {pinMode === "update" && (
                <label className="field">
                  Current PIN
                  <input
                    type="password"
                    inputMode="numeric"
                    required
                    maxLength={pinRecord?.length || 6}
                    value={currentPin}
                    onChange={(e) =>
                      setCurrentPin(e.target.value.replace(/\D+/g, ""))
                    }
                    placeholder="Current PIN"
                  />
                </label>
              )}
              <label className="field">
                PIN length
                <select
                  value={pinLen}
                  onChange={(e) => {
                    setPinLen(Number(e.target.value) as PinLength);
                    setNewPin("");
                    setConfirmPin("");
                  }}
                >
                  <option value={4}>4-digit PIN</option>
                  <option value={6}>6-digit PIN</option>
                </select>
              </label>
              <label className="field">
                Recovery email (for reset)
                <input
                  type="email"
                  value={recoveryEmail}
                  onChange={(e) => setRecoveryEmail(e.target.value)}
                  placeholder="you@gmail.com"
                />
              </label>
              <label className="field">
                New {pinLen}-digit PIN
                <input
                  type="password"
                  inputMode="numeric"
                  required
                  maxLength={pinLen}
                  value={newPin}
                  onChange={(e) =>
                    setNewPin(
                      e.target.value.replace(/\D+/g, "").slice(0, pinLen),
                    )
                  }
                  placeholder={pinLen === 4 ? "••••" : "••••••"}
                />
              </label>
              <label className="field">
                Confirm PIN
                <input
                  type="password"
                  inputMode="numeric"
                  required
                  maxLength={pinLen}
                  value={confirmPin}
                  onChange={(e) =>
                    setConfirmPin(
                      e.target.value.replace(/\D+/g, "").slice(0, pinLen),
                    )
                  }
                  placeholder={pinLen === 4 ? "••••" : "••••••"}
                />
              </label>
            </div>
            {pinErr && (
              <p className="alert-banner" role="alert" style={{ margin: 0 }}>
                {pinErr}
              </p>
            )}
            <div className="strip">
              <button type="submit" className="btn btn-sm btn-accent">
                {pinMode === "update" ? "Save updated PIN" : "Enable PIN lock"}
              </button>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => setPinMode("idle")}
              >
                Cancel
              </button>
            </div>
          </form>
        )}

        {pinMode === "remove" && pinRecord && (
          <form
            className="surface stack"
            style={{ padding: 14, borderRadius: 16, background: "var(--subtle)" }}
            onSubmit={async (e) => {
              e.preventDefault();
              setPinErr("");
              const ok = await verifyPinAgainstRecord(currentPin, pinRecord);
              if (!ok) {
                setPinErr("Current PIN is incorrect");
                return;
              }
              clearPinForScope(session?.user.email);
              onPinUpdated(null);
              setIssuedCode("");
              setPinMode("idle");
            }}
          >
            <label className="field">
              Enter current {pinRecord.length}-digit PIN to remove lock
              <input
                type="password"
                inputMode="numeric"
                required
                maxLength={pinRecord.length}
                value={currentPin}
                onChange={(e) =>
                  setCurrentPin(
                    e.target.value.replace(/\D+/g, "").slice(0, pinRecord.length),
                  )
                }
                placeholder={pinRecord.length === 4 ? "••••" : "••••••"}
              />
            </label>
            {pinErr && (
              <p className="alert-banner" role="alert" style={{ margin: 0 }}>
                {pinErr}
              </p>
            )}
            <div className="strip">
              <button type="submit" className="btn btn-sm btn-danger">
                Confirm remove PIN
              </button>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => setPinMode("idle")}
              >
                Cancel
              </button>
            </div>
          </form>
        )}

        {issuedCode && (
          <div className="info-banner" style={{ alignItems: "flex-start" }}>
            <div className="stack" style={{ gap: 4 }}>
              <strong>Save your PIN Recovery Code: {issuedCode}</strong>
              <span style={{ fontSize: 12.5 }}>
                Email this code to yourself so you can reset your PIN anytime if forgotten.
              </span>
            </div>
            <div className="strip">
              {(recoveryEmail || session?.user.email) && (
                <>
                  <a
                    className="btn btn-sm btn-accent"
                    href={
                      buildRecoveryEmailUrls({
                        email: (recoveryEmail || session?.user.email)!,
                        recoveryCode: issuedCode,
                      }).gmailUrl
                    }
                    target="_blank"
                    rel="noreferrer"
                  >
                    <Mail size={13} />
                    Email to Gmail
                  </a>
                  <a
                    className="btn btn-sm"
                    href={
                      buildRecoveryEmailUrls({
                        email: (recoveryEmail || session?.user.email)!,
                        recoveryCode: issuedCode,
                      }).mailtoUrl
                    }
                  >
                    Mail App
                  </a>
                </>
              )}
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => {
                  void navigator.clipboard?.writeText(issuedCode);
                }}
              >
                <Copy size={13} />
                Copy
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Language Preferences */}
      <section className="surface between" style={{ flexWrap: "wrap", gap: 12 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <span
            className="row-icon"
            style={{ background: "var(--subtle)", color: "var(--ink)" }}
          >
            <Globe size={18} />
          </span>
          <div>
            <h3 style={{ margin: 0 }}>{t("label.language")}</h3>
            <small className="muted">
              Choose your preferred interface language (English default)
            </small>
          </div>
        </div>
        <select
          aria-label="Language"
          value={lang}
          onChange={(e) => setLang(e.target.value as LangCode)}
          style={{ width: "auto", minWidth: 160, maxWidth: "100%" }}
        >
          {LANGUAGE_OPTIONS.map((opt) => (
            <option key={opt.code} value={opt.code}>
              {opt.label}
            </option>
          ))}
        </select>
      </section>

      {/* Subscription & Cashfree Plan */}
      <section className="surface stack">
        <div className="between" style={{ flexWrap: "wrap", gap: 10 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <span
              className="row-icon"
                style={{
                  background:
                    subStatus.state === "active-paid" ||
                    subStatus.state === "active-lifetime"
                      ? "var(--green-soft)"
                      : "var(--accent-soft)",
                  color:
                    subStatus.state === "active-paid" ||
                    subStatus.state === "active-lifetime"
                      ? "var(--green)"
                      : "var(--accent)",
                }}
            >
              <CreditCard size={18} />
            </span>
            <div>
              <h3 style={{ margin: 0 }}>Subscription &amp; Plan</h3>
              <small className="muted">
                {subStatus.state === "active-lifetime"
                  ? "Lifetime Free Pro access · never expires"
                  : subStatus.state === "active-paid"
                    ? `Valid until ${new Date(subStatus.expiresAt).toLocaleDateString()} (${subStatus.daysLeft} days left)`
                    : subStatus.state === "active-trial"
                      ? `7-day free trial active · ends ${new Date(subStatus.expiresAt).toLocaleDateString()} (${subStatus.daysLeft}d left)`
                      : `Expired on ${new Date(subStatus.expiresAt).toLocaleDateString()}`}
              </small>
            </div>
          </div>
          <span
            className={`badge ${
              subStatus.state === "active-paid" ||
              subStatus.state === "active-lifetime"
                ? "good"
                : subStatus.state === "active-trial"
                  ? "accent"
                  : "bad"
            }`}
          >
            {subStatus.label}
          </span>
        </div>

        {subStatus.state !== "active-lifetime" && (
          <div className="plan-grid">
            {(["1m", "1y"] as const).map((planId) => {
              const p = SUBSCRIPTION_PLANS[planId];
              return (
                <div
                  key={planId}
                  className={`plan-card ${subStatus.plan === planId ? "selected" : ""}`}
                  style={{ cursor: "default" }}
                >
                  <div className="between" style={{ width: "100%", gap: 6 }}>
                    <strong style={{ fontSize: 14 }}>{p.label}</strong>
                    {p.savingsBadge && (
                      <span className="badge good" style={{ fontSize: 10.5 }}>
                        <Sparkles size={10} />
                        {p.savingsBadge}
                      </span>
                    )}
                  </div>
                  <div style={{ fontSize: 22, fontWeight: 700, letterSpacing: "-0.03em" }}>
                    ₹{p.priceInr.toLocaleString("en-IN")}
                  </div>
                  <small className="muted" style={{ fontSize: 11.5 }}>
                    {p.subtitle}
                  </small>
                </div>
              );
            })}
          </div>
        )}

        <div className="strip">
          {subStatus.state !== "active-lifetime" && (
            <button
              type="button"
              className="btn btn-sm btn-accent"
              onClick={onOpenPlans}
            >
              <CreditCard size={14} />
              {subStatus.state === "active-paid"
                ? "Extend / Manage Plan"
                : "Upgrade via Cashfree"}
            </button>
          )}
          {onOpenAdmin && isAdminEmail(session?.user.email) && (
            <button
              type="button"
              className="btn btn-sm"
              onClick={onOpenAdmin}
            >
              <Shield size={14} />
              Owner Admin Portal
            </button>
          )}
        </div>
      </section>
    </div>
  );
});
