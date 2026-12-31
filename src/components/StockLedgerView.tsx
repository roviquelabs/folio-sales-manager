import { useDeferredValue, useMemo, useState } from "react";
import { ArrowDownLeft, ArrowUpRight, Search, SlidersHorizontal } from "lucide-react";
import {
  buildStockMovements,
  type StockMovementKind,
} from "../core/stockLedger.ts";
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
import type { LedgerBook } from "../core/types.ts";
import { SortSelect, ViewToggle } from "./SortViewControls.tsx";

const KIND_LABELS: Record<StockMovementKind | "all", string> = {
  all: "All types",
  purchase: "Purchase in",
  purchase_return: "Purchase return",
  sale: "Sale out",
  return: "Sale return",
  opening: "Opening",
  adjustment: "Adjustment",
};

export function StockLedgerView({ book }: { book: LedgerBook }) {
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const [productId, setProductId] = useState("all");
  const [kind, setKind] = useState<StockMovementKind | "all">("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [sort, setSort] = useState<SortOptionId>(() =>
    loadSortPref("stockMovements.sort"),
  );
  const [view, setView] = useState<ViewMode>(() =>
    loadViewPref("stockMovements.view", "table", ["table", "list"]),
  );

  const movements = useMemo(() => buildStockMovements(book), [book]);

  const filtered = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    const list = movements.filter((m) => {
      if (productId !== "all" && m.productId !== productId) return false;
      if (kind !== "all" && m.kind !== kind) return false;
      if (dateFrom && m.date < dateFrom) return false;
      if (dateTo && m.date > dateTo) return false;
      if (!q) return true;
      return `${m.productName} ${m.variant || ""} ${m.sku || ""} ${m.reference} ${m.reason}`
        .toLowerCase()
        .includes(q);
    });

    return stableSort(list, (a, b) => {
      switch (sort) {
        case "oldest":
          return compareDate(a.date, b.date, false) || compareDate(a.timestamp, b.timestamp, false);
        case "name_asc":
          return compareText(a.productName, b.productName) || compareText(a.variant, b.variant);
        case "name_desc":
          return compareText(b.productName, a.productName) || compareText(b.variant, a.variant);
        case "change_desc":
          return compareNumber(Math.abs(a.qtyChange), Math.abs(b.qtyChange), true);
        case "change_asc":
          return compareNumber(Math.abs(a.qtyChange), Math.abs(b.qtyChange), false);
        case "newest":
        default:
          return compareDate(a.date, b.date, true) || compareDate(a.timestamp, b.timestamp, true);
      }
    });
  }, [movements, deferredQuery, productId, kind, dateFrom, dateTo, sort]);

  return (
    <div className="stack" style={{ gap: 12 }}>
      <div className="between" style={{ flexWrap: "wrap", gap: 8 }}>
        <div
          style={{
            position: "relative",
            flex: "1 1 200px",
            maxWidth: 320,
          }}
        >
          <Search
            size={14}
            style={{
              position: "absolute",
              left: 10,
              top: "50%",
              transform: "translateY(-50%)",
              color: "var(--muted)",
            }}
          />
          <input
            className="input"
            placeholder="Search item, SKU, ref..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            style={{ paddingLeft: 32, height: 36, minHeight: 36, fontSize: 13 }}
          />
        </div>
        <div className="strip" style={{ gap: 6, flexWrap: "wrap" }}>
          <select
            className="input"
            aria-label="Filter by product"
            value={productId}
            onChange={(e) => setProductId(e.target.value)}
            style={{ width: "auto", height: 36, minHeight: 36, fontSize: 12.5, padding: "0 10px" }}
          >
            <option value="all">All items</option>
            {book.products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}{p.variant ? ` · ${p.variant}` : ""}
              </option>
            ))}
          </select>
          <select
            className="input"
            aria-label="Filter by movement type"
            value={kind}
            onChange={(e) => setKind(e.target.value as StockMovementKind | "all")}
            style={{ width: "auto", height: 36, minHeight: 36, fontSize: 12.5, padding: "0 10px" }}
          >
            {Object.entries(KIND_LABELS).map(([k, lbl]) => (
              <option key={k} value={k}>
                {lbl}
              </option>
            ))}
          </select>
          <input
            type="date"
            className="input"
            aria-label="From date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            style={{ width: "auto", height: 36, minHeight: 36, fontSize: 12.5, padding: "0 8px" }}
          />
          <input
            type="date"
            className="input"
            aria-label="To date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            style={{ width: "auto", height: 36, minHeight: 36, fontSize: 12.5, padding: "0 8px" }}
          />
          <SortSelect
            sortKey="stockMovements.sort"
            value={sort}
            onChange={(next) => {
              setSort(next);
              saveSortPref("stockMovements.sort", next);
            }}
          />
          <ViewToggle
            modes={["table", "list"]}
            value={view}
            onChange={(next) => {
              setView(next);
              saveViewPref("stockMovements.view", next);
            }}
          />
        </div>
      </div>

      {filtered.length === 0 ? (
        <section className="surface" style={{ textAlign: "center", padding: "32px 18px" }}>
          <SlidersHorizontal size={22} className="muted" style={{ marginBottom: 8 }} />
          <div style={{ fontWeight: 600, marginBottom: 4 }}>No stock movements found</div>
          <small className="muted">
            Purchases, sales, returns, and manual adjustments appear here automatically.
          </small>
        </section>
      ) : view === "table" ? (
        <section
          className="surface responsive-table-wrap"
          data-no-page-swipe="true"
          style={{ padding: 0, overflowX: "auto" }}
        >
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
            <thead>
              <tr style={{ textAlign: "left", borderBottom: "1px solid var(--border)", color: "var(--muted)" }}>
                <th style={{ padding: "10px 12px" }}>Date</th>
                <th style={{ padding: "10px 12px" }}>Item &amp; Variant</th>
                <th style={{ padding: "10px 12px" }}>Type</th>
                <th style={{ padding: "10px 12px", textAlign: "right" }}>Prev</th>
                <th style={{ padding: "10px 12px", textAlign: "right" }}>Change</th>
                <th style={{ padding: "10px 12px", textAlign: "right" }}>New</th>
                <th style={{ padding: "10px 12px" }}>Ref</th>
                <th style={{ padding: "10px 12px" }}>User</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((m) => (
                <tr key={m.id} style={{ borderBottom: "1px solid var(--border)" }}>
                  <td style={{ padding: "10px 12px", whiteSpace: "nowrap" }}>{m.date}</td>
                  <td style={{ padding: "10px 12px" }}>
                    <strong>{m.productName}</strong>
                    {m.variant ? <small className="muted"> · {m.variant}</small> : null}
                    <div className="muted" style={{ fontSize: 11.5 }}>{m.reason}</div>
                  </td>
                  <td style={{ padding: "10px 12px", whiteSpace: "nowrap" }}>
                    <span className={`badge ${m.qtyChange >= 0 ? "good" : "warn"}`}>
                      {KIND_LABELS[m.kind]}
                    </span>
                  </td>
                  <td style={{ padding: "10px 12px", textAlign: "right" }}>{m.previousQty}</td>
                  <td
                    style={{
                      padding: "10px 12px",
                      textAlign: "right",
                      fontWeight: 700,
                      color: m.qtyChange >= 0 ? "var(--green)" : "var(--red)",
                    }}
                  >
                    {m.qtyChange >= 0 ? `+${m.qtyChange}` : m.qtyChange}
                  </td>
                  <td style={{ padding: "10px 12px", textAlign: "right", fontWeight: 600 }}>
                    {m.newQty}
                  </td>
                  <td style={{ padding: "10px 12px", whiteSpace: "nowrap" }}>{m.reference}</td>
                  <td style={{ padding: "10px 12px", whiteSpace: "nowrap", color: "var(--muted)" }}>
                    {m.recordedBy || "Not recorded"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : (
        <section className="surface stack" style={{ padding: 8, gap: 4 }}>
          {filtered.map((m) => (
            <div key={m.id} className="row-item" style={{ cursor: "default" }}>
              <span className="row-icon">
                {m.qtyChange >= 0 ? <ArrowDownLeft size={16} /> : <ArrowUpRight size={16} />}
              </span>
              <span style={{ flex: 1, minWidth: 0 }}>
                <strong style={{ fontSize: 13.5 }}>
                  {m.productName}
                  {m.variant ? ` · ${m.variant}` : ""}
                </strong>
                <div className="muted" style={{ fontSize: 12 }}>
                  {m.date} · {KIND_LABELS[m.kind]} · {m.reference} · {m.reason}
                </div>
                <div className="muted" style={{ fontSize: 11.5 }}>
                  {m.previousQty} → {m.newQty} · User: {m.recordedBy || "Not recorded"}
                </div>
              </span>
              <strong
                style={{
                  fontSize: 14,
                  color: m.qtyChange >= 0 ? "var(--green)" : "var(--red)",
                }}
              >
                {m.qtyChange >= 0 ? `+${m.qtyChange}` : m.qtyChange}
              </strong>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
