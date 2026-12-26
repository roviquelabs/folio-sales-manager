import { useMemo, useState } from "react";
import { Download, MessageCircle } from "lucide-react";
import { formatMoney, newId, todayISO, toMinor } from "../core/money.ts";
import {
  buildCsvExport,
  buildPaymentReminderUrl,
  computeDailyClosingExpected,
  computeDueReminders,
  computeGstSummary,
  computeProductPerformance,
  computeRepeatCustomers,
  defaultReminderMessage,
  type ExportKind,
} from "../core/reports.ts";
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
  const [draftMessages, setDraftMessages] = useState<Record<string, string>>({});
  const [exportKind, setExportKind] = useState<ExportKind>("sales");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState(todayISO());
  const [closingDate, setClosingDate] = useState(todayISO());
  const [countedCash, setCountedCash] = useState("");
  const [countedUpi, setCountedUpi] = useState("");
  const [closingNote, setClosingNote] = useState("");
  const [msg, setMsg] = useState("");

  const perf = useMemo(() => computeProductPerformance(book), [book]);
  const repeats = useMemo(() => computeRepeatCustomers(book), [book]);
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
        <div className="stack" style={{ gap: 12 }}>
          <div>
            <strong style={{ fontSize: 13.5 }}>Best &amp; slow sellers</strong>
            {perf.length ? (
              <div className="row-list" style={{ marginTop: 6 }}>
                {perf.slice(0, 6).map((row) => (
                  <div
                    key={row.productId}
                    className="between"
                    style={{ padding: "8px 0", borderTop: "1px solid var(--line)", gap: 8 }}
                  >
                    <div>
                      <strong style={{ fontSize: 13.5 }}>{row.productName}</strong>
                      <div className="muted" style={{ fontSize: 12 }}>
                        {row.qtySold} sold
                      </div>
                    </div>
                    {!staffMode && (
                      <strong style={{ color: row.profitMinor >= 0 ? "var(--green)" : "var(--red)" }}>
                        {formatMoney(row.profitMinor, ccy)}
                      </strong>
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

          <div style={{ paddingTop: 10, borderTop: "1px solid var(--line)" }}>
            <strong style={{ fontSize: 13.5 }}>Repeat customers</strong>
            {repeats.length ? (
              <div className="row-list" style={{ marginTop: 6 }}>
                {repeats.slice(0, 5).map((r) => (
                  <div
                    key={r.partyId}
                    className="between"
                    style={{ padding: "8px 0", borderTop: "1px solid var(--line)", gap: 8 }}
                  >
                    <span>
                      <strong>{r.name}</strong> · {r.orders} orders
                    </span>
                    <strong>{formatMoney(r.totalSpentMinor, ccy)}</strong>
                  </div>
                ))}
              </div>
            ) : (
              <p className="muted" style={{ margin: "6px 0 0" }}>
                No repeat customers yet.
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
