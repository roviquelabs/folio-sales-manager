import { useEffect, useState } from "react";
import { Building2, Check, ChevronDown, ChevronRight, CreditCard, Globe, QrCode, Sparkles } from "lucide-react";
import { isCurrencyUpiCompatible, isValidUpiId } from "../core/upi.ts";
import type { BusinessProfile, LedgerBook } from "../core/types.ts";

const COUNTRIES = [
  "India",
  "United States",
  "United Kingdom",
  "European Union",
  "United Arab Emirates",
  "Singapore",
  "Canada",
  "Australia",
  "Other",
];

export function PaymentDetailsSection({
  book,
  onSaveBook,
  staffMode = false,
  expanded: expandedProp,
  onToggle,
}: {
  book: LedgerBook;
  onSaveBook: (next: LedgerBook) => Promise<void>;
  staffMode?: boolean;
  expanded?: boolean;
  onToggle?: () => void;
}) {
  const p = book.profile;
  const [country, setCountry] = useState(
    p.country || (String(p.currency || "INR").toUpperCase() === "INR" ? "India" : "Other"),
  );
  const [upiQrEnabled, setUpiQrEnabled] = useState(Boolean(p.upiQrEnabled));
  const [upiId, setUpiId] = useState(p.upiId || "");
  const [upiPayeeName, setUpiPayeeName] = useState(p.upiPayeeName || p.name || "");
  const [showUpiId, setShowUpiId] = useState(p.showUpiId !== false);
  const [paymentInstructions, setPaymentInstructions] = useState(p.paymentInstructions || "");

  const [bankEnabled, setBankEnabled] = useState(Boolean(p.bankEnabled));
  const [bankAccountHolder, setBankAccountHolder] = useState(p.bankAccountHolder || p.name || "");
  const [bankName, setBankName] = useState(p.bankName || "");
  const [bankAccountNumber, setBankAccountNumber] = useState(p.bankAccountNumber || "");
  const [bankAccountType, setBankAccountType] = useState(p.bankAccountType || "");
  const [bankIfsc, setBankIfsc] = useState(p.bankIfsc || "");
  const [bankBranch, setBankBranch] = useState(p.bankBranch || "");
  const [bankSwift, setBankSwift] = useState(p.bankSwift || "");
  const [bankIban, setBankIban] = useState(p.bankIban || "");
  const [bankRoutingCode, setBankRoutingCode] = useState(p.bankRoutingCode || "");
  const [bankAddress, setBankAddress] = useState(p.bankAddress || "");

  const [thankYouEnabled, setThankYouEnabled] = useState(p.thankYouEnabled !== false);
  const [thankYouMessage, setThankYouMessage] = useState(
    p.thankYouMessage ||
      `Thank you for choosing ${p.name || "our business"}. We truly appreciate your business.`,
  );

  const [localExpanded, setLocalExpanded] = useState(false);
  const expanded = expandedProp ?? localExpanded;
  const toggleExpanded = () => {
    if (onToggle) onToggle();
    else setLocalExpanded((v) => !v);
  };
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  // Re-hydrate form fields when Drive sync pulls newer profile data or when switching business
  useEffect(() => {
    setCountry(p.country || (String(p.currency || "INR").toUpperCase() === "INR" ? "India" : "Other"));
    setUpiQrEnabled(Boolean(p.upiQrEnabled));
    setUpiId(p.upiId || "");
    setUpiPayeeName(p.upiPayeeName || p.name || "");
    setShowUpiId(p.showUpiId !== false);
    setPaymentInstructions(p.paymentInstructions || "");
    setBankEnabled(Boolean(p.bankEnabled));
    setBankAccountHolder(p.bankAccountHolder || p.name || "");
    setBankName(p.bankName || "");
    setBankAccountNumber(p.bankAccountNumber || "");
    setBankAccountType(p.bankAccountType || "");
    setBankIfsc(p.bankIfsc || "");
    setBankBranch(p.bankBranch || "");
    setBankSwift(p.bankSwift || "");
    setBankIban(p.bankIban || "");
    setBankRoutingCode(p.bankRoutingCode || "");
    setBankAddress(p.bankAddress || "");
    setThankYouEnabled(p.thankYouEnabled !== false);
    setThankYouMessage(
      p.thankYouMessage ||
        `Thank you for choosing ${p.name || "our business"}. We truly appreciate your business.`,
    );
  }, [
    book.id,
    p.updatedAt,
    p.country,
    p.currency,
    p.name,
    p.upiQrEnabled,
    p.upiId,
    p.upiPayeeName,
    p.showUpiId,
    p.paymentInstructions,
    p.bankEnabled,
    p.bankAccountHolder,
    p.bankName,
    p.bankAccountNumber,
    p.bankAccountType,
    p.bankIfsc,
    p.bankBranch,
    p.bankSwift,
    p.bankIban,
    p.bankRoutingCode,
    p.bankAddress,
    p.thankYouEnabled,
    p.thankYouMessage,
  ]);

  const isIndia = country === "India";
  const upiAllowed = isCurrencyUpiCompatible(p.currency);
  const upiInvalid = upiQrEnabled && upiId.trim().length > 0 && !isValidUpiId(upiId);

  const handleSave = async () => {
    setError("");
    setSaved(false);
    if (upiQrEnabled && upiAllowed && upiId.trim() && !isValidUpiId(upiId)) {
      setError("Please enter a valid UPI ID (example: yourbusiness@okaxis).");
      return;
    }
    setBusy(true);
    try {
      const updatedProfile: BusinessProfile = {
        ...p,
        country,
        upiQrEnabled: upiAllowed ? upiQrEnabled : false,
        upiId: upiId.trim() || undefined,
        upiPayeeName: upiPayeeName.trim() || undefined,
        showUpiId,
        paymentInstructions: paymentInstructions.trim() || undefined,
        bankEnabled,
        bankAccountHolder: bankAccountHolder.trim() || undefined,
        bankName: bankName.trim() || undefined,
        bankAccountNumber: bankAccountNumber.trim() || undefined,
        bankAccountType: bankAccountType.trim() || undefined,
        bankIfsc: bankIfsc.trim() || undefined,
        bankBranch: bankBranch.trim() || undefined,
        bankSwift: bankSwift.trim() || undefined,
        bankIban: bankIban.trim() || undefined,
        bankRoutingCode: bankRoutingCode.trim() || undefined,
        bankAddress: bankAddress.trim() || undefined,
        thankYouEnabled,
        thankYouMessage: thankYouMessage.trim() || undefined,
        updatedAt: new Date().toISOString(),
      };
      await onSaveBook({
        ...book,
        rev: book.rev + 1,
        updatedAt: updatedProfile.updatedAt,
        profile: updatedProfile,
      });
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save payment details.");
    } finally {
      setBusy(false);
    }
  };

  if (staffMode) return null;

  const effectiveThankYou =
    thankYouMessage.trim() ||
    `Thank you for choosing ${p.name || "our business"}. We truly appreciate your business.`;

  const summaryParts = [
    upiAllowed && upiQrEnabled && upiId.trim() ? "UPI on" : null,
    bankEnabled && (bankAccountNumber.trim() || bankIban.trim() || bankName.trim()) ? "Bank transfer on" : null,
  ].filter(Boolean);

  return (
    <section className="surface stack" id="payment-details-settings" style={{ gap: expanded ? 14 : 0 }}>
      <button
        type="button"
        aria-expanded={expanded}
        onClick={toggleExpanded}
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
          <span className="row-icon" style={{ background: "var(--accent-soft)", color: "var(--accent)", flexShrink: 0 }}>
            <CreditCard size={17} aria-hidden="true" />
          </span>
          <div style={{ minWidth: 0 }}>
            <h3 style={{ margin: 0, fontSize: 15.5 }}>Payment details</h3>
            <small className="muted">
              {summaryParts.length ? summaryParts.join(" · ") : "UPI, bank transfer & invoice thank-you note"}
            </small>
          </div>
        </div>
        <span className="strip" style={{ gap: 6, flexShrink: 0 }}>
          <span className="badge">{p.currency}</span>
          {expanded ? <ChevronDown size={16} className="muted" /> : <ChevronRight size={16} className="muted" />}
        </span>
      </button>

      {expanded && (
        <div className="stack" style={{ gap: 14, paddingTop: 10, borderTop: "1px solid var(--line)" }}>

      {/* Country / Region */}
      <label className="stack" style={{ gap: 4 }}>
        <small className="muted" style={{ display: "flex", alignItems: "center", gap: 5 }}>
          <Globe size={13} aria-hidden="true" /> Business country / region
        </small>
        <select
          className="input"
          value={country}
          onChange={(e) => setCountry(e.target.value)}
        >
          {COUNTRIES.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
      </label>

      {/* UPI Payments Block */}
      <div
        className="stack"
        style={{
          gap: 10,
          padding: 12,
          borderRadius: 12,
          border: "1px solid var(--border, var(--line))",
        }}
      >
        <div className="between" style={{ gap: 8 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <QrCode size={16} aria-hidden="true" />
            <strong style={{ fontSize: 14 }}>UPI payments (India · INR)</strong>
          </div>
          <input
            type="checkbox"
            aria-label="Enable UPI QR on invoices"
            checked={upiAllowed && upiQrEnabled}
            disabled={!upiAllowed}
            onChange={(e) => setUpiQrEnabled(e.target.checked)}
          />
        </div>
        {!upiAllowed && (
          <small className="muted">
            UPI QR codes are automatically disabled for {p.currency} invoices because UPI only supports INR.
          </small>
        )}
        {upiAllowed && upiQrEnabled && (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: 8 }}>
            <label className="stack" style={{ gap: 4 }}>
              <small className="muted">UPI ID</small>
              <input
                className="input"
                placeholder="name@bank"
                value={upiId}
                onChange={(e) => setUpiId(e.target.value)}
              />
              {upiInvalid && (
                <small style={{ color: "var(--red)" }}>Enter a valid UPI ID (e.g. shop@okaxis)</small>
              )}
            </label>
            <label className="stack" style={{ gap: 4 }}>
              <small className="muted">Payee name</small>
              <input
                className="input"
                placeholder={p.name || "Business name"}
                value={upiPayeeName}
                onChange={(e) => setUpiPayeeName(e.target.value)}
              />
            </label>
            <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
              <input
                type="checkbox"
                checked={showUpiId}
                onChange={(e) => setShowUpiId(e.target.checked)}
              />
              Show UPI ID text on invoice
            </label>
          </div>
        )}
      </div>

      {/* Bank Transfer Details Block */}
      <div
        className="stack"
        style={{
          gap: 10,
          padding: 12,
          borderRadius: 12,
          border: "1px solid var(--border, var(--line))",
        }}
      >
        <div className="between" style={{ gap: 8 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Building2 size={16} aria-hidden="true" />
            <strong style={{ fontSize: 14 }}>Bank transfer details</strong>
          </div>
          <input
            type="checkbox"
            aria-label="Enable bank transfer details on invoices"
            checked={bankEnabled}
            onChange={(e) => setBankEnabled(e.target.checked)}
          />
        </div>
        {bankEnabled && (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 8 }}>
            <label className="stack" style={{ gap: 4 }}>
              <small className="muted">Account holder name</small>
              <input className="input" value={bankAccountHolder} onChange={(e) => setBankAccountHolder(e.target.value)} />
            </label>
            <label className="stack" style={{ gap: 4 }}>
              <small className="muted">Bank name</small>
              <input className="input" value={bankName} onChange={(e) => setBankName(e.target.value)} />
            </label>
            <label className="stack" style={{ gap: 4 }}>
              <small className="muted">Account number</small>
              <input className="input" value={bankAccountNumber} onChange={(e) => setBankAccountNumber(e.target.value)} />
            </label>
            <label className="stack" style={{ gap: 4 }}>
              <small className="muted">Account type (optional)</small>
              <input className="input" placeholder="Current / Checking" value={bankAccountType} onChange={(e) => setBankAccountType(e.target.value)} />
            </label>
            {isIndia ? (
              <>
                <label className="stack" style={{ gap: 4 }}>
                  <small className="muted">IFSC code</small>
                  <input className="input" placeholder="SBIN0000123" value={bankIfsc} onChange={(e) => setBankIfsc(e.target.value)} />
                </label>
                <label className="stack" style={{ gap: 4 }}>
                  <small className="muted">Branch name (optional)</small>
                  <input className="input" value={bankBranch} onChange={(e) => setBankBranch(e.target.value)} />
                </label>
              </>
            ) : (
              <>
                <label className="stack" style={{ gap: 4 }}>
                  <small className="muted">IBAN (optional)</small>
                  <input className="input" value={bankIban} onChange={(e) => setBankIban(e.target.value)} />
                </label>
                <label className="stack" style={{ gap: 4 }}>
                  <small className="muted">SWIFT / BIC (optional)</small>
                  <input className="input" value={bankSwift} onChange={(e) => setBankSwift(e.target.value)} />
                </label>
                <label className="stack" style={{ gap: 4 }}>
                  <small className="muted">Routing / Sort code (optional)</small>
                  <input className="input" value={bankRoutingCode} onChange={(e) => setBankRoutingCode(e.target.value)} />
                </label>
              </>
            )}
            <label className="stack" style={{ gap: 4 }}>
              <small className="muted">Bank address (optional)</small>
              <input className="input" value={bankAddress} onChange={(e) => setBankAddress(e.target.value)} />
            </label>
          </div>
        )}
      </div>

      {/* Payment instructions */}
      <label className="stack" style={{ gap: 4 }}>
        <small className="muted">Payment instructions (optional)</small>
        <input
          className="input"
          placeholder="Example: Please mention the invoice number in payment remarks."
          value={paymentInstructions}
          onChange={(e) => setPaymentInstructions(e.target.value)}
        />
      </label>

      {/* Thank-You Note */}
      <div
        className="stack"
        style={{
          gap: 8,
          padding: 12,
          borderRadius: 12,
          border: "1px solid var(--border, var(--line))",
        }}
      >
        <div className="between" style={{ gap: 8 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Sparkles size={15} aria-hidden="true" />
            <strong style={{ fontSize: 14 }}>Invoice thank-you note</strong>
          </div>
          <input
            type="checkbox"
            aria-label="Show thank-you note on invoices"
            checked={thankYouEnabled}
            onChange={(e) => setThankYouEnabled(e.target.checked)}
          />
        </div>
        {thankYouEnabled && (
          <>
            <textarea
              className="input"
              rows={2}
              value={thankYouMessage}
              onChange={(e) => setThankYouMessage(e.target.value)}
              style={{ minHeight: 58, resize: "vertical" }}
            />
            <small className="muted" style={{ fontStyle: "italic" }}>
              Preview: “{effectiveThankYou}”
            </small>
          </>
        )}
      </div>

      {error && (
        <div style={{ color: "var(--red)", fontSize: 12.5 }} role="alert">
          {error}
        </div>
      )}

      <div className="strip" style={{ gap: 10 }}>
        <button
          type="button"
          className="btn btn-sm btn-primary"
          disabled={busy}
          onClick={handleSave}
        >
          {saved ? <Check size={14} /> : null}
          {saved ? "Saved" : busy ? "Saving…" : "Save payment details"}
        </button>
      </div>
        </div>
      )}
    </section>
  );
}
