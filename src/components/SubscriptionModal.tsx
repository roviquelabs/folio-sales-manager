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
import { launchDodoCheckout } from "../core/dodo.ts";
import {
  SUBSCRIPTION_PLANS,
  loadPendingDodoOrder,
  verifyAndActivateCode,
  verifyDodoPaymentReturn,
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
  onCancelSubscription,
  onClose,
}: {
  record: SubscriptionRecord;
  status: SubscriptionStatus;
  defaultEmail?: string;
  defaultPhone?: string;
  businessName: string;
  onActivated: (next: SubscriptionRecord) => void;
  onCancelSubscription?: () => Promise<
    { ok: true; record: SubscriptionRecord } | { ok: false; error: string }
  >;
  onClose: () => void;
}) {
  const isPaidActive = status.state === "active-paid";
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [cancelling, setCancelling] = useState(false);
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
  const pendingOrder = loadPendingDodoOrder();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const activePlan = SUBSCRIPTION_PLANS[selectedPlan];

  async function handleStartDodo() {
    setErr("");
    setOkMsg("");
    setPaying(true);
    try {
      await launchDodoCheckout({
        plan: selectedPlan,
        email,
        name: businessName,
      });
    } catch (ex) {
      setErr((ex as Error).message || "Could not launch Dodo Payments checkout.");
    } finally {
      setPaying(false);
    }
  }

  async function handleVerifyPending() {
    if (!pendingOrder?.paymentId) return;
    setErr("");
    setOkMsg("");
    setVerifying(true);
    try {
      const updated = await verifyDodoPaymentReturn({
        paymentId: pendingOrder.paymentId,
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
      setErr((ex as Error).message || "Could not verify Dodo payment.");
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
              {isPaidActive ? "Manage your Pro plan" : "Upgrade your workspace"}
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
            {isPaidActive
              ? "Your Pro subscription is active. View your plan details, switch billing cycle, or cancel auto-renewal anytime."
              : "Start with 7 days free, then pick a simple plan. Instant automated unlock via Dodo Payments—zero waiting."}
          </p>
        </div>

        {isPaidActive && (
          <div
            className="surface-subtle stack"
            style={{ padding: "12px 14px", borderRadius: 12, gap: 6 }}
          >
            <div className="between">
              <small className="muted">Current plan</small>
              <strong style={{ fontSize: 13.5 }}>
                {status.plan === "1y"
                  ? "Yearly Pro · ₹1,999/year"
                  : "Monthly Pro · ₹249/month"}
              </strong>
            </div>
            <div className="between">
              <small className="muted">Auto-renewal</small>
              <span
                className={`badge ${record.cancelAtPeriodEnd ? "warn" : "good"}`}
                style={{ fontSize: 11 }}
              >
                {record.cancelAtPeriodEnd
                  ? "Cancelled · ends after period"
                  : "Active · recurring"}
              </span>
            </div>
            <div className="between">
              <small className="muted">
                {record.cancelAtPeriodEnd ? "Access until" : "Next billing / valid until"}
              </small>
              <span style={{ fontSize: 13 }}>
                {new Date(status.expiresAt).toLocaleDateString()} ({status.daysLeft}d left)
              </span>
            </div>
          </div>
        )}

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

        {pendingOrder?.paymentId && (
          <div className="info-banner" style={{ margin: 0 }}>
            <span>
              Pending Dodo payment <code>{pendingOrder.paymentId}</code>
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
          onClick={() => void handleStartDodo()}
        >
          <CreditCard size={17} />
          {paying
            ? "Opening Dodo Checkout…"
            : isPaidActive
              ? selectedPlan === status.plan
                ? `Extend ${activePlan.label} · ₹${activePlan.priceInr.toLocaleString("en-IN")}`
                : `Switch to ${activePlan.label} · ₹${activePlan.priceInr.toLocaleString("en-IN")}`
              : `Continue to Dodo Payments · ₹${activePlan.priceInr.toLocaleString("en-IN")}`}
        </button>

        {isPaidActive && !record.cancelAtPeriodEnd && onCancelSubscription && (
          confirmCancel ? (
            <div
              className="surface-subtle stack"
              style={{ padding: "12px 14px", borderRadius: 12, gap: 8 }}
            >
              <small style={{ lineHeight: 1.5 }}>
                Cancel auto-renewal? You keep full Pro access until{" "}
                <strong>{new Date(status.expiresAt).toLocaleDateString()}</strong>, and your
                data stays safe.
              </small>
              <div className="strip" style={{ justifyContent: "flex-end", gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={cancelling}
                  onClick={() => setConfirmCancel(false)}
                >
                  Keep Plan
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  style={{ background: "var(--red)", color: "#fff", borderColor: "transparent" }}
                  disabled={cancelling}
                  onClick={async () => {
                    setCancelling(true);
                    setErr("");
                    const res = await onCancelSubscription();
                    setCancelling(false);
                    if (!res.ok) {
                      setErr(res.error);
                      return;
                    }
                    setOkMsg("Auto-renewal cancelled. Pro stays active through your billing period.");
                    setConfirmCancel(false);
                  }}
                >
                  {cancelling ? "Cancelling…" : "Confirm Cancel"}
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              style={{ color: "var(--red)", alignSelf: "center" }}
              onClick={() => setConfirmCancel(true)}
            >
              Cancel Subscription Auto-Renewal
            </button>
          )
        )}

        <div className="between" style={{ flexWrap: "wrap", gap: 8 }}>
          <small className="muted" style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 11.5 }}>
            <ShieldCheck size={13} />
            Secured by Dodo Payments · {APP_ORG}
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
