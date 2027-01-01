import { memo, useDeferredValue, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowLeft,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Cloud,
  Copy,
  CreditCard,
  Download,
  Globe,
  Layers,
  Lock,
  LogOut,
  Mail,
  MessageCircle,
  MoreHorizontal,
  Package,
  Pencil,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Shield,
  ShoppingBag,
  Sparkles,
  Trash2,
  Upload,
  Users,
} from "lucide-react";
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
import { formatMoney, todayISO, toMinor } from "../core/money.ts";
import {
  buildCustomerCallUrl,
  computeCustomerCrm,
  sortAndFilterCustomers,
  type CustomerCrmSummary,
  type CustomerFilter,
  type CustomerSort,
} from "../core/crm.ts";
import { buildPaymentReminderUrl, computeDueReminders } from "../core/reports.ts";
import {
  filterProductsByStockAndQuery,
  groupProductsByParent,
  type StockFilter,
} from "../core/variants.ts";
import {
  computeCustomerLedgers,
  findDuplicateInvoiceNumbers,
  getPartyCustomerCode,
  isCustomerKind,
  orderProfitMinor,
  productDisplayName,
  type CustomerLedger,
  type computeSummary,
} from "../core/ledger.ts";
import {
  WALLETS,
  normalizeChannel,
  type LedgerBook,
  type Party,
  type Product,
  type Transaction,
  type Wallet,
} from "../core/types.ts";
import { ReportsPanel } from "../components/ReportsPanel.tsx";
import type { DailyClosing } from "../core/types.ts";
import { CompactAmount } from "../components/CompactAmount.tsx";
import { downloadLedgerExcel } from "../core/excelExport.ts";
import { decodeCompact, encodeCompact } from "../storage/compact.ts";
import {
  listPreMigrationBackups,
  savePreMigrationBackup,
  type PreMigrationBackup,
} from "../storage/idb.ts";
import { googleConfigured, type DriveSession } from "../storage/drive.ts";
import { SegmentedControl, Sheet } from "../components/UI.tsx";
import { ReminderSheet } from "../components/ReminderSheet.tsx";
import { SetupChecklist } from "../components/SetupChecklist.tsx";
import {
  isSetupChecklistDismissed,
  setSetupChecklistDismissed,
} from "../core/helpContent.ts";
import { StockLedgerView } from "../components/StockLedgerView.tsx";
import { AccountTransfersSection } from "../components/AccountTransfersSection.tsx";
import { CsvImportWizard } from "../components/CsvImportWizard.tsx";
import { PaymentDetailsSection } from "../components/PaymentDetailsSection.tsx";
import { SortSelect, ViewToggle } from "../components/SortViewControls.tsx";
import {
  compareDate,
  compareNumber,
  compareText,
  loadSortPref,
  loadViewPref,
  saveSortPref,
  saveViewPref,
  stableSort,
  type SortOptionId,
  type ViewMode,
} from "../core/preferences.ts";
import { SwipeToDelete } from "../components/SwipeToDelete.tsx";
import { TransactionsChart } from "../components/TransactionsChart.tsx";
import type { ComposerMode } from "../components/Composer.tsx";

const PAGE_SIZE = 50;

const TxRow = memo(function TxRow({
  tx,
  currency,
  onSelect,
  staffMode = false,
  isDuplicateNumber = false,
}: {
  tx: Transaction;
  currency: string;
  onSelect: (tx: Transaction) => void;
  staffMode?: boolean;
  isDuplicateNumber?: boolean;
}) {
  const profit = !staffMode && tx.type === "Sale" && tx.status !== "Returned" ? orderProfitMinor(tx) : null;
  const isSaleOrOrder = (tx.type === "Sale" || tx.type === "Order") && tx.status !== "Returned";
  const balanceDueMinor = isSaleOrOrder ? Math.max(0, tx.totalMinor - tx.paidMinor) : 0;
  const isPartial = isSaleOrOrder && balanceDueMinor > 0 && tx.paidMinor > 0;
  const isCredit = isSaleOrOrder && balanceDueMinor > 0 && tx.paidMinor <= 0;
  const isPaid = isSaleOrOrder && balanceDueMinor === 0 && tx.status === "Paid";
  const payClass = isPartial ? " pay-partial" : isCredit ? " pay-credit" : "";

  return (
    <button
      type="button"
      className={`row-item${payClass}`}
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
      <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 3 }}>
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
        <small
          className="muted"
          style={{
            fontSize: 12,
            display: "flex",
            alignItems: "center",
            gap: 6,
            flexWrap: "wrap",
            minWidth: 0,
          }}
        >
          <span>
            {tx.date}
            {tx.channel ? ` · ${normalizeChannel(tx.channel)}` : ""}
            {tx.orderRef ? ` #${tx.orderRef}` : ""}
            {!isSaleOrOrder && tx.status !== "Paid" ? ` · ${tx.status}` : ""}
          </span>
          {isPartial && (
            <>
              <span className="pay-pill partial">Partial</span>
              <span className="due-text partial" title={`Paid ${formatMoney(tx.paidMinor, currency)}`}>
                <CompactAmount minor={balanceDueMinor} currency={currency} prefix="Due " />
              </span>
            </>
          )}
          {isCredit && (
            <>
              <span className="pay-pill credit">Credit</span>
              <span className="due-text credit">
                <CompactAmount minor={balanceDueMinor} currency={currency} prefix="Due " />
              </span>
            </>
          )}
          {isPaid && <span className="pay-pill paid">Paid</span>}
          {isDuplicateNumber && (
            <span className="badge warn" style={{ fontSize: 10.5, padding: "1px 6px" }}>
              Duplicate
            </span>
          )}
        </small>
      </span>
      <span
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "flex-end",
          gap: 2,
          flexShrink: 0,
          textAlign: "right",
        }}
      >
        <strong style={{ fontSize: 13.5, fontVariantNumeric: "tabular-nums" }}>
          <CompactAmount minor={tx.totalMinor} currency={currency} />
        </strong>
        {profit !== null && (
          <small
            style={{
              fontSize: 11.5,
              fontWeight: 600,
              fontVariantNumeric: "tabular-nums",
              color: profit >= 0 ? "var(--green)" : "var(--red)",
            }}
          >
            <CompactAmount minor={profit} currency={currency} prefix="Profit " />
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
  onOpenReceivables,
  staffMode = false,
  hasDriveSession = false,
  checklistDismissed: checklistDismissedProp,
  checklistShowWhenComplete = false,
  onDismissChecklist,
  period,
  periods,
  onChangePeriod,
}: {
  book: LedgerBook;
  summary: ReturnType<typeof computeSummary>;
  onOpenComposer: (mode: ComposerMode) => void;
  onSelectTx: (tx: Transaction) => void;
  onNavigate: (tab: "Sales" | "Stock" | "Money" | "Settings") => void;
  onOpenReceivables?: () => void;
  staffMode?: boolean;
  hasDriveSession?: boolean;
  checklistDismissed?: boolean;
  checklistShowWhenComplete?: boolean;
  onDismissChecklist?: () => void;
  period?: string;
  periods?: readonly string[];
  onChangePeriod?: (period: string) => void;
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

  const [localChecklistDismissed, setLocalChecklistDismissed] = useState(() =>
    isSetupChecklistDismissed(),
  );
  const checklistDismissed = checklistDismissedProp ?? localChecklistDismissed;
  const [reminderRow, setReminderRow] = useState<{
    customerName: string;
    phone?: string;
    dueMinor: number;
    invoiceNumbers: string[];
  } | null>(null);
  const homeReminders = useMemo(
    () => computeDueReminders(book, todayISO()),
    [book],
  );
  const tiles: { label: string; value: number; tab: "Sales" | "Stock" | "Money" }[] = [
    { label: "Receivable", value: summary.receivableMinor, tab: "Sales" },
    ...(!staffMode ? [{ label: "Gross profit", value: summary.grossProfitMinor, tab: "Sales" as const }] : []),
    ...(!staffMode ? [{ label: "Inventory", value: summary.inventoryValueMinor, tab: "Stock" as const }] : []),
    { label: "Cash & Bank", value: summary.cashTotalMinor, tab: "Money" },
  ];

  const hour = new Date().getHours();
  const greeting =
    hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const marginPct =
    summary.revenueMinor > 0
      ? Math.round((summary.grossProfitMinor / summary.revenueMinor) * 100)
      : 0;
  const channelTotalMinor = summary.channels.reduce((s, [, v]) => s + v, 0);

  return (
    <div className="stack" style={{ gap: 18 }}>
      {!checklistDismissed && (
        <SetupChecklist
          book={book}
          hasDriveSession={hasDriveSession}
          showWhenComplete={checklistShowWhenComplete}
          onAction={(act) => {
            if (act === "business" || act === "backup") onNavigate("Settings");
            else if (act === "product") onOpenComposer("Product");
            else if (act === "customer") onOpenComposer("Party");
            else if (act === "purchase") onOpenComposer("Purchase");
            else if (act === "sale") onOpenComposer("Sale");
          }}
          onDismiss={() => {
            if (onDismissChecklist) {
              onDismissChecklist();
            } else {
              setLocalChecklistDismissed(true);
              setSetupChecklistDismissed(true);
            }
          }}
        />
      )}

      {/* Leadora-style Editorial Greeting Header + Live Quick Stats */}
      <div className="leadora-hero-head">
        <div style={{ minWidth: 0 }}>
          <h2 className="leadora-greeting">
            {greeting}, {book.profile.name}
          </h2>
          <p className="leadora-subtitle">
            Here&apos;s how your business is doing right now.
          </p>
        </div>
        <div className="leadora-hero-right">
          <div className="leadora-quick-stats" aria-label="Quick metrics">
            <div className="leadora-qstat">
              <strong>{summary.periodTx.length}</strong>
              <span>entries</span>
            </div>
            {!staffMode && (
              <div className="leadora-qstat">
                <strong>{marginPct}%</strong>
                <span>margin</span>
              </div>
            )}
            <div className="leadora-qstat">
              <strong>{dueList.length}</strong>
              <span>unpaid</span>
            </div>
          </div>
          {period && periods && onChangePeriod && (
            <select
              className="leadora-period-inline"
              aria-label="Home period"
              value={period}
              onChange={(e) => onChangePeriod(e.target.value)}
            >
              {periods.map((p) => (
                <option key={p} value={p}>{p}</option>
              ))}
            </select>
          )}
        </div>
      </div>

      {/* Chart-First Main Stage: Analytics Chart (left) + Quick Actions & Summary (right) */}
      <div className="leadora-main-stage">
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

        <aside className="surface snapshot-card" aria-label="Business snapshot">
          <div className="between" style={{ gap: 8 }}>
            <h3 style={{ margin: 0, fontSize: 15.5, fontWeight: 600 }}>Quick actions &amp; summary</h3>
            <span className="badge accent" style={{ fontSize: 11 }}>Live</span>
          </div>

          <div className="strip" style={{ gap: 8, width: "100%" }}>
            <button
              type="button"
              className="btn btn-accent"
              style={{ flex: "1 1 120px" }}
              onClick={() => onOpenComposer("Sale")}
            >
              <Plus size={16} />
              New sale
            </button>
            <button
              type="button"
              className="btn"
              style={{ flex: "1 1 120px" }}
              onClick={() => onOpenComposer("Purchase")}
            >
              <Plus size={16} />
              Purchase
            </button>
          </div>

          <div className="snapshot-divider" />

          <div className="stack" style={{ gap: 10 }}>
            <div className="between" style={{ fontSize: 12.5 }}>
              <span className="muted">Net profit</span>
              <strong style={{ fontVariantNumeric: "tabular-nums" }}>
                <CompactAmount minor={summary.netProfitMinor} currency={ccy} />
              </strong>
            </div>
            <div className="between" style={{ fontSize: 12.5 }}>
              <span className="muted">Total expenses</span>
              <strong style={{ fontVariantNumeric: "tabular-nums" }}>
                <CompactAmount minor={summary.expensesMinor} currency={ccy} />
              </strong>
            </div>
            <div className="between" style={{ fontSize: 12.5 }}>
              <span className="muted">Suppliers payable</span>
              <strong style={{ fontVariantNumeric: "tabular-nums" }}>
                <CompactAmount minor={summary.payableMinor} currency={ccy} />
              </strong>
            </div>
          </div>

          {summary.channels.length > 0 && (
            <>
              <div className="snapshot-divider" />
              <div className="stack" style={{ gap: 9 }}>
                <small className="muted" style={{ fontSize: 11.5, fontWeight: 600, letterSpacing: "0.03em", textTransform: "uppercase" }}>
                  Top channels
                </small>
                {summary.channels.slice(0, 4).map(([ch, val]) => {
                  const pct = channelTotalMinor > 0 ? Math.round((val / channelTotalMinor) * 100) : 0;
                  return (
                    <div key={ch} className="stack" style={{ gap: 4 }}>
                      <div className="between" style={{ fontSize: 12.5 }}>
                        <span>{ch}</span>
                        <span className="muted" style={{ fontVariantNumeric: "tabular-nums" }}>
                          {pct}% · <CompactAmount minor={val} currency={ccy} />
                        </span>
                      </div>
                      <div className="snapshot-track">
                        <span className="snapshot-fill" style={{ width: `${Math.max(4, pct)}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </aside>
      </div>

      {/* Supporting 4-column KPI Cards — monetary value first, zero decorative noise */}
      <div className="ref-kpi-row">
        {tiles.map((t, i) => {
          const pillText =
            t.label === "Receivable"
              ? dueList.length > 0
                ? `${dueList.length} due`
                : "Settled"
              : t.label === "Gross profit"
                ? `${marginPct}% margin`
                : t.label === "Inventory"
                  ? `${book.products.filter((p) => !p.archived).length} items`
                  : "Live balance";
          const pillTone =
            t.label === "Receivable" && dueList.length > 0
              ? "warn"
              : t.value < 0
                ? "bad"
                : "good";
          return (
            <button
              key={t.label}
              type="button"
              className="ref-kpi-card"
              style={{ animationDelay: `${i * 40}ms` }}
              onClick={() =>
                t.label === "Receivable" && onOpenReceivables
                  ? onOpenReceivables()
                  : onNavigate(t.tab)
              }
            >
              <div className="between" style={{ width: "100%", alignItems: "center", gap: 8 }}>
                <span className="ref-kpi-label">{t.label}</span>
                <span className="ref-kpi-icon" aria-hidden="true">
                  {t.label === "Receivable" ? (
                    <ArrowDownLeft size={15} />
                  ) : t.label === "Gross profit" ? (
                    <Sparkles size={14} />
                  ) : t.label === "Inventory" ? (
                    <Package size={14} />
                  ) : (
                    <CreditCard size={14} />
                  )}
                </span>
              </div>
              <strong className="ref-kpi-value">
                <CompactAmount minor={t.value} currency={ccy} />
              </strong>
              <span className={`ref-kpi-pill ${pillTone}`}>{pillText}</span>
            </button>
          );
        })}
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
          {homeReminders.length ? (
            <div className="row-list">
              {dueList.slice(0, 4).map((tx) => {
                const dueAmt = Math.max(0, tx.totalMinor - tx.paidMinor);
                return (
                  <div key={tx.id} className="stack" style={{ gap: 4 }}>
                    <TxRow
                      tx={tx}
                      currency={ccy}
                      onSelect={onSelectTx}
                      staffMode={staffMode}
                    />
                    {dueAmt > 0 && (
                      <div style={{ display: "flex", justifyContent: "flex-end", paddingBottom: 4 }}>
                        <button
                          type="button"
                          className="btn btn-sm btn-ghost"
                          style={{ fontSize: 12, minHeight: 30, padding: "0 10px" }}
                          onClick={() =>
                            setReminderRow({
                              customerName: tx.partyName || "Customer",
                              phone: tx.partyPhone,
                              dueMinor: dueAmt,
                              invoiceNumbers: [tx.number],
                            })
                          }
                        >
                          <MessageCircle size={12} />
                          Send reminder
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="muted" style={{ margin: 0 }}>
              All customer invoices are settled.
            </p>
          )}
          {reminderRow && (
            <ReminderSheet
              customerName={reminderRow.customerName}
              phone={reminderRow.phone}
              dueMinor={reminderRow.dueMinor}
              invoiceNumbers={reminderRow.invoiceNumbers}
              businessName={book.profile.name}
              currency={ccy}
              profile={book.profile}
              onClose={() => setReminderRow(null)}
            />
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

      {(() => {
        const lowItems = book.products.filter(
          (p) => p.trackStock !== false && p.stock <= p.minStock,
        );
        if (!lowItems.length) return null;
        return (
          <section className="surface stack" style={{ gap: 10 }}>
            <div className="between" style={{ flexWrap: "wrap", gap: 8 }}>
              <h3 style={{ margin: 0, fontSize: 16 }}>
                Low stock · {lowItems.length}
              </h3>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                style={{ minHeight: 44 }}
                onClick={() => onOpenComposer("Purchase")}
              >
                <Plus size={14} />
                Restock
              </button>
            </div>
            <div className="row-list">
              {lowItems.slice(0, 5).map((p) => (
                <div
                  key={p.id}
                  className="between"
                  style={{
                    padding: "8px 0",
                    borderTop: "1px solid var(--line)",
                    gap: 8,
                  }}
                >
                  <div>
                    <strong style={{ fontSize: 13.5 }}>
                      {productDisplayName(p)}
                    </strong>
                    <div className="muted" style={{ fontSize: 12 }}>
                      {p.stock} left · min {p.minStock}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-sm"
                    style={{ minHeight: 44 }}
                    onClick={() => onOpenComposer("Purchase")}
                  >
                    Add purchase
                  </button>
                </div>
              ))}
            </div>
          </section>
        );
      })()}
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
  onEditParty,
  onDeleteParty,
  onSettleCustomer,
  onRefundCredit,
  onApplyCredit,
}: {
  book: LedgerBook;
  rows: Transaction[];
  trashCount: number;
  onOpenComposer: (mode: ComposerMode, defaultPartyId?: string) => void;
  onOpenTrash: () => void;
  onSelectTx: (tx: Transaction) => void;
  onDeleteTx: (txId: string) => Promise<void>;
  onEditParty?: (party: Party) => void;
  onDeleteParty?: (partyId: string) => Promise<void>;
  onSettleCustomer?: (
    customerKey: string,
    amountMinor: number,
    account: Wallet,
    note?: string,
  ) => Promise<void>;
  onRefundCredit?: (
    customerKey: string,
    amountMinor: number,
    account: Wallet,
    note?: string,
  ) => Promise<void>;
  onApplyCredit?: (
    customerKey: string,
    txId: string,
    amountMinor: number,
  ) => Promise<void>;
}) {
  const ccy = book.profile.currency;
  const [view, setView] = useState<"Sales" | "Customers">("Sales");
  const [channel, setChannel] = useState("All");
  const [statusFilter, setStatusFilter] = useState("All");
  const [salesQuery, setSalesQuery] = useState("");
  const [fromDateFilter, setFromDateFilter] = useState("");
  const [toDateFilter, setToDateFilter] = useState("");
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [custQuery, setCustQuery] = useState("");
  const deferredCustQuery = useDeferredValue(custQuery);
  const [selectedCustomerKey, setSelectedCustomerKey] = useState("");
  const [confirmDeleteCust, setConfirmDeleteCust] = useState(false);

  // Quick customer payment settlement bar state
  const [paying, setPaying] = useState(false);
  const [payAmount, setPayAmount] = useState("");
  const [payWallet, setPayWallet] = useState<Wallet>("UPI");
  const [payNote, setPayNote] = useState("");
  const [payErr, setPayErr] = useState("");
  const [payBusy, setPayBusy] = useState(false);

  // Store credit refund bar state
  const [refundingCredit, setRefundingCredit] = useState(false);
  const [refundCreditAmt, setRefundCreditAmt] = useState("");
  const [refundCreditWallet, setRefundCreditWallet] = useState<Wallet>("Cash");
  const [refundCreditErr, setRefundCreditErr] = useState("");
  const [refundCreditBusy, setRefundCreditBusy] = useState(false);
  const [custFilter, setCustFilter] = useState<CustomerFilter>("All");
  const [custSort, setCustSort] = useState<CustomerSort>(() => {
    try {
      const saved = typeof localStorage !== "undefined" ? localStorage.getItem("folio.pref.customers.sort") : null;
      if (saved === "highest_spend" || saved === "most_frequent" || saved === "highest_due" || saved === "recent" || saved === "oldest" || saved === "name_asc" || saved === "name_desc") {
        return saved;
      }
    } catch {
      // ignore storage errors
    }
    return "highest_spend";
  });
  const [salesSort, setSalesSort] = useState<SortOptionId>(() =>
    loadSortPref("sales.sort"),
  );
  const [copiedPhone, setCopiedPhone] = useState(false);

  useEffect(() => {
    setSelectedCustomerKey("");
    setPaying(false);
    setRefundingCredit(false);
    setCustQuery("");
    setConfirmDeleteCust(false);
  }, [book.id]);

  const customerLedgers = useMemo(() => computeCustomerLedgers(book), [book]);
  const crmMap = useMemo(() => {
    const today = todayISO();
    return new Map<string, CustomerCrmSummary>(
      customerLedgers.map((l) => [l.key, computeCustomerCrm(book, l, { todayIso: today })]),
    );
  }, [book, customerLedgers]);

  const totalDueMinor = useMemo(
    () => customerLedgers.reduce((s, c) => s + c.balanceDueMinor, 0),
    [customerLedgers],
  );

  const visibleCustomers = useMemo(() => {
    const q = deferredCustQuery.trim().toLowerCase();
    const qDigits = q.replace(/\D+/g, "");
    const searched = !q
      ? customerLedgers
      : customerLedgers.filter((c) => {
          if (
            `${c.name} ${c.customerCode} ${c.phone || ""}`.toLowerCase().includes(q)
          ) {
            return true;
          }
          if (qDigits.length >= 2 && c.phone) {
            return c.phone.replace(/\D+/g, "").includes(qDigits);
          }
          return false;
        });
    return sortAndFilterCustomers(searched, crmMap, custFilter, custSort);
  }, [customerLedgers, crmMap, deferredCustQuery, custFilter, custSort]);

  const activeCustomer: CustomerLedger | undefined = useMemo(
    () => customerLedgers.find((c) => c.key === selectedCustomerKey),
    [customerLedgers, selectedCustomerKey],
  );

  const activeParty = useMemo(
    () =>
      activeCustomer?.partyId
        ? book.parties.find((p) => p.id === activeCustomer.partyId)
        : undefined,
    [book.parties, activeCustomer?.partyId],
  );

  const salesRows = useMemo(() => {
    const filtered = rows.filter((t) => {
      if (t.type !== "Sale" && t.type !== "Order") return false;
      if (channel !== "All" && normalizeChannel(t.channel) !== channel) return false;
      if (statusFilter !== "All" && t.status !== statusFilter) return false;
      if (fromDateFilter && t.date < fromDateFilter) return false;
      if (toDateFilter && t.date > toDateFilter) return false;
      const q = salesQuery.trim().toLowerCase();
      if (q) {
        const itemNames = t.lines.map((l) => l.productName).join(" ");
        const hay = `${t.number} ${t.partyName || ""} ${t.partyPhone || ""} ${itemNames} ${t.orderRef || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    return stableSort(filtered, (a, b) => {
      switch (salesSort) {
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
  }, [rows, channel, statusFilter, fromDateFilter, toDateFilter, salesQuery, salesSort]);
  const visibleSales = salesRows.slice(0, limit);

  if (view === "Customers" && activeCustomer) {
    return (
      <div className="stack" style={{ gap: 16 }}>
        <div className="between" style={{ flexWrap: "wrap", gap: 10 }}>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => {
              setSelectedCustomerKey("");
              setPaying(false);
              setRefundingCredit(false);
              setConfirmDeleteCust(false);
            }}
          >
            <ArrowLeft size={14} />
            All customers
          </button>

          <div className="strip">
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={() => onOpenComposer("Sale", activeCustomer.partyId)}
            >
              <Plus size={14} />
              New sale for {activeCustomer.name}
            </button>
            {activeCustomer.balanceDueMinor > 0 && onSettleCustomer && (
              <button
                type="button"
                className="btn btn-sm btn-accent"
                onClick={() => {
                  setPayAmount((activeCustomer.balanceDueMinor / 100).toFixed(2));
                  setPayErr("");
                  setPaying((v) => !v);
                }}
              >
                <CheckCircle2 size={14} />
                Record payment
              </button>
            )}
          </div>
        </div>

        <section className="surface stack">
          <div className="between" style={{ flexWrap: "wrap", gap: 10 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <span
                className="row-icon"
                style={{ background: "var(--accent-soft)", color: "var(--accent)" }}
              >
                <Users size={18} />
              </span>
              <div>
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <h2 style={{ margin: 0, fontSize: 19 }}>{activeCustomer.name}</h2>
                  <span className="badge accent">{activeCustomer.customerCode}</span>
                </div>
                <small className="muted">
                  {[activeCustomer.phone, activeCustomer.email, activeCustomer.address]
                    .filter(Boolean)
                    .join(" · ") || "Customer account"}
                </small>
              </div>
            </div>

            <div className="strip">
              {activeCustomer.balanceDueMinor > 0 ? (
                <span className="badge warn">
                  Due {formatMoney(activeCustomer.balanceDueMinor, ccy)}
                </span>
              ) : activeCustomer.totalBilledMinor > 0 ? (
                <span className="badge good">Paid · Settled</span>
              ) : (
                <span className="badge">No sales yet</span>
              )}
              {activeParty && onEditParty && (
                <button
                  type="button"
                  className="btn btn-icon btn-ghost"
                  aria-label={`Edit ${activeParty.name}`}
                  title="Edit customer"
                  onClick={() => onEditParty(activeParty)}
                >
                  <Pencil size={15} />
                </button>
              )}
              {activeParty &&
                onDeleteParty &&
                (confirmDeleteCust ? (
                  <div className="strip">
                    <button
                      type="button"
                      className="btn btn-sm btn-danger"
                      onClick={async () => {
                        await onDeleteParty(activeParty.id);
                        setSelectedCustomerKey("");
                        setConfirmDeleteCust(false);
                      }}
                    >
                      Remove
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      onClick={() => setConfirmDeleteCust(false)}
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="btn btn-icon btn-ghost"
                    aria-label={`Delete ${activeParty.name}`}
                    title="Move to Trash"
                    onClick={() => setConfirmDeleteCust(true)}
                  >
                    <Trash2 size={15} />
                  </button>
                ))}
            </div>
          </div>

          {(() => {
            const crm = crmMap.get(activeCustomer.key);
            const callUrl = buildCustomerCallUrl(activeCustomer.phone);
            return (
              <div className="stack" style={{ gap: 10 }}>
                {activeCustomer.phone && (
                  <div className="strip" style={{ gap: 6 }}>
                    {callUrl && (
                      <a className="btn btn-sm" href={callUrl}>
                        <Phone size={13} />
                        Call
                      </a>
                    )}
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => {
                        const msg =
                          activeCustomer.balanceDueMinor > 0
                            ? `Hi ${activeCustomer.name}, gentle reminder from ${book.profile.name}: ${formatMoney(activeCustomer.balanceDueMinor, ccy)} is pending. Thank you!`
                            : `Hi ${activeCustomer.name}, thank you for shopping with ${book.profile.name}!`;
                        try {
                          const url = buildPaymentReminderUrl(activeCustomer.phone!, ccy, msg);
                          window.open(url, "_blank", "noopener,noreferrer");
                        } catch {
                          // invalid phone digits
                        }
                      }}
                    >
                      <MessageCircle size={13} />
                      WhatsApp
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      onClick={() => {
                        void navigator.clipboard?.writeText(activeCustomer.phone || "");
                        setCopiedPhone(true);
                        setTimeout(() => setCopiedPhone(false), 1800);
                      }}
                    >
                      <Copy size={13} />
                      {copiedPhone ? "Copied" : "Copy phone"}
                    </button>
                  </div>
                )}

                {crm && (
                  <>
                    <div className="strip" style={{ gap: 8, fontSize: 12 }}>
                      <span
                        className={`badge ${
                          crm.segment === "VIP"
                            ? "good"
                            : crm.segment === "Inactive"
                              ? "warn"
                              : crm.segment === "Regular"
                                ? "accent"
                                : ""
                        }`}
                      >
                        {crm.segment}
                      </span>
                      {crm.avgOrderValueMinor > 0 && (
                        <span className="muted">
                          Avg order <strong>{formatMoney(crm.avgOrderValueMinor, ccy)}</strong>
                        </span>
                      )}
                      {crm.firstSaleDate && (
                        <span className="muted">First {crm.firstSaleDate}</span>
                      )}
                      {crm.lastSaleDate && (
                        <span className="muted">Last {crm.lastSaleDate}</span>
                      )}
                      {crm.purchaseFrequencyDays && (
                        <span className="muted">Every ~{crm.purchaseFrequencyDays}d</span>
                      )}
                    </div>

                    {crm.timeline.length > 0 && (
                      <div style={{ paddingTop: 8, borderTop: "1px solid var(--line)" }}>
                        <strong style={{ fontSize: 13 }}>Activity timeline</strong>
                        <div className="row-list" style={{ marginTop: 4 }}>
                          {crm.timeline.slice(0, 8).map((ev) => (
                            <div
                              key={`${ev.kind}-${ev.id}`}
                              className="between"
                              style={{ padding: "6px 0", borderTop: "1px solid var(--line)", gap: 8 }}
                            >
                              <div style={{ minWidth: 0 }}>
                                <span style={{ fontSize: 12.5, fontWeight: 600 }}>{ev.label}</span>
                                <div className="muted" style={{ fontSize: 11.5 }}>
                                  {ev.date} · {ev.number}
                                </div>
                              </div>
                              <strong
                                style={{
                                  fontSize: 12.5,
                                  color:
                                    ev.kind === "payment"
                                      ? "var(--green)"
                                      : ev.kind === "refund" || ev.kind === "return"
                                        ? "var(--amber)"
                                        : "var(--ink)",
                                }}
                              >
                                {ev.kind === "payment" ? "+" : ev.kind === "refund" ? "-" : ""}
                                {formatMoney(ev.amountMinor, ccy)}
                              </strong>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>
            );
          })()}

          <div className="kpi-grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))", alignItems: "start" }}>
            <div className="kpi-tile" style={{ padding: 14 }}>
              <small className="muted">Total sales ({activeCustomer.orderCount})</small>
              <strong style={{ fontSize: 18 }}>
                {formatMoney(activeCustomer.totalBilledMinor, ccy)}
              </strong>
            </div>
            <div className="kpi-tile" style={{ padding: 14 }}>
              <small className="muted">Paid</small>
              <strong style={{ fontSize: 18, color: "var(--green)" }}>
                {formatMoney(activeCustomer.paidMinor, ccy)}
              </strong>
            </div>
            <div className="kpi-tile" style={{ padding: 14 }}>
              <small className="muted">Balance due</small>
              <strong
                style={{
                  fontSize: 18,
                  color:
                    activeCustomer.balanceDueMinor > 0
                      ? "var(--amber)"
                      : "var(--ink)",
                }}
              >
                {formatMoney(activeCustomer.balanceDueMinor, ccy)}
              </strong>
            </div>
            {activeCustomer.creditBalanceMinor > 0 && (
              <div className="kpi-tile" style={{ padding: 14 }}>
                <small className="muted">Store credit</small>
                <strong style={{ fontSize: 18, color: "var(--accent)" }}>
                  {formatMoney(activeCustomer.creditBalanceMinor, ccy)}
                </strong>
                <div className="strip" style={{ marginTop: 8 }}>
                  {onApplyCredit &&
                    (() => {
                      const oldestUnpaid = activeCustomer.orders.find(
                        (o) => o.type === "Sale" && o.status !== "Returned" && o.totalMinor > o.paidMinor,
                      );
                      if (!oldestUnpaid) return null;
                      const amt = Math.min(
                        activeCustomer.creditBalanceMinor,
                        oldestUnpaid.totalMinor - oldestUnpaid.paidMinor,
                      );
                      return (
                        <button
                          type="button"
                          className="btn btn-sm btn-accent"
                          style={{ minHeight: 44 }}
                          onClick={() =>
                            void onApplyCredit(activeCustomer.key, oldestUnpaid.id, amt)
                          }
                        >
                          Apply to {oldestUnpaid.number}
                        </button>
                      );
                    })()}
                  {onRefundCredit && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      style={{ minHeight: 44 }}
                      onClick={() => {
                        setRefundCreditAmt(
                          (activeCustomer.creditBalanceMinor / 100).toFixed(2),
                        );
                        setRefundCreditErr("");
                        setRefundingCredit((v) => !v);
                      }}
                    >
                      Refund credit
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {refundingCredit && onRefundCredit && activeCustomer.creditBalanceMinor > 0 && (
            <form
              className="surface stack"
              style={{ padding: 14, borderRadius: 16, background: "var(--subtle)" }}
              onSubmit={async (e) => {
                e.preventDefault();
                setRefundCreditBusy(true);
                setRefundCreditErr("");
                try {
                  const minor = toMinor(refundCreditAmt);
                  if (minor <= 0 || minor > activeCustomer.creditBalanceMinor) {
                    throw Error(
                      `Enter an amount up to ${formatMoney(activeCustomer.creditBalanceMinor, ccy)}`,
                    );
                  }
                  await onRefundCredit(
                    activeCustomer.key,
                    minor,
                    refundCreditWallet,
                    "Refunded store credit",
                  );
                  setRefundingCredit(false);
                } catch (err) {
                  setRefundCreditErr((err as Error).message);
                } finally {
                  setRefundCreditBusy(false);
                }
              }}
            >
              <strong style={{ fontSize: 13.5 }}>Refund store credit</strong>
              <div className="form-grid">
                <label className="field">
                  Amount
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    max={(activeCustomer.creditBalanceMinor / 100).toFixed(2)}
                    value={refundCreditAmt}
                    onChange={(e) => setRefundCreditAmt(e.target.value)}
                    required
                  />
                </label>
                <label className="field">
                  Refund from
                  <select
                    value={refundCreditWallet}
                    onChange={(e) => setRefundCreditWallet(e.target.value as Wallet)}
                  >
                    {WALLETS.map((w) => (
                      <option key={w} value={w}>
                        {w}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {refundCreditErr && (
                <p className="alert-banner" role="alert" style={{ margin: 0 }}>
                  {refundCreditErr}
                </p>
              )}
              <div className="strip">
                <button
                  type="submit"
                  className="btn btn-sm btn-primary"
                  style={{ minHeight: 44 }}
                  disabled={refundCreditBusy}
                >
                  Confirm refund
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  style={{ minHeight: 44 }}
                  disabled={refundCreditBusy}
                  onClick={() => setRefundingCredit(false)}
                >
                  Cancel
                </button>
              </div>
            </form>
          )}

          {paying && onSettleCustomer && (
            <form
              className="surface stack"
              style={{ padding: 14, borderRadius: 16, background: "var(--subtle)" }}
              onSubmit={async (e) => {
                e.preventDefault();
                setPayBusy(true);
                setPayErr("");
                try {
                  await onSettleCustomer(
                    activeCustomer.key,
                    toMinor(payAmount),
                    payWallet,
                    payNote,
                  );
                  setPaying(false);
                  setPayNote("");
                } catch (err) {
                  setPayErr((err as Error).message);
                } finally {
                  setPayBusy(false);
                }
              }}
            >
              <strong style={{ fontSize: 13 }}>
                Record payment from {activeCustomer.name}
              </strong>
              <div className="form-grid">
                <label className="field">
                  Amount ({ccy})
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    max={(activeCustomer.balanceDueMinor / 100).toFixed(2)}
                    required
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                  />
                </label>
                <label className="field">
                  Received into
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
                    placeholder="UPI ref, cash receipt..."
                  />
                </label>
              </div>
              {payErr && (
                <p className="alert-banner" style={{ margin: 0 }}>
                  {payErr}
                </p>
              )}
              <div className="strip">
                <button type="submit" className="btn btn-sm btn-primary" disabled={payBusy}>
                  Save payment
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

        <section className="surface stack">
          <div className="between">
            <h3 style={{ margin: 0, fontSize: 16 }}>
              Sales &amp; Orders · {activeCustomer.orders.length}
            </h3>
          </div>
          {activeCustomer.orders.length ? (
            <div className="row-list">
              {activeCustomer.orders.map((tx) => (
                <SwipeToDelete
                  key={tx.id}
                  label={tx.number}
                  onDelete={() => onDeleteTx(tx.id)}
                >
                  <TxRow tx={tx} currency={ccy} onSelect={onSelectTx} />
                </SwipeToDelete>
              ))}
            </div>
          ) : (
            <p className="muted" style={{ margin: 0 }}>
              No sales recorded yet for {activeCustomer.name}. Tap "+ New sale" above to add one.
            </p>
          )}
        </section>

        {activeCustomer.payments.length > 0 && (
          <section className="surface stack">
            <h3 style={{ margin: 0, fontSize: 16 }}>
              Payments Received · {activeCustomer.payments.length}
            </h3>
            <div className="row-list">
              {activeCustomer.payments.map((tx) => (
                <TxRow key={tx.id} tx={tx} currency={ccy} onSelect={onSelectTx} />
              ))}
            </div>
          </section>
        )}
      </div>
    );
  }

  const salesTotals = useMemo(
    () =>
      salesRows.reduce(
        (acc, t) => {
          if (t.status === "Returned") return acc;
          acc.total += t.totalMinor;
          acc.paid += t.paidMinor;
          acc.due += Math.max(0, t.totalMinor - t.paidMinor);
          return acc;
        },
        { total: 0, paid: 0, due: 0 },
      ),
    [salesRows],
  );

  return (
    <div className="stack" style={{ gap: 14 }}>
      <div className="ref-kpi-row">
        <div className="ref-kpi-card" style={{ cursor: "default" }}>
          <div className="between" style={{ width: "100%", alignItems: "center" }}>
            <span className="ref-kpi-label">Total sales</span>
            <span className="ref-kpi-icon" aria-hidden="true"><ShoppingBag size={14} /></span>
          </div>
          <strong className="ref-kpi-value"><CompactAmount minor={salesTotals.total} currency={ccy} /></strong>
          <span className="ref-kpi-pill good">{salesRows.length} records</span>
        </div>
        <div className="ref-kpi-card" style={{ cursor: "default" }}>
          <div className="between" style={{ width: "100%", alignItems: "center" }}>
            <span className="ref-kpi-label">Collected</span>
            <span className="ref-kpi-icon" aria-hidden="true"><CheckCircle2 size={14} /></span>
          </div>
          <strong className="ref-kpi-value"><CompactAmount minor={salesTotals.paid} currency={ccy} /></strong>
          <span className="ref-kpi-pill good">
            {salesTotals.total > 0 ? `${Math.round((salesTotals.paid / salesTotals.total) * 100)}% paid` : "Settled"}
          </span>
        </div>
        <div className="ref-kpi-card" style={{ cursor: "default" }}>
          <div className="between" style={{ width: "100%", alignItems: "center" }}>
            <span className="ref-kpi-label">Due balance</span>
            <span className="ref-kpi-icon" aria-hidden="true"><ArrowDownLeft size={14} /></span>
          </div>
          <strong className="ref-kpi-value"><CompactAmount minor={salesTotals.due} currency={ccy} /></strong>
          <span className={`ref-kpi-pill ${salesTotals.due > 0 ? "warn" : "good"}`}>
            {salesTotals.due > 0 ? "Outstanding" : "All settled"}
          </span>
        </div>
        <div className="ref-kpi-card" style={{ cursor: "default" }}>
          <div className="between" style={{ width: "100%", alignItems: "center" }}>
            <span className="ref-kpi-label">Customers</span>
            <span className="ref-kpi-icon" aria-hidden="true"><Users size={14} /></span>
          </div>
          <strong className="ref-kpi-value">{customerLedgers.length}</strong>
          <span className="ref-kpi-pill good">Active accounts</span>
        </div>
      </div>

      <div className="between" style={{ flexWrap: "wrap", gap: 10 }}>
        <div className="strip">
          {view === "Sales" ? (
            <>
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
            </>
          ) : (
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={() => onOpenComposer("Party")}
            >
              <Plus size={14} />
              New customer
            </button>
          )}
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
          label="Sales view"
          options={["Sales", "Customers"]}
          value={view}
          onChange={(next) => setView(next as "Sales" | "Customers")}
        />
      </div>

      {view === "Customers" ? (
        <>
          <div className="kpi-grid">
            <div className="kpi-tile" style={{ padding: 15 }}>
              <small className="muted">Customer accounts</small>
              <strong style={{ fontSize: 19 }}>{customerLedgers.length}</strong>
            </div>
            <div className="kpi-tile" style={{ padding: 15 }}>
              <small className="muted">Pending receivable</small>
              <strong
                style={{
                  fontSize: 19,
                  color: totalDueMinor > 0 ? "var(--amber)" : "var(--green)",
                }}
              >
                {totalDueMinor > 0 ? formatMoney(totalDueMinor, ccy) : "All paid"}
              </strong>
            </div>
          </div>

          <section className="surface stack">
            <div className="between" style={{ flexWrap: "wrap", gap: 10 }}>
              <div className="strip">
                <h3 style={{ margin: 0, fontSize: 16 }}>Customer Accounts</h3>
                <span className="badge">{visibleCustomers.length}</span>
              </div>
              <label
                className="search-pill"
                style={{ width: "100%", maxWidth: 280, flex: "1 1 200px" }}
              >
                <Search size={14} style={{ color: "var(--ink-3)" }} />
                <input
                  type="search"
                  aria-label="Search customers"
                  placeholder="Search name, phone, or ID…"
                  value={custQuery}
                  onChange={(e) => setCustQuery(e.target.value)}
                />
              </label>
            </div>

            <div className="between" style={{ flexWrap: "wrap", gap: 8 }}>
              <div className="strip" style={{ gap: 4 }}>
                {(["All", "VIP", "Regular", "New", "Inactive", "Due"] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    className={`btn btn-sm ${custFilter === f ? "btn-primary" : ""}`}
                    style={{ minHeight: 34, padding: "0 10px", fontSize: 12 }}
                    onClick={() => setCustFilter(f)}
                  >
                    {f}
                  </button>
                ))}
              </div>
              <select
                aria-label="Sort customers"
                value={custSort}
                onChange={(e) => {
                  const next = e.target.value as CustomerSort;
                  setCustSort(next);
                  try {
                    localStorage.setItem("folio.pref.customers.sort", next);
                  } catch {
                    // ignore storage errors
                  }
                }}
                style={{ width: "auto", minWidth: 140, minHeight: 34, fontSize: 12.5 }}
              >
                <option value="name_asc">Name A–Z</option>
                <option value="name_desc">Name Z–A</option>
                <option value="highest_spend">Highest spend</option>
                <option value="most_frequent">Most frequent</option>
                <option value="highest_due">Highest due</option>
                <option value="recent">Most recent</option>
                <option value="oldest">Oldest first</option>
              </select>
            </div>

            {visibleCustomers.length ? (
              <div className="row-list">
                {visibleCustomers.map((c) => {
                  const openOrders = c.orders.filter(
                    (o) =>
                      (o.type === "Sale" || o.type === "Order") &&
                      o.status !== "Returned" &&
                      Math.max(0, o.totalMinor - o.paidMinor) > 0,
                  );
                  const partialCount = openOrders.filter((o) => o.paidMinor > 0).length;
                  const creditCount = openOrders.filter((o) => o.paidMinor <= 0).length;
                  const hasDue = c.balanceDueMinor > 0;
                  const isPartialCust = hasDue && partialCount > 0;
                  const isCreditCust = hasDue && partialCount === 0;
                  const payClass = isPartialCust
                    ? " pay-partial"
                    : isCreditCust
                      ? " pay-credit"
                      : "";
                  const breakdown =
                    partialCount > 0 && creditCount > 0
                      ? `${partialCount} partial · ${creditCount} credit`
                      : undefined;

                  return (
                    <div
                      key={c.key}
                      className={`row-item${payClass}`}
                      style={{ cursor: "default", flexWrap: "wrap", gap: 10 }}
                    >
                      <button
                        type="button"
                        style={{
                          flex: "1 1 190px",
                          minWidth: 0,
                          border: 0,
                          background: "transparent",
                          padding: 0,
                          textAlign: "left",
                          color: "inherit",
                          cursor: "pointer",
                          display: "flex",
                          alignItems: "center",
                          gap: 12,
                        }}
                        onClick={() => setSelectedCustomerKey(c.key)}
                      >
                        <span className="row-icon">
                          <Users size={16} />
                        </span>
                        <span style={{ minWidth: 0 }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                            <strong style={{ fontSize: 14 }}>{c.name}</strong>
                            <span className="badge" style={{ fontSize: 11 }}>
                              {c.customerCode}
                            </span>
                            {(() => {
                              const seg = crmMap.get(c.key)?.segment;
                              if (!seg) return null;
                              return (
                                <span
                                  className={`badge ${
                                    seg === "VIP"
                                      ? "good"
                                      : seg === "Inactive"
                                        ? "warn"
                                        : seg === "Regular"
                                          ? "accent"
                                          : ""
                                  }`}
                                  style={{ fontSize: 10.5 }}
                                >
                                  {seg}
                                </span>
                              );
                            })()}
                          </div>
                          <small className="muted" style={{ fontSize: 12 }}>
                            {c.phone ? `${c.phone} · ` : ""}
                            {c.orderCount} {c.orderCount === 1 ? "order" : "orders"}
                            {c.totalBilledMinor > 0
                              ? ` · ${formatMoney(c.totalBilledMinor, ccy)}`
                              : ""}
                            {breakdown ? ` · ${breakdown}` : ""}
                          </small>
                        </span>
                      </button>

                      <div className="strip" style={{ flexWrap: "nowrap", alignItems: "center", gap: 8 }}>
                        {isPartialCust ? (
                          <span
                            className="strip"
                            style={{ gap: 6, flexWrap: "nowrap", alignItems: "center" }}
                            title={breakdown}
                          >
                            <span className="pay-pill partial">Partial</span>
                            <span className="due-text partial">
                              <CompactAmount minor={c.balanceDueMinor} currency={ccy} /> due
                            </span>
                          </span>
                        ) : isCreditCust ? (
                          <span
                            className="strip"
                            style={{ gap: 6, flexWrap: "nowrap", alignItems: "center" }}
                          >
                            <span className="pay-pill credit">Credit</span>
                            <span className="due-text credit">
                              <CompactAmount minor={c.balanceDueMinor} currency={ccy} /> due
                            </span>
                          </span>
                        ) : c.totalBilledMinor > 0 ? (
                          <span className="pay-pill paid">Paid</span>
                        ) : (
                          <span className="badge">No sales</span>
                        )}
                        {c.partyId && (
                          <button
                            type="button"
                            className="btn btn-sm btn-primary"
                            style={{ flexShrink: 0 }}
                            onClick={() => onOpenComposer("Sale", c.partyId)}
                          >
                            <Plus size={13} />
                            Sale
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="muted" style={{ margin: 0 }}>
                {customerLedgers.length
                  ? "No customer matched that name, phone number, or ID."
                  : "No customer accounts yet. Add a customer or save a sale with a customer name."}
              </p>
            )}
          </section>
        </>
      ) : (
        <>
          <div className="channel-scroll">
            <SegmentedControl
              label="Filter channel"
              options={[
                "All",
                "In store",
                "Instagram",
                "WhatsApp",
                "Ecommerce",
              ]}
              value={channel}
              onChange={(next) => {
                setChannel(next);
                setLimit(PAGE_SIZE);
              }}
            />
          </div>

          <details
            className="surface"
            style={{ padding: "10px 14px", borderRadius: 16 }}
          >
            <summary style={{ fontSize: 13.5, fontWeight: 600, cursor: "pointer" }}>
              More filters
            </summary>
            <div className="form-grid" style={{ marginTop: 12 }}>
              <label className="field">
                Search customer or item
                <input
                  type="search"
                  placeholder="Name, phone, or item"
                  value={salesQuery}
                  onChange={(e) => {
                    setSalesQuery(e.target.value);
                    setLimit(PAGE_SIZE);
                  }}
                />
              </label>
              <label className="field">
                Payment status
                <select
                  value={statusFilter}
                  onChange={(e) => {
                    setStatusFilter(e.target.value);
                    setLimit(PAGE_SIZE);
                  }}
                >
                  <option value="All">All statuses</option>
                  <option value="Paid">Paid</option>
                  <option value="Partial">Partial</option>
                  <option value="Credit">Credit</option>
                  <option value="Returned">Returned</option>
                </select>
                <SortSelect
                  sortKey="sales.sort"
                  value={salesSort}
                  onChange={(next) => {
                    setSalesSort(next);
                    saveSortPref("sales.sort", next);
                  }}
                />
              </label>
              <label className="field">
                From date
                <input
                  type="date"
                  value={fromDateFilter}
                  onChange={(e) => setFromDateFilter(e.target.value)}
                />
              </label>
              <label className="field">
                To date
                <input
                  type="date"
                  value={toDateFilter}
                  onChange={(e) => setToDateFilter(e.target.value)}
                />
              </label>
            </div>
            {(salesQuery || statusFilter !== "All" || fromDateFilter || toDateFilter) && (
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                style={{ minHeight: 44, marginTop: 8 }}
                onClick={() => {
                  setSalesQuery("");
                  setStatusFilter("All");
                  setFromDateFilter("");
                  setToDateFilter("");
                }}
              >
                Clear filters
              </button>
            )}
          </details>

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
                        isDuplicateNumber={Boolean(
                          tx.number &&
                            findDuplicateInvoiceNumbers(book.transactions).has(
                              tx.number.trim().toUpperCase(),
                            ),
                        )}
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
        </>
      )}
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
  onSaveBook,
  staffMode = false,
}: {
  book: LedgerBook;
  trashCount: number;
  onOpenComposer: (mode: ComposerMode) => void;
  onOpenTrash: () => void;
  onEditProduct: (p: Product) => void;
  onAddVariant?: (p: Product) => void;
  onDeleteProduct: (productId: string) => Promise<void>;
  onSaveBook?: (next: LedgerBook) => Promise<void>;
  staffMode?: boolean;
}) {
  const ccy = book.profile.currency;
  const [stockTab, setStockTab] = useState<"Catalog" | "Movements" | "CSV Import">("Catalog");
  const [productSort, setProductSort] = useState<SortOptionId>(() =>
    loadSortPref("products.sort"),
  );
  const [productView, setProductView] = useState<ViewMode>(() =>
    loadViewPref("products.view", "list", ["list", "grid", "table"]),
  );
  const [filter, setFilter] = useState("");
  const [stockFilter, setStockFilter] = useState<StockFilter>("all");
  const deferredFilter = useDeferredValue(filter);
  const [confirmId, setConfirmId] = useState("");
  const [actionTarget, setActionTarget] = useState<{
    product: Product;
    isChild: boolean;
  } | null>(null);
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});

  const lowCount = useMemo(
    () =>
      book.products.filter(
        (p) => p.trackStock !== false && p.stock <= p.minStock,
      ).length,
    [book.products],
  );

  const visibleProducts = useMemo(() => {
    const base = filterProductsByStockAndQuery(book.products, deferredFilter, stockFilter);
    return stableSort(base, (a, b) => {
      switch (productSort) {
        case "oldest":
          return compareDate(a.updatedAt, b.updatedAt, false);
        case "name_asc":
          return compareText(a.name, b.name) || compareText(a.variant, b.variant);
        case "name_desc":
          return compareText(b.name, a.name) || compareText(b.variant, a.variant);
        case "stock_desc":
          return compareNumber(a.stock, b.stock, true);
        case "stock_asc":
          return compareNumber(a.stock, b.stock, false);
        case "value_desc":
          return compareNumber(a.stock * a.priceMinor, b.stock * b.priceMinor, true);
        case "value_asc":
          return compareNumber(a.stock * a.priceMinor, b.stock * b.priceMinor, false);
        case "updated":
        case "newest":
        default:
          return compareDate(a.updatedAt, b.updatedAt, true);
      }
    });
  }, [book.products, deferredFilter, stockFilter, productSort]);
  const groupedProducts = useMemo(
    () => groupProductsByParent(book.products, visibleProducts),
    [book.products, visibleProducts],
  );
  const pagedGroups = groupedProducts.slice(0, limit);
  const pagedProducts = visibleProducts.slice(0, limit);

  const totalUnits = useMemo(
    () => book.products.filter((p) => !p.archived).reduce((s, p) => s + (p.trackStock ? p.stock : 0), 0),
    [book.products],
  );
  const stockValueMinor = useMemo(
    () => book.products.filter((p) => !p.archived).reduce((s, p) => s + (p.trackStock ? Math.max(0, p.stock) * p.costMinor : 0), 0),
    [book.products],
  );

  return (
    <div className="stack" style={{ gap: 14 }}>
      <div className="ref-kpi-row">
        <div className="ref-kpi-card" style={{ cursor: "default" }}>
          <div className="between" style={{ width: "100%", alignItems: "center" }}>
            <span className="ref-kpi-label">Active products</span>
            <span className="ref-kpi-icon" aria-hidden="true"><Package size={14} /></span>
          </div>
          <strong className="ref-kpi-value">{book.products.filter((p) => !p.archived).length}</strong>
          <span className="ref-kpi-pill good">Catalog items</span>
        </div>
        <div className="ref-kpi-card" style={{ cursor: "default" }}>
          <div className="between" style={{ width: "100%", alignItems: "center" }}>
            <span className="ref-kpi-label">Low stock</span>
            <span className="ref-kpi-icon" aria-hidden="true"><AlertTriangle size={14} /></span>
          </div>
          <strong className="ref-kpi-value">{lowCount}</strong>
          <span className={`ref-kpi-pill ${lowCount > 0 ? "warn" : "good"}`}>
            {lowCount > 0 ? "Needs restock" : "Healthy"}
          </span>
        </div>
        <div className="ref-kpi-card" style={{ cursor: "default" }}>
          <div className="between" style={{ width: "100%", alignItems: "center" }}>
            <span className="ref-kpi-label">Units in stock</span>
            <span className="ref-kpi-icon" aria-hidden="true"><Layers size={14} /></span>
          </div>
          <strong className="ref-kpi-value">{totalUnits}</strong>
          <span className="ref-kpi-pill good">Tracked units</span>
        </div>
        {!staffMode && (
          <div className="ref-kpi-card" style={{ cursor: "default" }}>
            <div className="between" style={{ width: "100%", alignItems: "center" }}>
              <span className="ref-kpi-label">Stock value</span>
              <span className="ref-kpi-icon" aria-hidden="true"><Sparkles size={14} /></span>
            </div>
            <strong className="ref-kpi-value"><CompactAmount minor={stockValueMinor} currency={ccy} /></strong>
            <span className="ref-kpi-pill good">At cost</span>
          </div>
        )}
      </div>

      <div className="between" style={{ flexWrap: "wrap", gap: 10 }}>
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
        <SegmentedControl
          label="Stock view"
          options={onSaveBook && !staffMode ? ["Catalog", "Movements", "CSV Import"] : ["Catalog", "Movements"]}
          value={stockTab}
          onChange={(v) => setStockTab(v as "Catalog" | "Movements" | "CSV Import")}
        />
      </div>

      {stockTab === "Movements" ? (
        <StockLedgerView book={book} />
      ) : stockTab === "CSV Import" && onSaveBook && !staffMode ? (
        <CsvImportWizard
          book={book}
          onSaveBook={onSaveBook}
          onClose={() => setStockTab("Catalog")}
        />
      ) : (
      <section className="surface stack">
        <div className="between" style={{ flexWrap: "wrap" }}>
          <div className="strip">
            <h3 style={{ margin: 0, fontSize: 16 }}>Catalog</h3>
            <span className="badge">{book.products.length}</span>
          </div>
          {book.products.length > 0 && (
            <div className="strip" style={{ gap: 8, flexWrap: "wrap", minWidth: 0, maxWidth: "100%" }}>
              <SortSelect
                sortKey="products.sort"
                value={productSort}
                onChange={(next) => {
                  setProductSort(next);
                  saveSortPref("products.sort", next);
                }}
              />
              <ViewToggle
                modes={["list", "grid", "table"]}
                value={productView}
                onChange={(next) => {
                  setProductView(next);
                  saveViewPref("products.view", next);
                }}
              />
              <label className="search-pill" style={{ width: "100%", maxWidth: 260, flex: "1 1 180px", minWidth: 0 }}>
                <Search size={14} style={{ color: "var(--ink-3)" }} />
                <input
                  type="search"
                  placeholder="Filter products, SKU…"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                />
              </label>
            </div>
          )}
        </div>
        {book.products.length > 0 && (
          <div className="strip" style={{ gap: 4 }}>
            {(
              [
                ["all", "All"],
                ["in_stock", "In stock"],
                ["low_stock", "Low stock"],
                ["out_of_stock", "Out of stock"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                className={`btn btn-sm ${stockFilter === id ? "btn-primary" : ""}`}
                style={{ minHeight: 34, padding: "0 10px", fontSize: 12 }}
                onClick={() => setStockFilter(id)}
              >
                {label}
              </button>
            ))}
          </div>
        )}
        {pagedProducts.length ? (
          productView === "grid" ? (
            <div className="products-grid">
              {pagedProducts.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className="surface stack"
                  style={{
                    textAlign: "left",
                    padding: 12,
                    borderRadius: 12,
                    gap: 4,
                    cursor: "pointer",
                  }}
                  onClick={() => onEditProduct(p)}
                >
                  <strong style={{ fontSize: 13.5, lineHeight: 1.3 }}>
                    {productDisplayName(p)}
                  </strong>
                  <small className="muted" style={{ fontSize: 11.5 }}>{p.sku}</small>
                  <div className="between" style={{ marginTop: 4, gap: 6 }}>
                    <strong style={{ fontSize: 13 }}>{formatMoney(p.priceMinor, ccy)}</strong>
                    <span
                      className={`badge ${p.trackStock === false ? "" : p.stock <= 0 ? "bad" : p.stock <= p.minStock ? "warn" : "good"}`}
                      style={{ fontSize: 10.5 }}
                    >
                      {p.trackStock === false ? "Untracked" : `Qty ${p.stock}`}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          ) : productView === "table" ? (
            <div className="responsive-table-wrap">
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                <thead>
                  <tr style={{ textAlign: "left", borderBottom: "1px solid var(--border, var(--line))", color: "var(--muted)" }}>
                    <th style={{ padding: "8px 10px" }}>Item</th>
                    <th style={{ padding: "8px 10px" }}>SKU</th>
                    <th style={{ padding: "8px 10px", textAlign: "right" }}>Price</th>
                    {!staffMode && <th style={{ padding: "8px 10px", textAlign: "right" }}>Cost</th>}
                    <th style={{ padding: "8px 10px", textAlign: "right" }}>Stock</th>
                  </tr>
                </thead>
                <tbody>
                  {pagedProducts.map((p) => (
                    <tr
                      key={p.id}
                      style={{ borderBottom: "1px solid var(--border, var(--line))", cursor: "pointer" }}
                      onClick={() => onEditProduct(p)}
                    >
                      <td style={{ padding: "9px 10px", fontWeight: 600 }}>{productDisplayName(p)}</td>
                      <td style={{ padding: "9px 10px", color: "var(--muted)" }}>{p.sku}</td>
                      <td style={{ padding: "9px 10px", textAlign: "right" }}>{formatMoney(p.priceMinor, ccy)}</td>
                      {!staffMode && (
                        <td style={{ padding: "9px 10px", textAlign: "right", color: "var(--muted)" }}>
                          {formatMoney(p.costMinor, ccy)}
                        </td>
                      )}
                      <td style={{ padding: "9px 10px", textAlign: "right" }}>
                        {p.trackStock === false ? "—" : p.stock}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
          <>
            <div className="row-list">
              {pagedGroups.map((group) => {
                const renderProductRow = (p: Product, isChild = false) => (
                  <SwipeToDelete
                    key={p.id}
                    label={productDisplayName(p)}
                    onDelete={() => onDeleteProduct(p.id)}
                  >
                    <div
                      className="row-item"
                      style={{
                        cursor: "default",
                        flexWrap: "nowrap",
                        alignItems: "center",
                        paddingLeft: isChild ? 28 : undefined,
                        background: isChild ? "var(--bg)" : undefined,
                        borderRadius: isChild ? 10 : undefined,
                        gap: 8,
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => onEditProduct(p)}
                        style={{
                          flex: 1,
                          minWidth: 0,
                          display: "flex",
                          flexDirection: "column",
                          gap: 4,
                          border: 0,
                          background: "transparent",
                          padding: 0,
                          textAlign: "left",
                          cursor: "pointer",
                        }}
                      >
                        <div className="between" style={{ gap: 8, width: "100%" }}>
                          <strong
                            style={{
                              fontSize: isChild ? 14 : 15,
                              whiteSpace: "nowrap",
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                            }}
                          >
                            {isChild ? p.variant || productDisplayName(p) : productDisplayName(p)}
                          </strong>
                          <strong style={{ fontSize: 13.5, flexShrink: 0, fontVariantNumeric: "tabular-nums" }}>
                            {formatMoney(p.priceMinor, ccy)}
                          </strong>
                        </div>
                        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                          {p.trackStock === false ? (
                            <span className="badge" style={{ fontSize: 11 }}>Untracked</span>
                          ) : (
                            <span
                              className={`badge ${p.stock <= 0 ? "bad" : p.stock <= p.minStock ? "warn" : "good"}`}
                              style={{ fontSize: 11 }}
                            >
                              {p.stock <= 0 ? "Out" : `${p.stock} ${p.unit}`}
                            </span>
                          )}
                          {p.sku && (
                            <small className="muted" style={{ fontSize: 12 }}>
                              {p.sku}
                            </small>
                          )}
                        </div>
                      </button>
                      <button
                        type="button"
                        className="btn btn-icon btn-ghost hit-44"
                        aria-label={`Actions for ${productDisplayName(p)}`}
                        title="More actions"
                        style={{ flexShrink: 0 }}
                        onClick={(e) => {
                          e.stopPropagation();
                          setConfirmId("");
                          setActionTarget({ product: p, isChild });
                        }}
                      >
                        <MoreHorizontal size={17} aria-hidden="true" />
                      </button>
                    </div>
                  </SwipeToDelete>
                );

                if (!group.hasMultipleVariants) {
                  return renderProductRow(group.variants[0], false);
                }

                const isExpanded = Boolean(expandedGroups[group.key] || deferredFilter.trim());
                const priceLabel =
                  group.minPriceMinor === group.maxPriceMinor
                    ? formatMoney(group.minPriceMinor, ccy)
                    : `${formatMoney(group.minPriceMinor, ccy)} – ${formatMoney(group.maxPriceMinor, ccy)}`;

                return (
                  <div key={group.key} className="stack" style={{ gap: 6 }}>
                    <div
                      className="row-item"
                      style={{
                        flexWrap: "nowrap",
                        alignItems: "center",
                        gap: 8,
                      }}
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedGroups((prev) => ({
                            ...prev,
                            [group.key]: !prev[group.key],
                          }))
                        }
                        style={{
                          flex: "1 1 0",
                          minWidth: 0,
                          border: 0,
                          background: "transparent",
                          padding: 0,
                          textAlign: "left",
                          color: "inherit",
                          cursor: "pointer",
                          display: "flex",
                          alignItems: "center",
                          gap: 8,
                        }}
                        aria-expanded={isExpanded}
                      >
                        <span className="row-icon">
                          {isExpanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                        </span>
                        <span style={{ minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
                          <strong style={{ fontSize: 15 }}>{group.parentName}</strong>
                          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                            <span className="badge accent" style={{ fontSize: 11 }}>
                              {group.isFiltered
                                ? `${group.variants.length} of ${group.totalVariantCount} variants`
                                : `${group.totalVariantCount} variants`}
                            </span>
                            <small className="muted" style={{ fontSize: 12.5 }}>
                              {group.category}
                              {group.lowStockCount > 0 ? ` · ${group.lowStockCount} low` : ""}
                              {group.outOfStockCount > 0 ? ` · ${group.outOfStockCount} out` : ""}
                            </small>
                          </div>
                        </span>
                      </button>
                      <span
                        style={{
                          display: "flex",
                          flexDirection: "column",
                          alignItems: "flex-end",
                          gap: 3,
                          flexShrink: 0,
                        }}
                      >
                        <strong style={{ fontSize: 13.5, fontVariantNumeric: "tabular-nums" }}>{priceLabel}</strong>
                        <span
                          className={`badge ${
                            group.outOfStockCount === group.variants.length
                              ? "bad"
                              : group.lowStockCount > 0 || group.outOfStockCount > 0
                                ? "warn"
                                : "good"
                          }`}
                        >
                          Total {group.totalStock} {group.variants[0].unit}
                        </span>
                      </span>
                      <button
                        type="button"
                        className="btn btn-icon btn-ghost hit-44"
                        aria-label={`Actions for ${group.parentName}`}
                        title="More actions"
                        style={{ flexShrink: 0 }}
                        onClick={(e) => {
                          e.stopPropagation();
                          setConfirmId("");
                          setActionTarget({ product: group.variants[0], isChild: false });
                        }}
                      >
                        <MoreHorizontal size={17} aria-hidden="true" />
                      </button>
                    </div>
                    {isExpanded && group.variants.map((v) => renderProductRow(v, true))}
                  </div>
                );
              })}
            </div>
            {groupedProducts.length > limit && (
              <div style={{ marginTop: 12, textAlign: "center" }}>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setLimit((n) => n + PAGE_SIZE)}
                >
                  Show more ({groupedProducts.length - limit} remaining)
                </button>
              </div>
            )}
          </>
          )
        ) : (
          <p className="muted" style={{ margin: 0 }}>
            {book.products.length
              ? "No products match your filter."
              : "Add your first product to track prices, SKUs, and optional inventory."}
          </p>
        )}
      </section>
      )}

      {actionTarget && (
        <Sheet
          title={
            actionTarget.isChild
              ? actionTarget.product.variant || productDisplayName(actionTarget.product)
              : actionTarget.product.name
          }
          onClose={() => {
            setConfirmId("");
            setActionTarget(null);
          }}
        >
          <div className="stack" style={{ gap: 8 }}>
            <button
              type="button"
              className="btn"
              style={{ justifyContent: "flex-start", minHeight: 44 }}
              onClick={() => {
                const target = actionTarget.product;
                setActionTarget(null);
                onEditProduct(target);
              }}
            >
              <Pencil size={16} aria-hidden="true" />
              {actionTarget.isChild ? "Edit Variant" : "Edit Product"}
            </button>
            {onAddVariant && (
              <button
                type="button"
                className="btn"
                style={{ justifyContent: "flex-start", minHeight: 44 }}
                onClick={() => {
                  const target = actionTarget.product;
                  setActionTarget(null);
                  onAddVariant(target);
                }}
              >
                <Plus size={16} aria-hidden="true" />
                Add New Variant
              </button>
            )}
            <button
              type="button"
              className="btn"
              style={{ justifyContent: "flex-start", minHeight: 44 }}
              onClick={() => {
                setActionTarget(null);
                onOpenComposer("Purchase");
              }}
            >
              <Package size={16} aria-hidden="true" />
              Add Purchase
            </button>
            {!staffMode &&
              (confirmId === actionTarget.product.id ? (
                <div className="strip" style={{ gap: 8, paddingTop: 6 }}>
                  <button
                    type="button"
                    className="btn btn-danger"
                    style={{ flex: 1, minHeight: 44 }}
                    onClick={async () => {
                      const id = actionTarget.product.id;
                      setActionTarget(null);
                      setConfirmId("");
                      await onDeleteProduct(id);
                    }}
                  >
                    <Trash2 size={15} aria-hidden="true" />
                    Confirm Delete
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    style={{ minHeight: 44 }}
                    onClick={() => setConfirmId("")}
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  className="btn btn-ghost"
                  style={{ justifyContent: "flex-start", minHeight: 44, color: "var(--red)" }}
                  onClick={() => setConfirmId(actionTarget.product.id)}
                >
                  <Trash2 size={16} aria-hidden="true" />
                  {actionTarget.isChild ? "Delete Variant" : "Delete Product"}
                </button>
              ))}
          </div>
        </Sheet>
      )}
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
  onSaveClosing,
  onSaveBook,
  staffMode,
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
  onSaveClosing?: (closing: DailyClosing) => Promise<void>;
  onSaveBook?: (next: LedgerBook) => Promise<void>;
  staffMode?: boolean;
}) {
  const ccy = book.profile.currency;
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [partyLimit, setPartyLimit] = useState(20);
  const [confirmPartyId, setConfirmPartyId] = useState("");
  const [expenseSort, setExpenseSort] = useState<SortOptionId>(() =>
    loadSortPref("expenses.sort"),
  );
  const expenses = useMemo(() => {
    const raw = summary.periodTx.filter((t) => t.type === "Expense");
    return stableSort(raw, (a, b) => {
      switch (expenseSort) {
        case "oldest":
          return compareDate(a.date, b.date, false) || compareDate(a.createdAt, b.createdAt, false);
        case "amount_desc":
          return compareNumber(a.totalMinor, b.totalMinor, true);
        case "amount_asc":
          return compareNumber(a.totalMinor, b.totalMinor, false);
        case "category_asc":
          return compareText(a.category, b.category);
        case "category_desc":
          return compareText(b.category, a.category);
        case "newest":
        default:
          return compareDate(a.date, b.date, true) || compareDate(a.createdAt, b.createdAt, true);
      }
    });
  }, [summary.periodTx, expenseSort]);
  const visibleExpenses = expenses.slice(0, limit);
  const visibleParties = book.parties.slice(0, partyLimit);

  return (
    <div className="stack" style={{ gap: 14 }}>
      <div className="ref-kpi-row">
        <div className="ref-kpi-card" style={{ cursor: "default" }}>
          <div className="between" style={{ width: "100%", alignItems: "center" }}>
            <span className="ref-kpi-label">Net revenue</span>
            <span className="ref-kpi-icon" aria-hidden="true"><ArrowUpRight size={14} /></span>
          </div>
          <strong className="ref-kpi-value"><CompactAmount minor={summary.revenueMinor} currency={ccy} /></strong>
          <span className="ref-kpi-pill good">{summary.periodTx.length} entries</span>
        </div>
        <div className="ref-kpi-card" style={{ cursor: "default" }}>
          <div className="between" style={{ width: "100%", alignItems: "center" }}>
            <span className="ref-kpi-label">Expenses</span>
            <span className="ref-kpi-icon" aria-hidden="true"><ArrowDownLeft size={14} /></span>
          </div>
          <strong className="ref-kpi-value"><CompactAmount minor={summary.expensesMinor} currency={ccy} /></strong>
          <span className="ref-kpi-pill warn">{expenses.length} items</span>
        </div>
        {!staffMode && (
          <div className="ref-kpi-card" style={{ cursor: "default" }}>
            <div className="between" style={{ width: "100%", alignItems: "center" }}>
              <span className="ref-kpi-label">Net profit</span>
              <span className="ref-kpi-icon" aria-hidden="true"><Sparkles size={14} /></span>
            </div>
            <strong className="ref-kpi-value"><CompactAmount minor={summary.netProfitMinor} currency={ccy} /></strong>
            <span className={`ref-kpi-pill ${summary.netProfitMinor >= 0 ? "good" : "bad"}`}>
              {summary.revenueMinor > 0 ? `${Math.round((summary.netProfitMinor / summary.revenueMinor) * 100)}% margin` : "Period net"}
            </span>
          </div>
        )}
        <div className="ref-kpi-card" style={{ cursor: "default" }}>
          <div className="between" style={{ width: "100%", alignItems: "center" }}>
            <span className="ref-kpi-label">Cash &amp; Bank</span>
            <span className="ref-kpi-icon" aria-hidden="true"><CreditCard size={14} /></span>
          </div>
          <strong className="ref-kpi-value"><CompactAmount minor={summary.cashTotalMinor} currency={ccy} /></strong>
          <span className="ref-kpi-pill good">Live balance</span>
        </div>
      </div>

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
        {!staffMode && (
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
        )}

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
                      <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                        <strong style={{ fontSize: 13.5 }}>{p.name}</strong>
                        {isCustomerKind(p.kind) && (
                          <span className="badge" style={{ fontSize: 11 }}>
                            {getPartyCustomerCode(p)}
                          </span>
                        )}
                      </div>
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
        <div className="between" style={{ marginBottom: 10, flexWrap: "wrap", gap: 8 }}>
          <div className="strip">
            <h3 style={{ margin: 0, fontSize: 16 }}>Expenses</h3>
            <span className="badge">{expenses.length}</span>
          </div>
          <SortSelect
            sortKey="expenses.sort"
            value={expenseSort}
            onChange={(next) => {
              setExpenseSort(next);
              saveSortPref("expenses.sort", next);
            }}
          />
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

      {onSaveBook && (
        <AccountTransfersSection
          book={book}
          walletBalances={summary.walletBalances}
          onSaveBook={onSaveBook}
          staffMode={staffMode}
        />
      )}

      {onSaveClosing && (
        <ReportsPanel
          book={book}
          staffMode={staffMode}
          onSaveClosing={onSaveClosing}
        />
      )}
    </div>
  );
});

export const SettingsPage = memo(function SettingsPage({
  book,
  books,
  session,
  accountEmail,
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
  staffMode,
  onToggleStaffMode,
  onRestorePurchase,
  onCancelSubscription,
  onCheckDriveBackup,
  onSaveBackupNow,
  onDeleteAccount,
  onReopenChecklist,
  onSaveBook,
}: {
  book: LedgerBook;
  books: LedgerBook[];
  session?: DriveSession;
  accountEmail?: string;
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
  staffMode?: boolean;
  onToggleStaffMode?: (next: boolean) => void;
  onRestorePurchase?: () => Promise<{ status: "restored" | "none" | "error"; message: string }>;
  onCancelSubscription?: () => Promise<{ ok: true; record: SubscriptionRecord } | { ok: false; error: string }>;
  onCheckDriveBackup?: () => Promise<{ exists: boolean; fileCount: number; latestModifiedAt?: string }>;
  onSaveBackupNow?: () => Promise<void>;
  onDeleteAccount?: (confirmation: string) => Promise<{ ok: true; cancelledSubscription: boolean } | { ok: false; error: string }>;
  onReopenChecklist?: () => void;
  onSaveBook?: (next: LedgerBook) => Promise<void>;
}) {
  const { lang, setLang, t } = useI18n();
  const [pass, setPass] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [openSection, setOpenSection] = useState<"sync" | "payment" | "security" | null>(null);
  const syncDataOpen = openSection === "sync";
  const securityOpen = openSection === "security";
  const [savedCopies, setSavedCopies] = useState<PreMigrationBackup[]>([]);
  const [restoreState, setRestoreState] = useState<"idle" | "checking" | "restored" | "none" | "error">("idle");
  const [restoreMsg, setRestoreMsg] = useState("");
  const [showCancelPlanSheet, setShowCancelPlanSheet] = useState(false);
  const [cancelPlanBusy, setCancelPlanBusy] = useState(false);
  const [cancelPlanError, setCancelPlanError] = useState("");
  const [showDeleteSheet, setShowDeleteSheet] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState("");
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [backupCheck, setBackupCheck] = useState<
    | { state: "idle" | "checking" | "error"; message?: string }
    | { state: "done"; exists: boolean; fileCount: number; latestModifiedAt?: string }
  >({ state: "idle" });
  const [savingBackupForDelete, setSavingBackupForDelete] = useState(false);

  async function openDeleteAccountDialog() {
    setDeleteConfirmText("");
    setDeleteError("");
    setShowDeleteSheet(true);
    if (onCheckDriveBackup && session) {
      setBackupCheck({ state: "checking" });
      try {
        const res = await onCheckDriveBackup();
        setBackupCheck({ state: "done", ...res });
      } catch {
        setBackupCheck({
          state: "error",
          message: "Could not verify Drive backup right now. Check your connection.",
        });
      }
    } else {
      setBackupCheck({ state: "idle" });
    }
  }
  const [confirmRestoreId, setConfirmRestoreId] = useState("");

  useEffect(() => {
    let active = true;
    listPreMigrationBackups(accountEmail)
      .then((items) => {
        if (active) setSavedCopies(items);
      })
      .catch(() => {
        if (active) setSavedCopies([]);
      });
    return () => {
      active = false;
    };
  }, [accountEmail, book.rev]);

  async function downloadSavedCopy(entry: PreMigrationBackup) {
    const bytes = await encodeCompact([entry.book]);
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const blob = new Blob([copy], { type: "application/gzip" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    const safeName = entry.businessName.replace(/[^\w\- ]+/g, "").trim() || "Business";
    const datePart = entry.savedAt.slice(0, 10);
    a.download = `Folio Saved Copy - ${safeName} - ${datePart}.lgz`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    setMsg(`Downloaded saved copy of ${entry.businessName}.`);
  }

  async function restoreSavedCopy(entry: PreMigrationBackup) {
    await savePreMigrationBackup(book, accountEmail, "Saved before restoring");
    const nextEpoch = Math.max(book.syncEpoch || 0, entry.book.syncEpoch || 0) + 1;
    const nextRev = Math.max(book.rev, entry.book.rev) + 1;
    const restoredWithEpoch: LedgerBook = {
      ...entry.book,
      syncEpoch: nextEpoch,
      rev: nextRev,
      updatedAt: new Date().toISOString(),
    };
    await onRestoreBooks([restoredWithEpoch]);
    const refreshed = await listPreMigrationBackups(accountEmail);
    setSavedCopies(refreshed);
    setConfirmRestoreId("");
    setMsg(
      `Restored ${entry.businessName}. A copy of your previous data was saved automatically.`,
    );
  }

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
      (pass ? ".folio" : ".lgz");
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

  if (staffMode && onToggleStaffMode) {
    return (
      <div className="stack" style={{ gap: 18 }}>
        <section className="surface stack" style={{ gap: 10 }}>
          <div className="between" style={{ flexWrap: "wrap", gap: 10 }}>
            <div>
              <h3 style={{ margin: "0 0 2px" }}>Staff mode is on</h3>
              <p className="muted" style={{ margin: 0, fontSize: 12.5 }}>
                Cost, profit, deleting, settings, sync, backup, and exports are locked on this device. This is not full account security.
              </p>
            </div>
            <form
              className="strip"
              style={{ gap: 8, flexWrap: "wrap" }}
              onSubmit={async (e) => {
                e.preventDefault();
                if (!pinRecord) {
                  onToggleStaffMode(false);
                  return;
                }
                const ok = await verifyPinAgainstRecord(currentPin, pinRecord);
                if (!ok) {
                  setPinErr("Incorrect owner PIN.");
                  return;
                }
                setCurrentPin("");
                setPinErr("");
                onToggleStaffMode(false);
              }}
            >
              <input
                type="password"
                inputMode="numeric"
                placeholder="Owner PIN"
                aria-label="Owner PIN to exit Staff mode"
                value={currentPin}
                onChange={(e) => setCurrentPin(e.target.value)}
                style={{ width: 120, minHeight: 44 }}
              />
              <button
                type="submit"
                className="btn btn-sm btn-primary"
                style={{ minHeight: 44 }}
              >
                Unlock
              </button>
            </form>
          </div>
          {pinErr && (
            <p className="alert-banner" role="alert" style={{ margin: 0 }}>
              {pinErr}
            </p>
          )}
        </section>
      </div>
    );
  }

  return (
    <div className="stack" style={{ gap: 14, width: "100%", maxWidth: 920, margin: "0 auto" }}>
      {/* Business Profile */}
      <section className="surface between" style={{ flexWrap: "wrap" }}>
        <div>
          <h3 style={{ margin: "0 0 4px" }}>{book.profile.name}</h3>
          <p className="muted" style={{ margin: 0 }}>
            {book.profile.businessType} · {book.profile.currency} ·{" "}
            {book.profile.taxEnabled
              ? `Tax (${book.profile.taxId || "Enabled"})`
              : "Tax off"} · Low-stock alert: {book.profile.defaultLowStock ?? 2}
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

      {/* Sync & Data (Google Account Sync + Backup & Restore grouped cleanly) */}
      <section className="surface stack" style={{ gap: syncDataOpen ? 12 : 0 }}>
        <button
          type="button"
          aria-expanded={syncDataOpen}
          onClick={() => setOpenSection((prev) => (prev === "sync" ? null : "sync"))}
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 10,
            width: "100%",
            border: 0,
            background: "transparent",
            padding: 0,
            textAlign: "left",
            cursor: "pointer",
            minHeight: 40,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
            <span
              className="row-icon"
              style={{ background: "var(--accent-soft)", color: "var(--accent)", flexShrink: 0 }}
            >
              <Cloud size={17} aria-hidden="true" />
            </span>
            <div style={{ minWidth: 0 }}>
              <h3 style={{ margin: 0, fontSize: 15.5 }}>Sync &amp; Data</h3>
              <small className="muted">
                {session
                  ? `${session.user.email} · ${syncLabel}`
                  : "Google Account Sync & Backup / Restore"}
              </small>
            </div>
          </div>
          {syncDataOpen ? (
            <ChevronDown size={16} className="muted" style={{ flexShrink: 0 }} />
          ) : (
            <ChevronRight size={16} className="muted" style={{ flexShrink: 0 }} />
          )}
        </button>

        {syncDataOpen && (
          <div className="stack" style={{ gap: 12, paddingTop: 10, borderTop: "1px solid var(--line)" }}>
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
                  : 'Syncs to "Folio Sales Manager Backup" in Drive'}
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
            Compact <code>.lgz</code> restore snapshot or multi-sheet Excel <code>.xlsx</code> workbook (Summary, Sales, Purchases, Expenses, Payments, Products, Customers &amp; Suppliers).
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
            Save backup (.lgz)
          </button>
          <button
            type="button"
            className="btn btn-sm btn-accent"
            disabled={busy}
            onClick={() => {
              const fileName = downloadLedgerExcel(book);
              setMsg(`Downloaded ${fileName}`);
            }}
          >
            <Download size={14} />
            Export Excel (.xlsx)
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
              accept=".lgz,.folio"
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

        {savedCopies.length > 0 && (
          <div
            className="stack"
            style={{
              gap: 10,
              paddingTop: 12,
              borderTop: "1px solid var(--line)",
            }}
          >
            <div>
              <strong style={{ fontSize: 13.5 }}>Saved safety copies</strong>
              <p className="muted" style={{ margin: "2px 0 0", fontSize: 12.5 }}>
                Created automatically before updates or restores.
              </p>
            </div>
            {savedCopies.map((entry) => {
              const savedDate = new Date(entry.savedAt).toLocaleString(undefined, {
                dateStyle: "medium",
                timeStyle: "short",
              });
              const confirming = confirmRestoreId === entry.id;
              return (
                <div
                  key={entry.id}
                  className="stack"
                  style={{
                    gap: 8,
                    padding: 12,
                    borderRadius: 14,
                    background: "var(--bg)",
                    border: "1px solid var(--line)",
                  }}
                >
                  <div className="between" style={{ flexWrap: "wrap", gap: 8 }}>
                    <div>
                      <strong style={{ fontSize: 13.5 }}>
                        {entry.businessName}
                      </strong>
                      <div className="muted" style={{ fontSize: 12 }}>
                        {entry.label || "Saved before app update"} · {savedDate}
                      </div>
                    </div>
                    <div className="strip">
                      <button
                        type="button"
                        className="btn btn-sm"
                        style={{ minHeight: 44 }}
                        disabled={busy}
                        onClick={() => run(() => downloadSavedCopy(entry))}
                      >
                        <Download size={14} />
                        Download
                      </button>
                      {!confirming && (
                        <button
                          type="button"
                          className="btn btn-sm"
                          style={{ minHeight: 44 }}
                          disabled={busy}
                          onClick={() => setConfirmRestoreId(entry.id)}
                        >
                          Restore
                        </button>
                      )}
                    </div>
                  </div>
                  {confirming && (
                    <div
                      className="stack"
                      style={{
                        gap: 8,
                        paddingTop: 8,
                        borderTop: "1px solid var(--line)",
                      }}
                    >
                      <p
                        style={{
                          margin: 0,
                          fontSize: 13,
                          lineHeight: 1.45,
                          color: "var(--ink)",
                          borderLeft: "3px solid var(--amber)",
                          paddingLeft: 10,
                        }}
                      >
                        Restoring this copy will replace your newer entries. We will
                        save a copy of your current data first.
                      </p>
                      <div className="strip">
                        <button
                          type="button"
                          className="btn btn-sm btn-danger"
                          style={{ minHeight: 44 }}
                          disabled={busy}
                          onClick={() => run(() => restoreSavedCopy(entry))}
                        >
                          Replace with this copy
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-ghost"
                          style={{ minHeight: 44 }}
                          disabled={busy}
                          onClick={() => setConfirmRestoreId("")}
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
          </div>
        )}
      </section>

      {/* Payment Details & Invoice Branding */}
      {onSaveBook && (
        <PaymentDetailsSection
          book={book}
          onSaveBook={onSaveBook}
          staffMode={staffMode}
          expanded={openSection === "payment"}
          onToggle={() => setOpenSection((prev) => (prev === "payment" ? null : "payment"))}
        />
      )}

      {/* Security & Privacy (Staff mode + App Lock PIN grouped cleanly) */}
      <section className="surface stack" style={{ gap: securityOpen ? 12 : 0 }}>
        <button
          type="button"
          aria-expanded={securityOpen}
          onClick={() => setOpenSection((prev) => (prev === "security" ? null : "security"))}
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 10,
            width: "100%",
            border: 0,
            background: "transparent",
            padding: 0,
            textAlign: "left",
            cursor: "pointer",
            minHeight: 40,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
            <span
              className="row-icon"
              style={{ background: "var(--accent-soft)", color: "var(--accent)", flexShrink: 0 }}
            >
              <Lock size={17} aria-hidden="true" />
            </span>
            <div style={{ minWidth: 0 }}>
              <h3 style={{ margin: 0, fontSize: 15.5 }}>Security &amp; Privacy</h3>
              <small className="muted">
                {pinRecord ? `${pinRecord.length}-digit PIN on` : "PIN off"}
                {staffMode ? " · Staff mode on" : " · Staff mode & app lock"}
              </small>
            </div>
          </div>
          {securityOpen ? (
            <ChevronDown size={16} className="muted" style={{ flexShrink: 0 }} />
          ) : (
            <ChevronRight size={16} className="muted" style={{ flexShrink: 0 }} />
          )}
        </button>

        {securityOpen && (
          <div className="stack" style={{ gap: 12, paddingTop: 10, borderTop: "1px solid var(--line)" }}>
      {onToggleStaffMode && (
        <section className="surface stack" style={{ gap: 10 }}>
          <div className="between" style={{ flexWrap: "wrap", gap: 10 }}>
            <div>
              <h3 style={{ margin: "0 0 2px" }}>Staff mode</h3>
              <p className="muted" style={{ margin: 0, fontSize: 12.5 }}>
                Hides cost, profit, deleting, settings, and exports on this device. This is not full account security.
              </p>
            </div>
            {!staffMode ? (
              <button
                type="button"
                className="btn btn-sm"
                style={{ minHeight: 44 }}
                onClick={() => {
                  if (!pinRecord) {
                    setMsg("Set an App Lock PIN below first to use Staff mode.");
                    return;
                  }
                  onToggleStaffMode(true);
                }}
              >
                Turn on Staff mode
              </button>
            ) : (
              <form
                className="strip"
                style={{ gap: 8, flexWrap: "wrap" }}
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!pinRecord) {
                    onToggleStaffMode(false);
                    return;
                  }
                  const ok = await verifyPinAgainstRecord(currentPin, pinRecord);
                  if (!ok) {
                    setPinErr("Incorrect owner PIN.");
                    return;
                  }
                  setCurrentPin("");
                  setPinErr("");
                  onToggleStaffMode(false);
                }}
              >
                <input
                  type="password"
                  inputMode="numeric"
                  placeholder="Owner PIN"
                  aria-label="Owner PIN to exit Staff mode"
                  value={currentPin}
                  onChange={(e) => setCurrentPin(e.target.value)}
                  style={{ width: 120, minHeight: 44 }}
                />
                <button
                  type="submit"
                  className="btn btn-sm btn-primary"
                  style={{ minHeight: 44 }}
                >
                  Unlock
                </button>
              </form>
            )}
          </div>
          {pinErr && (
            <p className="alert-banner" role="alert" style={{ margin: 0 }}>
              {pinErr}
            </p>
          )}
        </section>
      )}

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
              <h3 style={{ margin: 0 }}>App Lock PIN</h3>
              <small className="muted">
                {pinRecord
                  ? `Active · ${pinRecord.length}-digit PIN on launch`
                  : "4- or 6-digit passcode on launch (optional)"}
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
              App display language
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

      {/* Subscription & Dodo Payments Plan */}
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

        {subStatus.state === "active-paid" && (
          <div className="surface-subtle stack" style={{ padding: "12px 14px", borderRadius: 12, gap: 6 }}>
            <div className="between">
              <small className="muted">Current plan</small>
              <strong style={{ fontSize: 13.5 }}>
                {subStatus.plan === "1y" ? "Yearly Pro · ₹1,999/year" : "Monthly Pro · ₹249/month"}
              </strong>
            </div>
            <div className="between">
              <small className="muted">Auto-renewal</small>
              <span
                className={`badge ${subRecord.cancelAtPeriodEnd ? "warn" : "good"}`}
                style={{ fontSize: 11 }}
              >
                {subRecord.cancelAtPeriodEnd ? "Cancelled · ends after period" : "Active · recurring"}
              </span>
            </div>
            <div className="between">
              <small className="muted">
                {subRecord.cancelAtPeriodEnd ? "Access until" : "Next billing / valid until"}
              </small>
              <span style={{ fontSize: 13 }}>
                {new Date(subStatus.expiresAt).toLocaleDateString()} ({subStatus.daysLeft}d left)
              </span>
            </div>
          </div>
        )}

        {Array.isArray(subRecord.payments) && subRecord.payments.length > 0 && (
          <div className="stack" style={{ gap: 6 }}>
            <small className="muted" style={{ fontWeight: 600 }}>Payment history</small>
            {subRecord.payments.slice(0, 5).map((pay, idx) => (
              <div
                key={pay.id || idx}
                className="between surface-subtle"
                style={{ padding: "8px 12px", borderRadius: 10, fontSize: 12.5 }}
              >
                <span>
                  {pay.plan === "1y" ? "Yearly Pro" : "Monthly Pro"} ·{" "}
                  {pay.date ? new Date(pay.date).toLocaleDateString() : ""}
                </span>
                <strong>₹{Number(pay.amountInr || 0).toLocaleString("en-IN")}</strong>
              </div>
            ))}
          </div>
        )}

        <div className="strip" style={{ flexWrap: "wrap", gap: 8 }}>
          {subStatus.state !== "active-lifetime" && (
            <button
              type="button"
              className="btn btn-sm btn-accent"
              onClick={onOpenPlans}
            >
              <CreditCard size={14} />
              {subStatus.state === "active-paid"
                ? "Change / Switch Plan"
                : "Upgrade via Dodo Payments"}
            </button>
          )}
          {subStatus.state === "active-paid" &&
            !subRecord.cancelAtPeriodEnd &&
            onCancelSubscription && (
              <button
                type="button"
                className="btn btn-sm"
                style={{ color: "var(--red)", borderColor: "var(--red)" }}
                onClick={() => {
                  setCancelPlanError("");
                  setShowCancelPlanSheet(true);
                }}
              >
                Cancel Subscription
              </button>
            )}
          {onRestorePurchase && (
            <button
              type="button"
              className="btn btn-sm"
              disabled={restoreState === "checking"}
              onClick={async () => {
                setRestoreState("checking");
                setRestoreMsg("Checking subscription...");
                const res = await onRestorePurchase();
                setRestoreState(res.status);
                setRestoreMsg(res.message);
              }}
            >
              <RefreshCw size={14} />
              {restoreState === "checking" ? "Checking…" : "Restore Purchase"}
            </button>
          )}
          {onOpenAdmin && Boolean(subRecord.isAdmin) && (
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
        {restoreMsg && (
          <small
            role="status"
            style={{
              color:
                restoreState === "restored"
                  ? "var(--green)"
                  : restoreState === "error"
                    ? "var(--red)"
                    : "var(--ink-2)",
            }}
          >
            {restoreMsg}
          </small>
        )}
      </section>

      {/* Account & Delete Account (Preserve Google Drive Backup) */}
      {accountEmail && onDeleteAccount && !staffMode && (
        <section className="surface stack">
          <div className="between" style={{ flexWrap: "wrap", gap: 10 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <span
                className="row-icon"
                style={{ background: "var(--red-soft)", color: "var(--red)" }}
              >
                <Trash2 size={18} />
              </span>
              <div>
                <h3 style={{ margin: 0 }}>Account</h3>
                <small className="muted">
                  Signed in as <strong>{accountEmail}</strong>. Deleting your Folio account
                  preserves all Google Drive backups.
                </small>
              </div>
            </div>
            <button
              type="button"
              className="btn btn-sm"
              style={{ color: "var(--red)", borderColor: "var(--red)" }}
              onClick={() => void openDeleteAccountDialog()}
            >
              <Trash2 size={14} />
              Delete Account
            </button>
          </div>
        </section>
      )}

      {showCancelPlanSheet && (
        <Sheet
          title="Cancel Subscription"
          onClose={() => {
            if (!cancelPlanBusy) setShowCancelPlanSheet(false);
          }}
        >
          <div className="stack" style={{ gap: 12 }}>
            <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.5 }}>
              Cancel auto-renewal for your{" "}
              <strong>{subStatus.plan === "1y" ? "Yearly Pro" : "Monthly Pro"}</strong> plan?
            </p>
            <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, lineHeight: 1.6, color: "var(--ink-2)" }}>
              <li>
                You keep full Pro access until{" "}
                <strong>{new Date(subStatus.expiresAt).toLocaleDateString()}</strong>.
              </li>
              <li>You will not be charged again after that date.</li>
              <li>All your business data and Google Drive backups remain safe.</li>
            </ul>
            {cancelPlanError && (
              <small role="alert" style={{ color: "var(--red)" }}>
                {cancelPlanError}
              </small>
            )}
            <div className="strip" style={{ justifyContent: "flex-end", gap: 8 }}>
              <button
                type="button"
                className="btn btn-sm"
                disabled={cancelPlanBusy}
                onClick={() => setShowCancelPlanSheet(false)}
              >
                Keep Plan
              </button>
              <button
                type="button"
                className="btn btn-sm"
                style={{ background: "var(--red)", color: "#fff", borderColor: "transparent" }}
                disabled={cancelPlanBusy || !session}
                onClick={async () => {
                  if (!onCancelSubscription) return;
                  setCancelPlanBusy(true);
                  setCancelPlanError("");
                  const res = await onCancelSubscription();
                  setCancelPlanBusy(false);
                  if (!res.ok) {
                    setCancelPlanError(res.error);
                    return;
                  }
                  setShowCancelPlanSheet(false);
                }}
              >
                {cancelPlanBusy ? "Cancelling…" : "Confirm Cancellation"}
              </button>
            </div>
            {!session && (
              <small className="muted">
                Reconnect your Google account first to verify your identity before cancelling.
              </small>
            )}
          </div>
        </Sheet>
      )}

      {showDeleteSheet && (
        <Sheet
          title="Delete Folio Account"
          onClose={() => {
            if (!deleteBusy) setShowDeleteSheet(false);
          }}
        >
          <div className="stack" style={{ gap: 12 }}>
            <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.5 }}>
              This will permanently delete your Folio account (<strong>{accountEmail}</strong>)
              and server-side records. This cannot be undone.
            </p>
            <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, lineHeight: 1.6, color: "var(--ink-2)" }}>
              <li><strong>Google Drive backups are NOT deleted</strong> and stay in your Google Drive.</li>
              <li>Any active Pro subscription auto-renewal will be cancelled before deletion.</li>
              <li>If subscription cancellation fails, your account will not be deleted.</li>
            </ul>

            {backupCheck.state === "checking" && (
              <small className="muted">Checking Google Drive backup…</small>
            )}
            {backupCheck.state === "done" && backupCheck.exists && (
              <div className="surface-subtle" style={{ padding: "10px 12px", borderRadius: 12 }}>
                <span className="badge good" style={{ marginBottom: 4 }}>Drive backup verified</span>
                <div style={{ fontSize: 12.5, color: "var(--ink-2)" }}>
                  {backupCheck.fileCount} backup file{backupCheck.fileCount === 1 ? "" : "s"} found in
                  your Google Drive
                  {backupCheck.latestModifiedAt
                    ? ` (latest: ${new Date(backupCheck.latestModifiedAt).toLocaleString()})`
                    : ""}
                  . They will be preserved.
                </div>
              </div>
            )}
            {backupCheck.state === "done" && !backupCheck.exists && (
              <div className="surface-subtle stack" style={{ padding: "10px 12px", borderRadius: 12, gap: 8 }}>
                <span className="badge warn">No Drive backup found</span>
                <small className="muted">
                  Save a backup before deleting so you can restore your data later.
                </small>
                {onSaveBackupNow && (
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={savingBackupForDelete}
                    onClick={async () => {
                      setSavingBackupForDelete(true);
                      setDeleteError("");
                      try {
                        await onSaveBackupNow();
                        if (onCheckDriveBackup) {
                          const res = await onCheckDriveBackup();
                          setBackupCheck({ state: "done", ...res });
                        }
                      } catch (err) {
                        setDeleteError(
                          (err as Error).message ||
                            "Backup creation failed. Please try again before deleting.",
                        );
                      } finally {
                        setSavingBackupForDelete(false);
                      }
                    }}
                  >
                    <Cloud size={14} />
                    {savingBackupForDelete ? "Saving backup…" : "Save backup to Drive now"}
                  </button>
                )}
              </div>
            )}
            {backupCheck.state === "error" && (
              <small style={{ color: "var(--amber)" }}>{backupCheck.message}</small>
            )}

            <label className="stack" style={{ gap: 6 }}>
              <small className="muted">
                Type <strong>DELETE ACCOUNT</strong> to confirm permanent deletion:
              </small>
              <input
                type="text"
                value={deleteConfirmText}
                onChange={(e) => setDeleteConfirmText(e.target.value)}
                placeholder="DELETE ACCOUNT"
                autoComplete="off"
                disabled={deleteBusy}
              />
            </label>

            {deleteError && (
              <small role="alert" style={{ color: "var(--red)" }}>
                {deleteError}
              </small>
            )}

            <div className="strip" style={{ justifyContent: "flex-end", gap: 8 }}>
              <button
                type="button"
                className="btn btn-sm"
                disabled={deleteBusy}
                onClick={() => setShowDeleteSheet(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-sm"
                style={{
                  background:
                    deleteConfirmText.trim() === "DELETE ACCOUNT"
                      ? "var(--red)"
                      : "var(--subtle)",
                  color:
                    deleteConfirmText.trim() === "DELETE ACCOUNT" ? "#fff" : "var(--ink-3)",
                  borderColor: "transparent",
                }}
                disabled={
                  deleteBusy ||
                  deleteConfirmText.trim() !== "DELETE ACCOUNT" ||
                  !session
                }
                onClick={async () => {
                  if (!onDeleteAccount) return;
                  setDeleteBusy(true);
                  setDeleteError("");
                  const res = await onDeleteAccount(deleteConfirmText.trim());
                  setDeleteBusy(false);
                  if (!res.ok) {
                    setDeleteError(res.error);
                    return;
                  }
                  setShowDeleteSheet(false);
                }}
              >
                {deleteBusy ? "Deleting…" : "Delete Account Permanently"}
              </button>
            </div>
            {!session && (
              <small className="muted">
                Reconnect your Google account first to verify your identity before deleting.
              </small>
            )}
          </div>
        </Sheet>
      )}

      {/* Secondary utility: Setup checklist (kept at bottom of Settings) */}
      <section className="surface between" style={{ flexWrap: "wrap", gap: 10, padding: "12px 16px" }}>
        <div>
          <strong style={{ fontSize: 13.5, display: "block" }}>Setup checklist</strong>
          <small className="muted">
            Reopen the getting-started checklist on Home.
          </small>
        </div>
        <button
          type="button"
          className="btn btn-sm"
          style={{ minHeight: 40 }}
          onClick={() => {
            if (onReopenChecklist) {
              onReopenChecklist();
            } else {
              setSetupChecklistDismissed(false);
            }
            setMsg("Setup checklist reopened on Home.");
          }}
        >
          Reopen checklist
        </button>
      </section>
    </div>
  );
});
