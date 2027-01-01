import { memo, useMemo, useState } from "react";
import { ArrowLeft, CheckCircle2, ChevronRight, Users } from "lucide-react";
import { computeCustomerLedgers, type CustomerLedger } from "../core/ledger.ts";
import { filterOutstandingReceivables } from "../core/receivables.ts";
import { formatMoney } from "../core/money.ts";
import type { LedgerBook, Transaction } from "../core/types.ts";
import { CompactAmount } from "../components/CompactAmount.tsx";

/**
 * Dedicated Receivables view — strictly shows customers with an outstanding
 * balance greater than zero. Excludes fully paid and zero-balance customers.
 */
export const ReceivablesPage = memo(function ReceivablesPage({
  book,
  onBack,
  onSelectTx,
}: {
  book: LedgerBook;
  onBack: () => void;
  onSelectTx: (tx: Transaction) => void;
}) {
  const ccy = book.profile.currency;
  const [selectedKey, setSelectedKey] = useState("");

  const receivables = useMemo(
    () => filterOutstandingReceivables(computeCustomerLedgers(book)),
    [book],
  );

  const totalDueMinor = useMemo(
    () => receivables.reduce((sum, c) => sum + c.balanceDueMinor, 0),
    [receivables],
  );

  const activeCustomer: CustomerLedger | undefined = useMemo(
    () => receivables.find((c) => c.key === selectedKey),
    [receivables, selectedKey],
  );

  if (activeCustomer) {
    const unpaidOrders = activeCustomer.orders.filter(
      (o) => o.status !== "Returned" && o.totalMinor > o.paidMinor,
    );
    return (
      <div className="stack" style={{ gap: 14 }}>
        <div className="between" style={{ flexWrap: "wrap", gap: 10 }}>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setSelectedKey("")}
          >
            <ArrowLeft size={14} />
            Back to Receivables
          </button>
          <span className="badge warn">
            {formatMoney(activeCustomer.balanceDueMinor, ccy)} due
          </span>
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
                <h2 style={{ margin: 0, fontSize: 18 }}>{activeCustomer.name}</h2>
                <small className="muted">
                  {[activeCustomer.customerCode, activeCustomer.phone]
                    .filter(Boolean)
                    .join(" · ")}
                </small>
              </div>
            </div>
            <strong style={{ fontSize: 20, color: "var(--red)" }}>
              <CompactAmount minor={activeCustomer.balanceDueMinor} currency={ccy} />
            </strong>
          </div>
        </section>

        <section className="surface stack">
          <div className="between">
            <h3 style={{ margin: 0, fontSize: 15 }}>Unpaid &amp; partial invoices</h3>
            <span className="badge">{unpaidOrders.length}</span>
          </div>
          {unpaidOrders.length ? (
            <div className="row-list">
              {unpaidOrders.map((tx) => {
                const due = Math.max(0, tx.totalMinor - tx.paidMinor);
                const isPartial = tx.paidMinor > 0;
                return (
                  <button
                    key={tx.id}
                    type="button"
                    className={`row-item ${isPartial ? "pay-partial" : "pay-credit"}`}
                    onClick={() => onSelectTx(tx)}
                  >
                    <span style={{ flex: 1, minWidth: 0, textAlign: "left" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                        <strong style={{ fontSize: 13.5 }}>{tx.number}</strong>
                        <span className={`pay-pill ${isPartial ? "partial" : "credit"}`}>
                          {isPartial ? "Partial" : "Credit"}
                        </span>
                      </div>
                      <small className="muted">
                        {tx.date} · Total {formatMoney(tx.totalMinor, ccy)}
                        {isPartial ? ` · Paid ${formatMoney(tx.paidMinor, ccy)}` : ""}
                      </small>
                    </span>
                    <div style={{ textAlign: "right", flexShrink: 0 }}>
                      <strong
                        style={{
                          fontSize: 13.5,
                          color: isPartial ? "var(--amber)" : "var(--red)",
                        }}
                      >
                        Due {formatMoney(due, ccy)}
                      </strong>
                    </div>
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="muted" style={{ margin: 0 }}>
              No unpaid invoices found for this customer.
            </p>
          )}
        </section>
      </div>
    );
  }

  return (
    <div className="stack" style={{ gap: 14 }}>
      <div className="between" style={{ flexWrap: "wrap", gap: 10 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={onBack}
          >
            <ArrowLeft size={16} />
            Back
          </button>
          <div>
            <h2 style={{ margin: 0, fontSize: 20, letterSpacing: "-0.02em" }}>
              Receivables
            </h2>
            <small className="muted">
              Only customers with an outstanding balance
            </small>
          </div>
        </div>
        <div className="ref-kpi-card" style={{ padding: "8px 14px", cursor: "default", minWidth: 160 }}>
          <span className="ref-kpi-label">Total receivable</span>
          <strong className="ref-kpi-value" style={{ fontSize: 18 }}>
            <CompactAmount minor={totalDueMinor} currency={ccy} />
          </strong>
        </div>
      </div>

      <section className="surface stack">
        <div className="between">
          <h3 style={{ margin: 0, fontSize: 15 }}>Customers with dues</h3>
          <span className="badge">{receivables.length}</span>
        </div>

        {receivables.length > 0 ? (
          <div className="row-list">
            {receivables.map((c) => {
              const unpaid = c.orders.filter(
                (o) => o.status !== "Returned" && o.totalMinor > o.paidMinor,
              );
              const partialCount = unpaid.filter((o) => o.paidMinor > 0).length;
              const creditCount = unpaid.length - partialCount;
              const hasPartial = partialCount > 0;
              return (
                <button
                  key={c.key}
                  type="button"
                  className={`row-item ${hasPartial ? "pay-partial" : "pay-credit"}`}
                  onClick={() => setSelectedKey(c.key)}
                >
                  <span style={{ flex: 1, minWidth: 0, textAlign: "left" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                      <strong style={{ fontSize: 14 }}>{c.name}</strong>
                      <span className={`pay-pill ${hasPartial ? "partial" : "credit"}`}>
                        {hasPartial ? "Partial" : "Credit"}
                      </span>
                    </div>
                    <small className="muted">
                      {[
                        c.phone,
                        `${unpaid.length} due ${unpaid.length === 1 ? "invoice" : "invoices"}`,
                        partialCount > 0 && creditCount > 0
                          ? `${partialCount} partial · ${creditCount} credit`
                          : "",
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </small>
                  </span>
                  <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
                    <strong
                      style={{
                        fontSize: 14,
                        color: hasPartial ? "var(--amber)" : "var(--red)",
                        fontVariantNumeric: "tabular-nums",
                      }}
                    >
                      <CompactAmount minor={c.balanceDueMinor} currency={ccy} />
                    </strong>
                    <ChevronRight size={15} className="muted" aria-hidden="true" />
                  </div>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="stack" style={{ alignItems: "center", textAlign: "center", padding: "24px 12px", gap: 8 }}>
            <CheckCircle2 size={28} style={{ color: "var(--green)" }} aria-hidden="true" />
            <strong style={{ fontSize: 15 }}>All settled</strong>
            <p className="muted" style={{ margin: 0, fontSize: 13 }}>
              No customers currently have an outstanding balance.
            </p>
          </div>
        )}
      </section>
    </div>
  );
});
