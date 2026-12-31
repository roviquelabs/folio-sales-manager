import { useEffect, useState } from "react";
import { Download, MessageCircle, Pencil, Printer, RotateCcw, Share2, Trash2 } from "lucide-react";
import { formatMoney, toMinor } from "../core/money.ts";
import { orderProfitMinor, type ReturnSaleOptions } from "../core/ledger.ts";
import { buildWhatsAppInvoiceUrl } from "../core/whatsapp.ts";
import { ReminderSheet } from "./ReminderSheet.tsx";
import { generateUpiQrDataUrl, getInvoiceUpiUri } from "../core/upi.ts";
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
  staffMode = false,
}: {
  profile: BusinessProfile;
  tx: Transaction;
  parties?: Party[];
  onSettle: (txId: string, amountMinor: number, account: Wallet) => Promise<void>;
  onConvertOrder: (tx: Transaction) => Promise<void>;
  onReturnSale: (txId: string, options?: ReturnSaleOptions) => Promise<void>;
  onEditTx?: (tx: Transaction) => void;
  onDeleteTx?: (txId: string) => Promise<void>;
  staffMode?: boolean;
}) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [returning, setReturning] = useState(false);
  const [returnMode, setReturnMode] = useState<"refund" | "credit">("refund");
  const [refundAccount, setRefundAccount] = useState<Wallet>(tx.account);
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
  const [showReminder, setShowReminder] = useState(false);
  const [upiQrUrl, setUpiQrUrl] = useState("");

  const dueMinor = Math.max(0, tx.totalMinor - tx.paidMinor);
  const profit = orderProfitMinor(tx);
  const upiUri = getInvoiceUpiUri(profile, tx);

  useEffect(() => {
    if (!upiUri) {
      setUpiQrUrl("");
      return;
    }
    let cancelled = false;
    void generateUpiQrDataUrl(upiUri)
      .then((url) => {
        if (!cancelled) setUpiQrUrl(url);
      })
      .catch(() => {
        if (!cancelled) setUpiQrUrl("");
      });
    return () => {
      cancelled = true;
    };
  }, [upiUri]);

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

      {!staffMode && tx.type === "Sale" && tx.status !== "Returned" && (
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
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => {
                setErr("");
                void import("../core/pdf.ts").then(async (m) => {
                  const res = await m.printInvoicePDF(
                    profile,
                    tx,
                    parties?.find((p) => p.id === tx.partyId),
                  );
                  if (res === "downloaded") {
                    setErr("Popup blocked — downloaded PDF instead.");
                  }
                });
              }}
            >
              <Printer size={14} />
              Print
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => {
                setErr("");
                void import("../core/pdf.ts").then(async (m) => {
                  const res = await m.shareInvoicePDF(
                    profile,
                    tx,
                    parties?.find((p) => p.id === tx.partyId),
                  );
                  if (res === "downloaded") {
                    setErr("PDF downloaded — attach it in WhatsApp or email to share.");
                  }
                });
              }}
            >
              <Share2 size={14} />
              Share PDF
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
            {tx.type === "Sale" && tx.status !== "Returned" && dueMinor > 0 && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setShowReminder(true)}
              >
                <MessageCircle size={14} />
                Send reminder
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
            {!staffMode && tx.type === "Sale" && tx.status !== "Returned" && (
              <button
                type="button"
                className="btn btn-sm btn-danger"
                disabled={busy}
                onClick={() => {
                  if (tx.paidMinor > 0) {
                    setReturnMode("refund");
                    setRefundAccount(tx.account);
                    setReturning((v) => !v);
                  } else {
                    void run(() => onReturnSale(tx.id));
                  }
                }}
              >
                <RotateCcw size={14} />
                Return &amp; restock
              </button>
            )}
          </div>

          {returning && tx.type === "Sale" && tx.status !== "Returned" && tx.paidMinor > 0 && (
            <div
              className="surface stack"
              style={{ padding: 14, borderRadius: 16, gap: 10 }}
            >
              <strong style={{ fontSize: 13.5 }}>
                What should happen to {formatMoney(tx.paidMinor, profile.currency)} paid?
              </strong>
              <div className="strip" role="radiogroup" aria-label="Return settlement option">
                <button
                  type="button"
                  role="radio"
                  aria-checked={returnMode === "refund"}
                  className={`btn btn-sm ${returnMode === "refund" ? "btn-primary" : ""}`}
                  style={{ minHeight: 44 }}
                  onClick={() => setReturnMode("refund")}
                >
                  Refund money
                </button>
                {tx.partyId ? (
                  <button
                    type="button"
                    role="radio"
                    aria-checked={returnMode === "credit"}
                    className={`btn btn-sm ${returnMode === "credit" ? "btn-primary" : ""}`}
                    style={{ minHeight: 44 }}
                    onClick={() => setReturnMode("credit")}
                  >
                    Keep as store credit
                  </button>
                ) : (
                  <small className="muted">Walk-in sales must be refunded</small>
                )}
              </div>
              {returnMode === "refund" && (
                <label className="field">
                  Refund from account
                  <select
                    value={refundAccount}
                    onChange={(e) => setRefundAccount(e.target.value as Wallet)}
                  >
                    {WALLETS.map((w) => (
                      <option key={w} value={w}>
                        {w}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <div className="strip">
                <button
                  type="button"
                  className="btn btn-sm btn-danger"
                  style={{ minHeight: 44 }}
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      await onReturnSale(tx.id, {
                        mode: returnMode,
                        account: returnMode === "refund" ? refundAccount : undefined,
                      });
                      setReturning(false);
                    })
                  }
                >
                  Confirm return
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  style={{ minHeight: 44 }}
                  disabled={busy}
                  onClick={() => setReturning(false)}
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {tx.status === "Returned" && tx.returnSettlement && (
            <div className="surface" style={{ padding: 12, borderRadius: 14, fontSize: 13 }}>
              {tx.returnSettlement.mode === "credit"
                ? `Kept ${formatMoney(tx.returnSettlement.amountMinor, profile.currency)} as store credit`
                : `Refunded ${formatMoney(tx.returnSettlement.amountMinor, profile.currency)} via ${tx.returnSettlement.account || tx.account}`}
            </div>
          )}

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
            {!staffMode && onDeleteTx && (confirmDelete ? (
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
      {upiQrUrl && dueMinor > 0 && (
        <div
          className="surface stack"
          style={{
            padding: "14px",
            borderRadius: 14,
            alignItems: "center",
            textAlign: "center",
            gap: 8,
            border: "1px solid var(--line-strong)",
          }}
        >
          <strong style={{ fontSize: 13.5 }}>Scan to pay via UPI</strong>
          <img
            src={upiQrUrl}
            alt={`UPI QR for ${formatMoney(dueMinor, profile.currency)}`}
            width={156}
            height={156}
            style={{ borderRadius: 10, background: "#fff", padding: 6 }}
          />
          <div className="stack" style={{ gap: 2 }}>
            <strong style={{ fontSize: 15 }}>
              {formatMoney(dueMinor, profile.currency)} due
            </strong>
            {profile.showUpiId !== false && profile.upiId && (
              <small className="muted">{profile.upiId}</small>
            )}
            <small className="muted">
              {profile.upiPayeeName?.trim() || profile.name}
            </small>
            {profile.paymentInstructions && (
              <small className="muted" style={{ fontSize: 11.5 }}>
                {profile.paymentInstructions}
              </small>
            )}
          </div>
          <small className="muted" style={{ fontSize: 11 }}>
            Scanning does not auto-mark paid. Record payment below after verifying receipt.
          </small>
          <small className="muted" style={{ fontSize: 10.5, opacity: 0.72 }}>
            Powered by Folio
          </small>
        </div>
      )}
      {profile.bankEnabled && (profile.bankAccountNumber || profile.bankIban || profile.bankName) && tx.type === "Sale" && (
        <div
          className="surface stack"
          style={{ padding: "12px 14px", borderRadius: 12, gap: 4, fontSize: 12.5 }}
        >
          <strong style={{ fontSize: 13 }}>Bank transfer details</strong>
          {profile.bankAccountHolder && <span className="muted">Holder: {profile.bankAccountHolder}</span>}
          {profile.bankName && <span className="muted">Bank: {profile.bankName}</span>}
          {profile.bankAccountNumber && (
            <span className="muted">
              A/C: {profile.bankAccountNumber}{profile.bankAccountType ? ` (${profile.bankAccountType})` : ""}
            </span>
          )}
          {profile.bankIfsc && <span className="muted">IFSC: {profile.bankIfsc}</span>}
          {profile.bankBranch && <span className="muted">Branch: {profile.bankBranch}</span>}
          {profile.bankIban && <span className="muted">IBAN: {profile.bankIban}</span>}
          {profile.bankSwift && <span className="muted">SWIFT/BIC: {profile.bankSwift}</span>}
          {profile.bankRoutingCode && <span className="muted">Routing/Sort: {profile.bankRoutingCode}</span>}
          {profile.bankAddress && <span className="muted">Address: {profile.bankAddress}</span>}
          {profile.paymentInstructions && (
            <small className="muted" style={{ marginTop: 2 }}>{profile.paymentInstructions}</small>
          )}
        </div>
      )}
      {tx.type === "Sale" && tx.status !== "Returned" && dueMinor <= 0 && (
        <div
          className="surface-subtle between"
          style={{ padding: "10px 14px", borderRadius: 12 }}
        >
          <span className="badge good">PAID IN FULL</span>
          <small className="muted">No payment due</small>
        </div>
      )}
      {showReminder && tx.type === "Sale" && tx.status !== "Returned" && dueMinor > 0 && (
        <ReminderSheet
          customerName={tx.partyName || "Customer"}
          phone={waPhone || tx.partyPhone}
          dueMinor={dueMinor}
          invoiceNumbers={[tx.number]}
          businessName={profile.name}
          currency={profile.currency}
          profile={profile}
          invoiceDate={tx.date}
          onClose={() => setShowReminder(false)}
        />
      )}
    </div>
  );
}
