import { useState } from "react";
import { Download, MessageCircle, Pencil, RotateCcw, Trash2 } from "lucide-react";
import { formatMoney, toMinor } from "../core/money.ts";
import { orderProfitMinor } from "../core/ledger.ts";
import { buildWhatsAppInvoiceUrl } from "../core/whatsapp.ts";
import {
  WALLETS,
  type BusinessProfile,
  type Party,
  type Transaction,
  type Wallet,
} from "../core/types.ts";

export function TxDetail({
  profile,
  tx,
  parties,
  onSettle,
  onConvertOrder,
  onReturnSale,
  onEditTx,
  onDeleteTx,
}: {
  profile: BusinessProfile;
  tx: Transaction;
  parties?: Party[];
  onSettle: (txId: string, amountMinor: number, account: Wallet) => Promise<void>;
  onConvertOrder: (tx: Transaction) => Promise<void>;
  onReturnSale: (txId: string) => Promise<void>;
  onEditTx?: (tx: Transaction) => void;
  onDeleteTx?: (txId: string) => Promise<void>;
}) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [settleAmt, setSettleAmt] = useState(() =>
    ((tx.totalMinor - tx.paidMinor) / 100).toFixed(2),
  );
  const [account, setAccount] = useState<Wallet>(tx.account);
  const [waPhone, setWaPhone] = useState(
    () =>
      tx.partyPhone ||
      parties?.find((p) => p.id === tx.partyId)?.phone ||
      "",
  );
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const dueMinor = Math.max(0, tx.totalMinor - tx.paidMinor);
  const profit = orderProfitMinor(tx);

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setErr("");
    try {
      await fn();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function openWhatsApp() {
    setErr("");
    try {
      const url = buildWhatsAppInvoiceUrl(profile, tx, waPhone);
      window.open(url, "_blank", "noopener,noreferrer");
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  return (
    <div className="stack">
      <div>
        <span className="muted">
          {tx.date} · {tx.number}
          {tx.partyName ? ` · ${tx.partyName}` : ""}
          {waPhone ? ` · ${waPhone}` : ""}
        </span>
        <h2
          style={{
            margin: "4px 0 6px",
            fontSize: 30,
            letterSpacing: "-0.03em",
          }}
        >
          {formatMoney(tx.totalMinor, profile.currency)}
        </h2>
        <div className="strip">
          <span
            className={`badge ${
              tx.status === "Paid"
                ? "good"
                : tx.status === "Returned"
                  ? "bad"
                  : tx.status === "Unbilled"
                    ? "accent"
                    : "warn"
            }`}
          >
            {tx.status}
          </span>
          {tx.channel && (
            <span className="badge">
              {tx.channel}
              {tx.orderRef ? ` #${tx.orderRef}` : ""}
            </span>
          )}
          <span className="badge">{tx.account}</span>
        </div>
      </div>

      {tx.type === "Sale" && tx.status !== "Returned" && (
        <div
          className="surface between"
          style={{ padding: 14, borderRadius: 16 }}
        >
          <span className="muted">Actual order profit</span>
          <strong style={{ color: profit >= 0 ? "var(--green)" : "var(--red)" }}>
            {formatMoney(profit, profile.currency)}
          </strong>
        </div>
      )}

      {tx.lines.length > 0 && (
        <div
          className="surface stack"
          style={{ padding: 14, borderRadius: 16, gap: 8 }}
        >
          {tx.lines.map((l, i) => (
            <div key={i} className="between" style={{ fontSize: 13.5 }}>
              <span>
                {l.productName} × {l.qty}
              </span>
              <strong>
                {formatMoney(
                  Math.max(
                    0,
                    Math.round(l.qty * l.unitPriceMinor) - l.discountMinor,
                  ),
                  profile.currency,
                )}
              </strong>
            </div>
          ))}
          {(tx.shippingChargedMinor > 0 ||
            tx.courierCostMinor > 0 ||
            tx.commissionMinor > 0 ||
            tx.packagingCostMinor > 0) && (
            <div
              className="stack"
              style={{
                gap: 6,
                paddingTop: 8,
                borderTop: "1px solid var(--line)",
                fontSize: 12.5,
              }}
            >
              {tx.shippingChargedMinor > 0 && (
                <div className="between">
                  <span className="muted">Shipping charged</span>
                  <span>
                    {formatMoney(tx.shippingChargedMinor, profile.currency)}
                  </span>
                </div>
              )}
              {tx.courierCostMinor > 0 && (
                <div className="between">
                  <span className="muted">Courier paid</span>
                  <span>
                    -{formatMoney(tx.courierCostMinor, profile.currency)}
                  </span>
                </div>
              )}
              {tx.commissionMinor > 0 && (
                <div className="between">
                  <span className="muted">Platform commission</span>
                  <span>
                    -{formatMoney(tx.commissionMinor, profile.currency)}
                  </span>
                </div>
              )}
              {tx.packagingCostMinor > 0 && (
                <div className="between">
                  <span className="muted">Packaging paid</span>
                  <span>
                    -{formatMoney(tx.packagingCostMinor, profile.currency)}
                  </span>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {tx.note && (
        <p className="muted" style={{ margin: 0 }}>
          Note: {tx.note}
        </p>
      )}

      {(tx.type === "Sale" || tx.type === "Order") && (
        <div className="stack" style={{ gap: 10 }}>
          <div className="strip">
            <button
              type="button"
              className="btn btn-sm"
              onClick={() =>
                void import("../core/pdf.ts").then((m) =>
                  m.downloadInvoicePDF(
                    profile,
                    tx,
                    parties?.find((p) => p.id === tx.partyId),
                  ),
                )
              }
            >
              <Download size={14} />
              Invoice PDF
            </button>
            {waPhone.trim() && (
              <button
                type="button"
                className="btn btn-sm"
                style={{
                  background: "#25D366",
                  color: "#fff",
                  borderColor: "transparent",
                }}
                onClick={openWhatsApp}
              >
                <MessageCircle size={14} />
                Send to WhatsApp
              </button>
            )}
            {tx.type === "Order" && tx.status === "Unbilled" && (
              <button
                type="button"
                className="btn btn-sm btn-accent"
                disabled={busy}
                onClick={() => run(() => onConvertOrder(tx))}
              >
                Convert to invoice
              </button>
            )}
            {tx.type === "Sale" && tx.status !== "Returned" && (
              <button
                type="button"
                className="btn btn-sm btn-danger"
                disabled={busy}
                onClick={() => run(() => onReturnSale(tx.id))}
              >
                <RotateCcw size={14} />
                Return &amp; restock
              </button>
            )}
          </div>

          {!tx.partyPhone && (
            <div
              className="between"
              style={{
                gap: 8,
                padding: "10px 12px",
                borderRadius: 14,
                background: "var(--bg)",
                border: "1px solid var(--line)",
              }}
            >
              <input
                type="tel"
                aria-label="WhatsApp phone number"
                placeholder="Enter customer WhatsApp # to send"
                value={waPhone}
                onChange={(e) => setWaPhone(e.target.value)}
                style={{ flex: 1, minHeight: 36 }}
              />
              {!waPhone.trim() ? null : (
                <small className="muted">Ready</small>
              )}
            </div>
          )}
        </div>
      )}

      {dueMinor > 0 && tx.type !== "Order" && tx.status !== "Returned" && (
        <div
          className="surface stack"
          style={{ padding: 14, borderRadius: 16 }}
        >
          <strong style={{ fontSize: 13.5 }}>
            Settle remaining balance ({formatMoney(dueMinor, profile.currency)})
          </strong>
          <div className="form-grid">
            <label className="field">
              Amount
              <input
                type="number"
                step="0.01"
                min="0.01"
                value={settleAmt}
                onChange={(e) => setSettleAmt(e.target.value)}
              />
            </label>
            <label className="field">
              Account
              <select
                value={account}
                onChange={(e) => setAccount(e.target.value as Wallet)}
              >
                {WALLETS.map((w) => (
                  <option key={w} value={w}>
                    {w}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={busy}
            onClick={() =>
              run(() => onSettle(tx.id, toMinor(settleAmt), account))
            }
          >
            Record payment
          </button>
        </div>
      )}

      {err && (
        <p className="alert-banner" role="alert" style={{ margin: 0 }}>
          {err}
        </p>
      )}

      {(onEditTx || onDeleteTx) && (
        <div
          className="between"
          style={{
            paddingTop: 12,
            borderTop: "1px solid var(--line)",
            flexWrap: "wrap",
          }}
        >
          <div className="strip">
            {onEditTx && tx.type !== "Payment" && (
              <button
                type="button"
                className="btn btn-sm"
                disabled={busy}
                onClick={() => onEditTx(tx)}
              >
                <Pencil size={14} />
                Edit {tx.type.toLowerCase()}
              </button>
            )}
            {onDeleteTx && (confirmDelete ? (
              <div className="strip">
                <button
                  type="button"
                  className="btn btn-sm btn-danger"
                  disabled={busy}
                  onClick={() => run(() => onDeleteTx(tx.id))}
                >
                  <Trash2 size={14} />
                  Confirm move to Trash
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  disabled={busy}
                  onClick={() => setConfirmDelete(false)}
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                style={{ color: "var(--red)" }}
                disabled={busy}
                onClick={() => setConfirmDelete(true)}
              >
                <Trash2 size={14} />
                Delete {tx.type.toLowerCase()}
              </button>
            ))}
          </div>
          <small className="muted">Recoverable in Trash for 7 days</small>
        </div>
      )}
    </div>
  );
}
