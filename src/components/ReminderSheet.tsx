import { useState } from "react";
import { MessageCircle } from "lucide-react";
import { formatMoney } from "../core/money.ts";
import { buildPaymentReminderUrl } from "../core/reports.ts";
import { Sheet } from "./UI.tsx";

export function ReminderSheet({
  customerName,
  phone: initialPhone,
  dueMinor,
  invoiceNumbers,
  businessName,
  currency,
  onClose,
}: {
  customerName: string;
  phone?: string;
  dueMinor: number;
  invoiceNumbers: string[];
  businessName: string;
  currency: string;
  onClose: () => void;
}) {
  const defaultMsg = `Hi ${customerName}, ${formatMoney(dueMinor, currency)} is due for invoice ${invoiceNumbers.join(", ")}. Please pay. - ${businessName}`;
  const [phone, setPhone] = useState(initialPhone || "");
  const [message, setMessage] = useState(defaultMsg);
  const [error, setError] = useState("");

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

  return (
    <Sheet title="Send payment reminder" onClose={onClose}>
      <div className="stack" style={{ gap: 12 }}>
        <div className="surface-subtle between" style={{ padding: "10px 12px", borderRadius: 12 }}>
          <small className="muted">Pending amount</small>
          <strong style={{ color: "var(--red)" }}>{formatMoney(dueMinor, currency)}</strong>
        </div>

        <label className="stack" style={{ gap: 6 }}>
          <small className="muted">Customer phone (WhatsApp)</small>
          <input
            type="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="Enter phone number"
            autoFocus={!initialPhone}
          />
        </label>

        <label className="stack" style={{ gap: 6 }}>
          <small className="muted">Message (editable before sending)</small>
          <textarea
            rows={4}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
          />
        </label>

        {error && (
          <small role="alert" style={{ color: "var(--red)" }}>
            {error}
          </small>
        )}

        <div className="strip" style={{ justifyContent: "flex-end", gap: 8 }}>
          <button type="button" className="btn btn-sm" onClick={onClose}>
            Cancel
          </button>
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
