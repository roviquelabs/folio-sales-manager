import { useState, type FormEvent } from "react";
import {
  Check,
  CheckCircle2,
  CreditCard,
  Download,
  KeyRound,
  Lock,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Sparkles,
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

const PAYWALL_HIGHLIGHTS = [
  "Unlimited invoices, sales, purchases & PDF billing",
  "Automatic Google Drive sync across all your devices",
  "Instant automated activation via Dodo Payments",
];

export function PaywallLockScreen({
  record,
  status,
  accountEmail,
  defaultPhone,
  businessName,
  onActivated,
  onRestoreSubscription,
  onExportBackup,
  onSignOut,
}: {
  record: SubscriptionRecord;
  status: SubscriptionStatus;
  accountEmail?: string;
  defaultPhone?: string;
  businessName: string;
  onActivated: (next: SubscriptionRecord) => void;
  onRestoreSubscription?: () => Promise<void>;
  onExportBackup: () => Promise<void>;
  onSignOut: () => void;
}) {
  const [selectedPlan, setSelectedPlan] = useState<PaidPlanId>("1y");
  const [email, setEmail] = useState(accountEmail || "");
  const [phone, setPhone] = useState(defaultPhone || "");
  const [code, setCode] = useState("");
  const [showVoucher, setShowVoucher] = useState(false);
  const [paying, setPaying] = useState(false);
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [err, setErr] = useState("");
  const [infoMsg, setInfoMsg] = useState("");
  const pendingOrder = loadPendingDodoOrder();

  const activePlan = SUBSCRIPTION_PLANS[selectedPlan];

  async function handleStartDodo() {
    setErr("");
    setInfoMsg("");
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
    setInfoMsg("");
    setBusy(true);
    try {
      const updated = await verifyDodoPaymentReturn({
        paymentId: pendingOrder.paymentId,
        plan: pendingOrder.plan,
        record,
        email: email || pendingOrder.email,
      });
      if (updated) {
        onActivated(updated);
      } else {
        setErr("Payment is not confirmed yet. Complete payment or try again shortly.");
      }
    } catch (ex) {
      setErr((ex as Error).message || "Could not verify Dodo payment.");
    } finally {
      setBusy(false);
    }
  }

  async function handleActivate(e: FormEvent) {
    e.preventDefault();
    setErr("");
    setInfoMsg("");
    if (!code.trim()) {
      setErr("Enter your Folio activation code.");
      return;
    }
    setBusy(true);
    try {
      const updated = await verifyAndActivateCode({
        code,
        record,
        email: accountEmail || email || undefined,
      });
      onActivated(updated);
    } catch (ex) {
      setErr((ex as Error).message || "Could not verify activation code.");
    } finally {
      setBusy(false);
    }
  }

  async function handleExport() {
    setExporting(true);
    setErr("");
    try {
      await onExportBackup();
      setInfoMsg("Backup exported cleanly to your device (.lgz).");
    } catch (ex) {
      setErr((ex as Error).message || "Backup export failed.");
    } finally {
      setExporting(false);
    }
  }

  return (
    <main className="welcome-stage">
      <section className="welcome-card" style={{ maxWidth: 500 }}>
        <div className="between" style={{ alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <div
            className="brand-lockup"
            style={{ flexDirection: "column", alignItems: "flex-start", gap: 4 }}
          >
            <BrandWordmark height={34} />
            <small className="muted" style={{ fontSize: 11, fontWeight: 500 }}>
              {accountEmail || businessName}
            </small>
          </div>
          <span className="badge bad">
            <Lock size={11} />
            {status.label}
          </span>
        </div>

        <div className="stack" style={{ gap: 6 }}>
          <h2 style={{ margin: 0, fontSize: 22, letterSpacing: "-0.03em" }}>
            {status.state === "revoked"
              ? "Workspace access paused"
              : "Your Free Trial Has Ended"}
          </h2>
          <p className="muted" style={{ margin: 0, lineHeight: 1.5 }}>
            {status.state === "revoked"
              ? "Your access was paused by the administrator. You can export your backup anytime or contact Rovique Labs."
              : "Your 7-day free trial has expired. Choose a subscription plan to continue managing your business with Folio. All your data is safely preserved."}
          </p>
        </div>

        <div className="saas-benefits">
          {PAYWALL_HIGHLIGHTS.map((item) => (
            <div key={item} className="saas-benefit-row">
              <span className="saas-check">
                <Check size={12} />
              </span>
              <span>{item}</span>
            </div>
          ))}
        </div>

        <div className="plan-grid" role="radiogroup" aria-label="Subscription plans">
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
                <div style={{ fontSize: 24, fontWeight: 700, letterSpacing: "-0.035em" }}>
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
              Pending payment <code>{pendingOrder.paymentId}</code>
            </span>
            <button
              type="button"
              className="btn btn-sm btn-accent"
              disabled={busy}
              onClick={() => void handleVerifyPending()}
            >
              <RefreshCw size={13} className={busy ? "spin" : undefined} />
              {busy ? "Checking…" : "Verify payment"}
            </button>
          </div>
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
            ? "Opening Checkout…"
            : `Continue to Payment · ₹${activePlan.priceInr.toLocaleString("en-IN")}`}
        </button>

        {err && (
          <p className="alert-banner" role="alert" style={{ margin: 0 }}>
            {err}
          </p>
        )}
        {infoMsg && (
          <p className="info-banner" role="status" style={{ margin: 0 }}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <CheckCircle2 size={14} />
              {infoMsg}
            </span>
          </p>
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
          <form className="stack" style={{ gap: 8 }} onSubmit={handleActivate}>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <input
                type="text"
                aria-label="Activation code"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="FOLIO.1Y...."
                style={{ flex: "1 1 200px", fontFamily: "ui-monospace, monospace", fontSize: 13 }}
              />
              <button
                type="submit"
                className="btn btn-primary"
                disabled={busy}
                style={{ minWidth: 108 }}
              >
                <KeyRound size={15} />
                {busy ? "Verifying…" : "Activate"}
              </button>
            </div>
          </form>
        )}

        <div
          className="between"
          style={{
            borderTop: "1px solid var(--line)",
            paddingTop: 12,
            flexWrap: "wrap",
            gap: 8,
          }}
        >
          <button
            type="button"
            className="btn btn-sm"
            disabled={exporting}
            onClick={() => void handleExport()}
          >
            <Download size={14} />
            {exporting ? "Exporting…" : "Export Backup (.lgz)"}
          </button>
          {onRestoreSubscription && (
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setErr("");
                try {
                  await onRestoreSubscription();
                  setInfoMsg("Checked subscription status.");
                } catch (ex) {
                  setErr((ex as Error).message || "Could not refresh subscription.");
                } finally {
                  setBusy(false);
                }
              }}
            >
              <RefreshCw size={13} className={busy ? "spin" : undefined} />
              Restore Subscription
            </button>
          )}
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={onSignOut}
          >
            <LogOut size={14} />
            Log out
          </button>
        </div>
      </section>
    </main>
  );
}
