import { useEffect, useMemo, useState } from "react";
import { MessageCircle, Share2 } from "lucide-react";
import { formatMoney } from "../core/money.ts";
import { buildPaymentReminderUrl } from "../core/reports.ts";
import {
  buildPaymentReminderMessage,
  buildUpiPaymentUri,
  generateUpiQrDataUrl,
  isCurrencyUpiCompatible,
  isValidUpiId,
} from "../core/upi.ts";
import type { BusinessProfile } from "../core/types.ts";
import { Sheet } from "./UI.tsx";

export function ReminderSheet({
  customerName,
  phone: initialPhone,
  dueMinor,
  invoiceNumbers,
  businessName,
  currency,
  profile,
  invoiceDate,
  dueDate,
  onClose,
}: {
  customerName: string;
  phone?: string;
  dueMinor: number;
  invoiceNumbers: string[];
  businessName: string;
  currency: string;
  profile?: BusinessProfile;
  invoiceDate?: string;
  dueDate?: string;
  onClose: () => void;
}) {
  const upiUri = useMemo(() => {
    if (!profile || profile.upiQrEnabled === false) return null;
    if (!isCurrencyUpiCompatible(currency)) return null;
    if (!isValidUpiId(profile.upiId)) return null;
    return buildUpiPaymentUri({
      upiId: profile.upiId!.trim(),
      payeeName: profile.upiPayeeName?.trim() || businessName,
      amountMinor: dueMinor,
      invoiceRef: `Invoice #${invoiceNumbers.join(", ")}`,
    });
  }, [profile, currency, businessName, dueMinor, invoiceNumbers]);

  const [qrDataUrl, setQrDataUrl] = useState("");
  useEffect(() => {
    if (!upiUri) {
      setQrDataUrl("");
      return;
    }
    let cancelled = false;
    void generateUpiQrDataUrl(upiUri)
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl("");
      });
    return () => {
      cancelled = true;
    };
  }, [upiUri]);

  const defaultMsg = useMemo(
    () =>
      buildPaymentReminderMessage({
        businessName,
        customerName,
        invoiceNumbers,
        amountFormatted: formatMoney(dueMinor, currency),
        invoiceDate,
        dueDate,
        profile,
        hasQrAttached: Boolean(upiUri),
      }),
    [businessName, customerName, invoiceNumbers, dueMinor, currency, invoiceDate, dueDate, profile, upiUri],
  );

  const [phone, setPhone] = useState(initialPhone || "");
  const [message, setMessage] = useState(defaultMsg);
  const [error, setError] = useState("");

  useEffect(() => {
    setMessage(defaultMsg);
  }, [defaultMsg]);

  function handleSend() {
    setError("");
    if (!phone.trim()) {
      setError("Enter a phone number to open WhatsApp.");
      return;
    }
    try {
      const url = buildPaymentReminderUrl(phone.trim(), currency, message.trim());
      window.open(url, "_blank", "noopener,noreferrer");
      onClose();
    } catch (e) {
      setError((e as Error).message || "Enter a valid phone number.");
    }
  }

  async function handleShareWithQr() {
    setError("");
    if (!qrDataUrl || typeof navigator === "undefined" || !navigator.share) {
      handleSend();
      return;
    }
    try {
      const res = await fetch(qrDataUrl);
      const blob = await res.blob();
      const file = new File([blob], `upi-${invoiceNumbers[0] || "invoice"}.png`, {
        type: "image/png",
      });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({
          files: [file],
          text: message.trim(),
        });
        onClose();
        return;
      }
    } catch (e) {
      if ((e as Error)?.name === "AbortError") return;
    }
    handleSend();
  }

  return (
    <Sheet title="Send payment reminder" onClose={onClose}>
      <div className="stack" style={{ gap: 12 }}>
        <div className="surface-subtle between" style={{ padding: "10px 12px", borderRadius: 12 }}>
          <small className="muted">Pending amount</small>
          <strong style={{ color: "var(--red)", fontVariantNumeric: "tabular-nums" }}>
            {formatMoney(dueMinor, currency)}
          </strong>
        </div>

        {qrDataUrl && (
          <div
            className="stack"
            style={{
              alignItems: "center",
              textAlign: "center",
              gap: 6,
              padding: "12px",
              borderRadius: 12,
              background: "var(--subtle)",
            }}
          >
            <img
              src={qrDataUrl}
              alt={`UPI QR for ${formatMoney(dueMinor, currency)}`}
              width={132}
              height={132}
              style={{ borderRadius: 8, background: "#fff", padding: 6 }}
            />
            <small className="muted" style={{ fontSize: 11.5 }}>
              UPI QR pre-filled for {formatMoney(dueMinor, currency)}
              {profile?.upiId ? ` · ${profile.upiId}` : ""}
            </small>
          </div>
        )}

        <label className="stack" style={{ gap: 6 }}>
          <small className="muted">Customer phone (WhatsApp)</small>
          <input
            type="tel"
            className="input"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="Enter phone number"
            autoFocus={!initialPhone}
          />
        </label>

        <label className="stack" style={{ gap: 6 }}>
          <small className="muted">Message (editable before sending)</small>
          <textarea
            className="input"
            rows={7}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            style={{ minHeight: 120, resize: "vertical", fontSize: 13 }}
          />
        </label>

        {error && (
          <small role="alert" style={{ color: "var(--red)" }}>
            {error}
          </small>
        )}

        <div className="strip" style={{ justifyContent: "flex-end", gap: 8, flexWrap: "wrap" }}>
          <button type="button" className="btn btn-sm" onClick={onClose}>
            Cancel
          </button>
          {qrDataUrl && typeof navigator !== "undefined" && "share" in navigator && (
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => void handleShareWithQr()}
            >
              <Share2 size={14} />
              Share QR + text
            </button>
          )}
          <button
            type="button"
            className="btn btn-sm btn-accent"
            onClick={handleSend}
          >
            <MessageCircle size={14} />
            Open WhatsApp
          </button>
        </div>
        <small className="muted" style={{ fontSize: 11.5 }}>
          Opens WhatsApp with this message pre-filled. You review and tap Send.
        </small>
      </div>
    </Sheet>
  );
}
