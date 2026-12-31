import { useMemo, useState } from "react";
import { PackageCheck, Plus, RotateCcw } from "lucide-react";
import { formatMoney, todayISO, toMinor } from "../core/money.ts";
import {
  createPurchaseOrder,
  purchaseOrderReceivedMinor,
  purchaseOrderTotalMinor,
  recordPoDelivery,
  recordPoReturn,
} from "../core/purchaseOrders.ts";
import { isSupplierKind } from "../core/ledger.ts";
import type { LedgerBook, PurchaseOrder } from "../core/types.ts";

export function PurchaseOrdersSection({
  book,
  onSaveBook,
  staffMode = false,
}: {
  book: LedgerBook;
  onSaveBook: (next: LedgerBook) => Promise<void>;
  staffMode?: boolean;
}) {
  const ccy = book.profile.currency;
  const suppliers = useMemo(
    () => book.parties.filter((p) => isSupplierKind(p.kind)),
    [book.parties],
  );
  const [creating, setCreating] = useState(false);
  const [supplierName, setSupplierName] = useState("");
  const [supplierId, setSupplierId] = useState("");
  const [expectedDate, setExpectedDate] = useState("");
  const [lineProductId, setLineProductId] = useState("");
  const [lineQty, setLineQty] = useState("1");
  const [lineCost, setLineCost] = useState("0");
  const [error, setError] = useState("");
  const [activePo, setActivePo] = useState<string>("");
  const [actionMode, setActionMode] = useState<"deliver" | "return" | null>(null);
  const [qtyMap, setQtyMap] = useState<Record<string, string>>({});

  const orders = book.purchaseOrders || [];

  const handleCreate = async () => {
    setError("");
    const prod = book.products.find((p) => p.id === lineProductId);
    if (!prod) {
      setError("Select a product or variant.");
      return;
    }
    const qty = Math.floor(Number(lineQty));
    const costMinor = toMinor(Number(lineCost || 0));
    try {
      const next = createPurchaseOrder(book, {
        supplierId: supplierId || undefined,
        supplierName: supplierName.trim() || "Supplier",
        date: todayISO(),
        expectedDate: expectedDate || undefined,
        lines: [{ productId: prod.id, orderedQty: qty, unitCostMinor: costMinor }],
      });
      await onSaveBook(next);
      setCreating(false);
      setSupplierName("");
      setSupplierId("");
      setExpectedDate("");
      setLineQty("1");
      setLineCost("0");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not create purchase order.");
    }
  };

  const handleDeliveryOrReturn = async (po: PurchaseOrder) => {
    setError("");
    const items = po.lines
      .map((l) => ({ lineId: l.id, qty: Math.floor(Number(qtyMap[l.id] || 0)) }))
      .filter((it) => it.qty > 0);
    if (!items.length) {
      setError("Enter at least one quantity.");
      return;
    }
    try {
      const next =
        actionMode === "deliver"
          ? recordPoDelivery(book, po.id, {
              date: todayISO(),
              items,
              idempotencyKey: `${po.id}-${Date.now()}-${items.map((i) => `${i.lineId}:${i.qty}`).join(",")}`,
            })
          : recordPoReturn(book, po.id, {
              date: todayISO(),
              items,
            });
      await onSaveBook(next);
      setActionMode(null);
      setActivePo("");
      setQtyMap({});
    } catch (e) {
      setError(e instanceof Error ? e.message : "Action failed.");
    }
  };

  return (
    <div className="stack" style={{ gap: 12 }}>
      <div className="between" style={{ flexWrap: "wrap", gap: 8 }}>
        <div>
          <h3 style={{ margin: 0 }}>Purchase orders</h3>
          <small className="muted">
            Track partial deliveries and purchase returns without double-posting stock.
          </small>
        </div>
        {!staffMode && (
          <button
            type="button"
            className="btn btn-sm btn-primary"
            onClick={() => {
              setError("");
              setCreating((v) => !v);
            }}
          >
            <Plus size={14} />
            {creating ? "Close" : "New PO"}
          </button>
        )}
      </div>

      {creating && (
        <section className="surface stack" style={{ gap: 10 }}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 8 }}>
            <label className="stack" style={{ gap: 4 }}>
              <small className="muted">Supplier</small>
              <select
                className="input"
                value={supplierId}
                onChange={(e) => {
                  const id = e.target.value;
                  setSupplierId(id);
                  const found = suppliers.find((s) => s.id === id);
                  if (found) setSupplierName(found.name);
                }}
              >
                <option value="">Select or type below</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </label>
            <label className="stack" style={{ gap: 4 }}>
              <small className="muted">Supplier name</small>
              <input
                className="input"
                placeholder="Supplier name"
                value={supplierName}
                onChange={(e) => setSupplierName(e.target.value)}
              />
            </label>
            <label className="stack" style={{ gap: 4 }}>
              <small className="muted">Expected delivery</small>
              <input
                className="input"
                type="date"
                value={expectedDate}
                onChange={(e) => setExpectedDate(e.target.value)}
              />
            </label>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr 1fr", gap: 8 }}>
            <label className="stack" style={{ gap: 4 }}>
              <small className="muted">Item / Variant</small>
              <select
                className="input"
                value={lineProductId}
                onChange={(e) => {
                  const pid = e.target.value;
                  setLineProductId(pid);
                  const prod = book.products.find((p) => p.id === pid);
                  if (prod && !staffMode) {
                    setLineCost((prod.costMinor / 100).toFixed(2));
                  }
                }}
              >
                <option value="">Choose item...</option>
                {book.products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}{p.variant ? ` · ${p.variant}` : ""}
                  </option>
                ))}
              </select>
            </label>
            <label className="stack" style={{ gap: 4 }}>
              <small className="muted">Qty</small>
              <input
                className="input"
                type="number"
                min="1"
                value={lineQty}
                onChange={(e) => setLineQty(e.target.value)}
              />
            </label>
            <label className="stack" style={{ gap: 4 }}>
              <small className="muted">Unit cost</small>
              <input
                className="input"
                type="number"
                step="0.01"
                min="0"
                value={lineCost}
                onChange={(e) => setLineCost(e.target.value)}
              />
            </label>
          </div>
          {error && <div style={{ color: "var(--red)", fontSize: 12.5 }}>{error}</div>}
          <div className="strip" style={{ gap: 8 }}>
            <button type="button" className="btn btn-sm btn-primary" onClick={handleCreate}>
              Create PO
            </button>
          </div>
        </section>
      )}

      {orders.length === 0 ? (
        <section className="surface" style={{ textAlign: "center", padding: "28px 18px" }}>
          <div style={{ fontWeight: 600, marginBottom: 4 }}>No purchase orders yet</div>
          <small className="muted">
            Create a PO to record partial deliveries and supplier returns cleanly.
          </small>
        </section>
      ) : (
        <div className="stack" style={{ gap: 10 }}>
          {orders.map((po) => {
            const totalMinor = purchaseOrderTotalMinor(po);
            const receivedMinor = purchaseOrderReceivedMinor(po);
            const isActive = activePo === po.id && actionMode !== null;
            return (
              <section key={po.id} className="surface stack" style={{ gap: 10 }}>
                <div className="between" style={{ flexWrap: "wrap", gap: 8 }}>
                  <div>
                    <div className="strip" style={{ gap: 8 }}>
                      <strong>{po.number} · {po.supplierName}</strong>
                      <span
                        className={`badge ${
                          po.status === "Received"
                            ? "good"
                            : po.status === "Partial"
                              ? "warn"
                              : "accent"
                        }`}
                      >
                        {po.status}
                      </span>
                    </div>
                    <small className="muted">
                      Ordered {po.date}
                      {po.expectedDate ? ` · Due ${po.expectedDate}` : ""}
                      {!staffMode ? ` · Total ${formatMoney(totalMinor, ccy)} · Net received ${formatMoney(receivedMinor, ccy)}` : ""}
                    </small>
                  </div>
                  {!staffMode && po.status !== "Cancelled" && (
                    <div className="strip" style={{ gap: 6 }}>
                      {po.lines.some((l) => l.receivedQty < l.orderedQty) && (
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          onClick={() => {
                            setActivePo(po.id);
                            setActionMode("deliver");
                            setQtyMap({});
                            setError("");
                          }}
                        >
                          <PackageCheck size={14} />
                          Receive
                        </button>
                      )}
                      {po.lines.some((l) => l.receivedQty > l.returnedQty) && (
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => {
                            setActivePo(po.id);
                            setActionMode("return");
                            setQtyMap({});
                            setError("");
                          }}
                        >
                          <RotateCcw size={14} />
                          Return
                        </button>
                      )}
                    </div>
                  )}
                </div>

                <div className="stack" style={{ gap: 4 }}>
                  {po.lines.map((l) => {
                    const remaining = Math.max(0, l.orderedQty - l.receivedQty);
                    const returnable = Math.max(0, l.receivedQty - l.returnedQty);
                    return (
                      <div key={l.id} className="between" style={{ fontSize: 13, gap: 8 }}>
                        <span>
                          {l.productName}{l.variant ? ` · ${l.variant}` : ""}
                        </span>
                        <span className="muted">
                          Ord {l.orderedQty} · Rec {l.receivedQty}
                          {l.returnedQty ? ` · Ret ${l.returnedQty}` : ""} · Rem {remaining}
                        </span>
                        {isActive && (
                          <input
                            type="number"
                            min="0"
                            max={actionMode === "deliver" ? remaining : returnable}
                            placeholder="0"
                            className="input"
                            style={{ width: 72, height: 32, minHeight: 32, fontSize: 12.5 }}
                            value={qtyMap[l.id] || ""}
                            onChange={(e) =>
                              setQtyMap((prev) => ({ ...prev, [l.id]: e.target.value }))
                            }
                          />
                        )}
                      </div>
                    );
                  })}
                </div>

                {isActive && (
                  <div className="strip" style={{ gap: 8 }}>
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      onClick={() => handleDeliveryOrReturn(po)}
                    >
                      {actionMode === "deliver" ? "Confirm delivery" : "Confirm return"}
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      onClick={() => {
                        setActionMode(null);
                        setActivePo("");
                      }}
                    >
                      Cancel
                    </button>
                    {error && <small style={{ color: "var(--red)" }}>{error}</small>}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
