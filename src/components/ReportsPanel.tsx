import { useMemo, useState } from "react";
import { Download, MessageCircle } from "lucide-react";
import { formatMoney, newId, todayISO, toMinor } from "../core/money.ts";
import {
  buildCsvExport,
  buildPaymentReminderUrl,
  computeDailyClosingExpected,
  computeDueReminders,
  computeGstSummary,
  defaultReminderMessage,
  type ExportKind,
} from "../core/reports.ts";
import { computeBusinessInsights, type InsightsRange } from "../core/insights.ts";
import type { DailyClosing, LedgerBook } from "../core/types.ts";

export function ReportsPanel({
  book,
  staffMode = false,
  onSaveClosing,
}: {
  book: LedgerBook;
  staffMode?: boolean;
  onSaveClosing: (closing: DailyClosing) => Promise<void>;
}) {
  const ccy = book.profile.currency;
  const [section, setSection] = useState<"Insights" | "Reminders" | "Closing" | "Export" | "GST">(
    "Insights",
  );
  const [insightsRange, setInsightsRange] = useState<InsightsRange>("30d");
  const [draftMessages, setDraftMessages] = useState<Record<string, string>>({});
  const [exportKind, setExportKind] = useState<ExportKind>("sales");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState(todayISO());
  const [closingDate, setClosingDate] = useState(todayISO());
  const [countedCash, setCountedCash] = useState("");
  const [countedUpi, setCountedUpi] = useState("");
  const [closingNote, setClosingNote] = useState("");
  const [msg, setMsg] = useState("");

  const insights = useMemo(
    () => computeBusinessInsights(book, { range: insightsRange, todayIso: todayISO() }),
    [book, insightsRange],
  );
  const dues = useMemo(() => computeDueReminders(book, todayISO()), [book]);
  const gstRows = useMemo(() => computeGstSummary(book), [book]);
  const expected = useMemo(
    () => computeDailyClosingExpected(book, closingDate),
    [book, closingDate],
  );

  function downloadCsv() {
    const csv = buildCsvExport(
      book,
      exportKind,
      fromDate || "0000",
      toDate || "9999",
    );
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `Folio - ${exportKind} - ${todayISO()}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    setMsg(`Downloaded ${exportKind} CSV.`);
  }

  const tabs: Array<typeof section> = [
    "Insights",
    "Reminders",
    "Closing",
    ...(!staffMode ? (["Export"] as const) : []),
    ...(book.profile.taxEnabled ? (["GST"] as const) : []),
  ];

  return (
    <section className="surface stack" style={{ gap: 14 }}>
      <div className="between" style={{ flexWrap: "wrap", gap: 8 }}>
        <h3 style={{ margin: 0, fontSize: 16 }}>Reports &amp; Tools</h3>
        <div className="strip" style={{ gap: 6 }}>
          {tabs.map((tab) => (
            <button
              key={tab}
              type="button"
              className={`btn btn-sm ${section === tab ? "btn-primary" : ""}`}
              style={{ minHeight: 44 }}
              onClick={() => {
                setSection(tab);
                setMsg("");
              }}
            >
              {tab}
            </button>
          ))}
        </div>
      </div>

      {section === "Insights" && (
        <div className="stack" style={{ gap: 14 }}>
          <div className="between" style={{ flexWrap: "wrap", gap: 8 }}>
            <small className="muted" style={{ fontSize: 12.5 }}>
              Today: <strong>{formatMoney(insights.todayRevenueMinor, ccy)}</strong> · 7d:{" "}
              <strong>{formatMoney(insights.weekRevenueMinor, ccy)}</strong> · 30d:{" "}
              <strong>{formatMoney(insights.monthRevenueMinor, ccy)}</strong>
            </small>
            <div className="strip" style={{ gap: 4 }}>
              {(
                [
                  ["7d", "7d"],
                  ["30d", "30d"],
                  ["90d", "90d"],
                  ["all", "All"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  className={`btn btn-sm ${insightsRange === id ? "btn-primary" : ""}`}
                  style={{ minHeight: 34, padding: "0 10px", fontSize: 12 }}
                  onClick={() => setInsightsRange(id)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div
            className="kpi-grid"
            style={{ gridTemplateColumns: "repeat(auto-fit, minmax(145px, 1fr))", gap: 10 }}
          >
            <div className="kpi-tile">
              <span className="muted" style={{ fontSize: 12 }}>Revenue</span>
              <strong>{formatMoney(insights.revenueMinor, ccy)}</strong>
              {insights.salesGrowthPct !== null && (
                <small
                  style={{
                    fontSize: 11.5,
                    fontWeight: 600,
                    color: insights.salesGrowthPct >= 0 ? "var(--green)" : "var(--red)",
                  }}
                >
                  {insights.salesGrowthPct >= 0 ? "↑" : "↓"} {Math.abs(insights.salesGrowthPct)}% vs prev
                </small>
              )}
            </div>
            <div className="kpi-tile">
              <span className="muted" style={{ fontSize: 12 }}>Avg order</span>
              <strong>{formatMoney(insights.avgOrderValueMinor, ccy)}</strong>
              <small className="muted" style={{ fontSize: 11.5 }}>
                {insights.orderCount} sale{insights.orderCount === 1 ? "" : "s"}
              </small>
            </div>
            <div className="kpi-tile">
              <span className="muted" style={{ fontSize: 12 }}>Receivable</span>
              <strong>{formatMoney(insights.totalOutstandingMinor, ccy)}</strong>
              <small className="muted" style={{ fontSize: 11.5 }}>
                {insights.outstandingCustomerCount} due
              </small>
            </div>
            {!staffMode && (
              <>
                <div className="kpi-tile">
                  <span className="muted" style={{ fontSize: 12 }}>Gross profit</span>
                  <strong style={{ color: insights.grossProfitMinor >= 0 ? "var(--green)" : "var(--red)" }}>
                    {formatMoney(insights.grossProfitMinor, ccy)}
                  </strong>
                  {insights.grossMarginPct !== null && (
                    <small className="muted" style={{ fontSize: 11.5 }}>
                      {insights.grossMarginPct}% margin
                    </small>
                  )}
                </div>
                <div className="kpi-tile">
                  <span className="muted" style={{ fontSize: 12 }}>Net profit</span>
                  <strong style={{ color: insights.netProfitMinor >= 0 ? "var(--green)" : "var(--red)" }}>
                    {formatMoney(insights.netProfitMinor, ccy)}
                  </strong>
                  <small className="muted" style={{ fontSize: 11.5 }}>
                    Exp {formatMoney(insights.expensesMinor, ccy)}
                  </small>
                </div>
              </>
            )}
          </div>

          {insights.trend.length > 0 && (() => {
            const maxVal = Math.max(
              1,
              ...insights.trend.map((pt) => Math.max(pt.revenueMinor, pt.expenseMinor)),
            );
            return (
              <div style={{ paddingTop: 10, borderTop: "1px solid var(--line)" }}>
                <div className="between" style={{ marginBottom: 8, gap: 8 }}>
                  <strong style={{ fontSize: 13.5 }}>Sales &amp; expense trend</strong>
                  <small className="muted" style={{ fontSize: 11.5 }}>
                    Blue: Sales · Red: Expenses
                  </small>
                </div>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: `repeat(${insights.trend.length}, minmax(0, 1fr))`,
                    gap: 6,
                    alignItems: "end",
                    height: 88,
                  }}
                >
                  {insights.trend.map((pt) => (
                    <div
                      key={pt.label}
                      title={`${pt.label}: Sales ${formatMoney(pt.revenueMinor, ccy)}, Exp ${formatMoney(pt.expenseMinor, ccy)}`}
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        alignItems: "center",
                        gap: 4,
                        height: "100%",
                        justifyContent: "flex-end",
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "flex-end", gap: 2, height: 68, width: "100%", justifyContent: "center" }}>
                        <div
                          style={{
                            width: "40%",
                            maxWidth: 16,
                            height: `${Math.max(pt.revenueMinor > 0 ? 6 : 0, Math.round((pt.revenueMinor / maxVal) * 100))}%`,
                            background: "var(--accent)",
                            borderRadius: 4,
                          }}
                        />
                        {pt.expenseMinor > 0 && (
                          <div
                            style={{
                              width: "40%",
                              maxWidth: 16,
                              height: `${Math.max(6, Math.round((pt.expenseMinor / maxVal) * 100))}%`,
                              background: "var(--red)",
                              borderRadius: 4,
                              opacity: 0.75,
                            }}
                          />
                        )}
                      </div>
                      <small className="muted" style={{ fontSize: 10 }}>
                        {pt.label.slice(-5)}
                      </small>
                    </div>
                  ))}
                </div>
              </div>
            );
          })()}

          {(insights.alerts.length > 0 || insights.recommendations.length > 0) && (
            <div className="stack" style={{ gap: 8, paddingTop: 10, borderTop: "1px solid var(--line)" }}>
              <strong style={{ fontSize: 13.5 }}>Smart alerts &amp; recommendations</strong>
              {insights.alerts.map((a) => (
                <div
                  key={a.id}
                  style={{
                    padding: "9px 12px",
                    borderRadius: 12,
                    border: "1px solid var(--line)",
                    background: "var(--bg)",
                    display: "flex",
                    flexDirection: "column",
                    gap: 2,
                  }}
                >
                  <strong
                    style={{
                      fontSize: 13,
                      color:
                        a.severity === "warn"
                          ? "var(--amber)"
                          : a.severity === "good"
                            ? "var(--green)"
                            : "var(--ink)",
                    }}
                  >
                    {a.title}
                  </strong>
                  <small className="muted" style={{ fontSize: 12 }}>
                    {a.detail}
                  </small>
                </div>
              ))}
              {!staffMode && insights.recommendations.length > 0 && (
                <ul className="muted" style={{ margin: "2px 0 0", paddingLeft: 18, fontSize: 12.5, lineHeight: 1.55 }}>
                  {insights.recommendations.map((rec) => (
                    <li key={rec}>{rec}</li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <div style={{ paddingTop: 10, borderTop: "1px solid var(--line)" }}>
            <strong style={{ fontSize: 13.5 }}>Best sellers</strong>
            {insights.topProducts.length ? (
              <div className="row-list" style={{ marginTop: 6 }}>
                {insights.topProducts.slice(0, 6).map((row) => (
                  <div
                    key={row.productId}
                    className="between"
                    style={{ padding: "8px 0", borderTop: "1px solid var(--line)", gap: 8 }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <strong style={{ fontSize: 13.5 }}>{row.productName}</strong>
                      <div className="muted" style={{ fontSize: 12 }}>
                        {row.qtySold} sold · {formatMoney(row.revenueMinor, ccy)}
                        {row.changePct !== null && (
                          <span style={{ color: row.changePct >= 0 ? "var(--green)" : "var(--red)" }}>
                            {" "}
                            ({row.changePct >= 0 ? "+" : ""}
                            {row.changePct}%)
                          </span>
                        )}
                      </div>
                    </div>
                    {!staffMode && (
                      <div style={{ textAlign: "right" }}>
                        <strong style={{ color: row.profitMinor >= 0 ? "var(--green)" : "var(--red)", fontSize: 13 }}>
                          {formatMoney(row.profitMinor, ccy)}
                        </strong>
                        {row.marginPct !== null && (
                          <div className="muted" style={{ fontSize: 11.5 }}>
                            {row.marginPct}%
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <p className="muted" style={{ margin: "6px 0 0" }}>
                Add items and record sales to see top sellers.
              </p>
            )}
          </div>

          {insights.slowMovingProducts.length > 0 && (
            <div style={{ paddingTop: 10, borderTop: "1px solid var(--line)" }}>
              <strong style={{ fontSize: 13.5 }}>Slow-moving stock (0 sales in period)</strong>
              <div className="row-list" style={{ marginTop: 6 }}>
                {insights.slowMovingProducts.slice(0, 5).map((row) => (
                  <div
                    key={row.productId}
                    className="between"
                    style={{ padding: "6px 0", borderTop: "1px solid var(--line)", gap: 8 }}
                  >
                    <span style={{ fontSize: 13 }}>{row.productName}</span>
                    <span className="badge">{row.stock} in stock</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div style={{ paddingTop: 10, borderTop: "1px solid var(--line)" }}>
            <strong style={{ fontSize: 13.5 }}>Top customers</strong>
            {insights.topCustomers.length ? (
              <div className="row-list" style={{ marginTop: 6 }}>
                {insights.topCustomers.slice(0, 5).map((c) => (
                  <div
                    key={c.partyId}
                    className="between"
                    style={{ padding: "8px 0", borderTop: "1px solid var(--line)", gap: 8 }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <strong style={{ fontSize: 13.5 }}>{c.name}</strong>
                      <div className="muted" style={{ fontSize: 12 }}>
                        {c.orders} order{c.orders === 1 ? "" : "s"} · Last {c.lastSaleDate}
                        {c.outstandingMinor > 0 && ` · Due ${formatMoney(c.outstandingMinor, ccy)}`}
                      </div>
                    </div>
                    <strong>{formatMoney(c.revenueMinor, ccy)}</strong>
                  </div>
                ))}
              </div>
            ) : (
              <p className="muted" style={{ margin: "6px 0 0" }}>
                No customer sales yet.
              </p>
            )}
          </div>
        </div>
      )}

      {section === "Reminders" && (
        <div className="stack" style={{ gap: 10 }}>
          {dues.length ? (
            dues.map((row) => {
              const key = row.partyId || row.customerName;
              const text =
                draftMessages[key] ??
                defaultReminderMessage(book.profile.name, row, ccy);
              return (
                <div
                  key={key}
                  className="stack"
                  style={{
                    padding: 12,
                    borderRadius: 14,
                    background: "var(--bg)",
                    border: "1px solid var(--line)",
                    gap: 8,
                  }}
                >
                  <div className="between" style={{ gap: 8, flexWrap: "wrap" }}>
                    <div>
                      <strong>{row.customerName}</strong>
                      <div className="muted" style={{ fontSize: 12 }}>
                        {row.ageDays === 0 ? "Due today" : `${row.ageDays}d old`} ·{" "}
                        {row.invoiceNumbers.join(", ")}
                      </div>
                    </div>
                    <strong style={{ color: "var(--amber)" }}>
                      {formatMoney(row.dueMinor, ccy)}
                    </strong>
                  </div>
                  <textarea
                    rows={2}
                    value={text}
                    onChange={(e) =>
                      setDraftMessages((prev) => ({ ...prev, [key]: e.target.value }))
                    }
                    aria-label={`Reminder message for ${row.customerName}`}
                  />
                  {row.phone ? (
                    <button
                      type="button"
                      className="btn btn-sm"
                      style={{
                        minHeight: 44,
                        background: "#25D366",
                        color: "#fff",
                        borderColor: "transparent",
                        alignSelf: "flex-start",
                      }}
                      onClick={() => {
                        try {
                          const url = buildPaymentReminderUrl(row.phone!, ccy, text);
                          window.open(url, "_blank", "noopener,noreferrer");
                        } catch (e) {
                          setMsg((e as Error).message);
                        }
                      }}
                    >
                      <MessageCircle size={14} />
                      Send on WhatsApp
                    </button>
                  ) : (
                    <small className="muted">Add a phone number on this customer to send via WhatsApp.</small>
                  )}
                </div>
              );
            })
          ) : (
            <p className="muted" style={{ margin: 0 }}>
              No pending dues to remind.
            </p>
          )}
        </div>
      )}

      {section === "Closing" && (
        <div className="stack" style={{ gap: 12 }}>
          <div className="form-grid">
            <label className="field">
              Date
              <input
                type="date"
                value={closingDate}
                onChange={(e) => setClosingDate(e.target.value)}
              />
            </label>
            <div className="muted" style={{ alignSelf: "end", fontSize: 13 }}>
              Expected: Cash <strong>{formatMoney(expected.expectedCashMinor, ccy)}</strong> · UPI{" "}
              <strong>{formatMoney(expected.expectedUpiMinor, ccy)}</strong>
            </div>
            <label className="field">
              Counted cash
              <input
                type="number"
                step="0.01"
                placeholder="0.00"
                value={countedCash}
                onChange={(e) => setCountedCash(e.target.value)}
              />
            </label>
            <label className="field">
              Counted UPI
              <input
                type="number"
                step="0.01"
                placeholder="0.00"
                value={countedUpi}
                onChange={(e) => setCountedUpi(e.target.value)}
              />
            </label>
          </div>
          <label className="field">
            Note (optional)
            <input
              type="text"
              placeholder="Any difference reason"
              value={closingNote}
              onChange={(e) => setClosingNote(e.target.value)}
            />
          </label>
          <button
            type="button"
            className="btn btn-sm btn-primary"
            style={{ minHeight: 44, alignSelf: "flex-start" }}
            onClick={async () => {
              const cc = countedCash ? toMinor(countedCash) : 0;
              const cu = countedUpi ? toMinor(countedUpi) : 0;
              await onSaveClosing({
                id: newId("close"),
                date: closingDate,
                expectedCashMinor: expected.expectedCashMinor,
                countedCashMinor: cc,
                expectedUpiMinor: expected.expectedUpiMinor,
                countedUpiMinor: cu,
                note: closingNote.trim() || undefined,
                createdAt: new Date().toISOString(),
              });
              setClosingNote("");
              setMsg("Daily closing saved.");
            }}
          >
            Save daily closing
          </button>

          {(book.dailyClosings || []).length > 0 && (
            <div className="row-list" style={{ paddingTop: 10, borderTop: "1px solid var(--line)" }}>
              {(book.dailyClosings || []).slice(0, 7).map((c) => {
                const cashDiff = c.countedCashMinor - c.expectedCashMinor;
                const upiDiff = c.countedUpiMinor - c.expectedUpiMinor;
                return (
                  <div
                    key={c.id}
                    className="between"
                    style={{ padding: "8px 0", borderTop: "1px solid var(--line)", gap: 8, flexWrap: "wrap" }}
                  >
                    <div>
                      <strong>{c.date}</strong>
                      {c.note && <div className="muted" style={{ fontSize: 12 }}>{c.note}</div>}
                    </div>
                    <span className="muted" style={{ fontSize: 12.5 }}>
                      Cash diff {formatMoney(cashDiff, ccy)} · UPI diff {formatMoney(upiDiff, ccy)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {section === "Export" && !staffMode && (
        <div className="stack" style={{ gap: 10 }}>
          <div className="form-grid">
            <label className="field">
              Data to export
              <select
                value={exportKind}
                onChange={(e) => setExportKind(e.target.value as ExportKind)}
              >
                <option value="sales">Sales</option>
                <option value="purchases">Purchases</option>
                <option value="expenses">Expenses</option>
                <option value="stock">Stock</option>
                <option value="customers">Customers</option>
              </select>
            </label>
            <label className="field">
              From date
              <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
            </label>
            <label className="field">
              To date
              <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} />
            </label>
          </div>
          <button
            type="button"
            className="btn btn-sm btn-primary"
            style={{ minHeight: 44, alignSelf: "flex-start" }}
            onClick={downloadCsv}
          >
            <Download size={14} />
            Download CSV (Excel)
          </button>
        </div>
      )}

      {section === "GST" && book.profile.taxEnabled && (
        <div className="stack" style={{ gap: 8 }}>
          <small className="muted">
            Monthly taxable value and tax by rate. Consult your accountant for CGST, SGST, IGST, or HSN fields.
          </small>
          {gstRows.length ? (
            gstRows.map((g) => (
              <div
                key={`${g.month}-${g.taxRate}`}
                className="between"
                style={{ padding: "8px 0", borderTop: "1px solid var(--line)", gap: 8 }}
              >
                <span>
                  <strong>{g.month}</strong> · {g.taxRate}%
                </span>
                <span>
                  Taxable {formatMoney(g.taxableMinor, ccy)} · Tax{" "}
                  <strong>{formatMoney(g.taxMinor, ccy)}</strong>
                </span>
              </div>
            ))
          ) : (
            <p className="muted" style={{ margin: 0 }}>
              No taxed sales yet.
            </p>
          )}
        </div>
      )}

      {msg && (
        <p className="muted" role="status" style={{ margin: 0 }}>
          {msg}
        </p>
      )}
    </section>
  );
}
