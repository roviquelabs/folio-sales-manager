import { useEffect, useState, type FormEvent } from "react";
import {
  Check,
  CheckCircle2,
  CreditCard,
  KeyRound,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import { APP_ORG } from "../core/appMeta.ts";
import { launchCashfreeCheckout } from "../core/cashfreeSdk.ts";
import {
  SUBSCRIPTION_PLANS,
  loadPendingCashfreeOrder,
  verifyAndActivateCode,
  verifyCashfreeOrderReturn,
  type PaidPlanId,
  type SubscriptionRecord,
  type SubscriptionStatus,
} from "../core/subscription.ts";
import { BrandWordmark } from "./UI.tsx";

const SAAS_BENEFITS = [
  "Unlimited sales, channel orders & supplier ledgers",
  "Direct Google Drive sync across Web, Android & Windows",
  "Custom branded PDF invoices & 1-tap WhatsApp billing",
  "Automated SKU generator, 7-day Trash recovery & PIN lock",
];

export function SubscriptionModal({
  record,
  status,
  defaultEmail,
  defaultPhone,
  businessName,
  onActivated,
  onClose,
}: {
  record: SubscriptionRecord;
  status: SubscriptionStatus;
  defaultEmail?: string;
  defaultPhone?: string;
  businessName: string;
  onActivated: (next: SubscriptionRecord) => void;
  onClose: () => void;
}) {
  const [selectedPlan, setSelectedPlan] = useState<PaidPlanId>(
    record.plan === "1m" ? "1m" : "1y",
  );
  const [email, setEmail] = useState(defaultEmail || "");
  const [phone, setPhone] = useState(defaultPhone || "");
  const [paying, setPaying] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [showVoucher, setShowVoucher] = useState(false);
  const [code, setCode] = useState("");
  const [err, setErr] = useState("");
  const [okMsg, setOkMsg] = useState("");
  const pendingOrder = loadPendingCashfreeOrder();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const activePlan = SUBSCRIPTION_PLANS[selectedPlan];

  async function handleStartCashfree() {
    setErr("");
    setOkMsg("");
    setPaying(true);
    try {
      await launchCashfreeCheckout({
        plan: selectedPlan,
        email,
        phone,
        name: businessName,
      });
    } catch (ex) {
      setErr((ex as Error).message || "Could not launch Cashfree checkout.");
    } finally {
      setPaying(false);
    }
  }

  async function handleVerifyPending() {
    if (!pendingOrder) return;
    setErr("");
    setOkMsg("");
    setVerifying(true);
    try {
      const updated = await verifyCashfreeOrderReturn({
        orderId: pendingOrder.orderId,
        plan: pendingOrder.plan,
        record,
        email: email || pendingOrder.email,
      });
      if (updated) {
        onActivated(updated);
        onClose();
      } else {
        setErr("Payment is still pending or not confirmed yet. Retry in a moment.");
      }
    } catch (ex) {
      setErr((ex as Error).message || "Could not verify Cashfree payment.");
    } finally {
      setVerifying(false);
    }
  }

  async function handleRedeemCode(e: FormEvent) {
    e.preventDefault();
    setErr("");
    setOkMsg("");
    if (!code.trim()) {
      setErr("Enter an activation code.");
      return;
    }
    setVerifying(true);
    try {
      const next = await verifyAndActivateCode({
        code,
        record,
        email: defaultEmail || email || undefined,
      });
      setOkMsg(`Unlocked ${SUBSCRIPTION_PLANS[next.plan as PaidPlanId].label}!`);
      onActivated(next);
      onClose();
    } catch (ex) {
      setErr((ex as Error).message || "Invalid activation code.");
    } finally {
      setVerifying(false);
    }
  }

  return (
    <div
      className="tour-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section
        className="tour-card"
        style={{ maxWidth: 520 }}
        role="dialog"
        aria-modal="true"
        aria-label="Folio Pro Subscription Plans"
      >
        <div className="between" style={{ alignItems: "center", gap: 10 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <BrandWordmark height={30} />
            <span className="badge accent">
              <Sparkles size={11} />
              Pro SaaS
            </span>
          </div>
          <button
            type="button"
            className="btn btn-icon btn-ghost"
            aria-label="Close plans"
            onClick={onClose}
          >
            <X size={18} />
          </button>
        </div>

        <div className="stack" style={{ gap: 6 }}>
          <div className="between" style={{ flexWrap: "wrap", gap: 8 }}>
            <h2 style={{ margin: 0, fontSize: 22, letterSpacing: "-0.03em" }}>
              Upgrade your workspace
            </h2>
            <span
              className={`badge ${
                status.state === "active-paid" ||
                status.state === "active-lifetime"
                  ? "good"
                  : status.state === "active-trial"
                    ? "accent"
                    : "bad"
              }`}
            >
              {status.label}
            </span>
          </div>
          <p className="muted" style={{ margin: 0, lineHeight: 1.5 }}>
            Start with 7 days free, then pick a simple plan. Instant automated unlock via Cashfree—zero waiting.
          </p>
        </div>

        <div className="saas-benefits">
          {SAAS_BENEFITS.map((item) => (
            <div key={item} className="saas-benefit-row">
              <span className="saas-check">
                <Check size={12} />
              </span>
              <span>{item}</span>
            </div>
          ))}
        </div>

        <div className="plan-grid" role="radiogroup" aria-label="Choose SaaS plan">
          {(["1m", "1y"] as const).map((planId) => {
            const p = SUBSCRIPTION_PLANS[planId];
            const active = selectedPlan === planId;
            return (
              <button
                key={planId}
                type="button"
                role="radio"
                aria-checked={active}
                className={`plan-card ${active ? "selected" : ""}`}
                onClick={() => setSelectedPlan(planId)}
              >
                <div className="between" style={{ width: "100%", gap: 6 }}>
                  <strong style={{ fontSize: 14 }}>{p.label}</strong>
                  {p.savingsBadge && (
                    <span className="badge good" style={{ fontSize: 10.5 }}>
                      <Sparkles size={10} />
                      {p.savingsBadge}
                    </span>
                  )}
                </div>
                <div style={{ fontSize: 25, fontWeight: 700, letterSpacing: "-0.035em" }}>
                  ₹{p.priceInr.toLocaleString("en-IN")}
                </div>
                <small className="muted" style={{ fontSize: 11.5 }}>
                  {p.subtitle}
                </small>
              </button>
            );
          })}
        </div>

        <div className="form-grid" style={{ gap: 10 }}>
          <label className="field">
            Receipt email
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="owner@business.com"
            />
          </label>
          <label className="field">
            Mobile (for UPI / receipt)
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+91 98765 43210"
            />
          </label>
        </div>

        {pendingOrder && (
          <div className="info-banner" style={{ margin: 0 }}>
            <span>
              Pending Cashfree order <code>{pendingOrder.orderId}</code>
            </span>
            <button
              type="button"
              className="btn btn-sm btn-accent"
              disabled={verifying}
              onClick={() => void handleVerifyPending()}
            >
              <RefreshCw size={13} className={verifying ? "spin" : undefined} />
              {verifying ? "Checking…" : "Verify payment"}
            </button>
          </div>
        )}

        {err && (
          <p className="alert-banner" role="alert" style={{ margin: 0 }}>
            {err}
          </p>
        )}
        {okMsg && (
          <p className="info-banner" role="status" style={{ margin: 0 }}>
            <CheckCircle2 size={14} />
            {okMsg}
          </p>
        )}

        <button
          type="button"
          className="btn btn-accent"
          style={{ width: "100%", minHeight: 48, justifyContent: "center", fontSize: 15 }}
          disabled={paying}
          onClick={() => void handleStartCashfree()}
        >
          <CreditCard size={17} />
          {paying
            ? "Opening Cashfree Gateway…"
            : `Continue to Cashfree · ₹${activePlan.priceInr.toLocaleString("en-IN")}`}
        </button>

        <div className="between" style={{ flexWrap: "wrap", gap: 8 }}>
          <small className="muted" style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 11.5 }}>
            <ShieldCheck size={13} />
            Secured by Cashfree · {APP_ORG}
          </small>
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            style={{ fontSize: 12 }}
            onClick={() => setShowVoucher((v) => !v)}
          >
            <KeyRound size={12} />
            {showVoucher ? "Hide voucher code" : "Have a voucher code?"}
          </button>
        </div>

        {showVoucher && (
          <form
            style={{ display: "flex", gap: 8, flexWrap: "wrap", paddingTop: 4 }}
            onSubmit={handleRedeemCode}
          >
            <input
              type="text"
              aria-label="Voucher or activation code"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="FOLIO.1Y...."
              style={{ flex: "1 1 180px", fontFamily: "ui-monospace, monospace", fontSize: 13 }}
            />
            <button type="submit" className="btn btn-primary" disabled={verifying}>
              Activate
            </button>
          </form>
        )}
      </section>
    </div>
  );
}
