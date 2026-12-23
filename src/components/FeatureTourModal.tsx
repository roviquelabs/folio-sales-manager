import { useEffect, useState } from "react";
import {
  Building2,
  ChevronLeft,
  ChevronRight,
  Cloud,
  FileText,
  Package,
  Sparkles,
  TrendingUp,
  X,
} from "lucide-react";
import { APP_NAME, APP_ORG } from "../core/appMeta.ts";

const WALKTHROUGH_STEPS = [
  {
    icon: TrendingUp,
    tone: "#0a84ff",
    bg: "rgba(10, 132, 255, 0.14)",
    eyebrow: "Step 1 · Home Dashboard",
    title: "Track real profit at a glance",
    desc: "View your live profit curve, cash & bank balances, and unpaid customer dues across Store, Instagram, WhatsApp, Amazon & Meesho.",
    tip: "Tap + New sale (top right on PC, or the bottom-right + bubble on mobile) anytime to record an entry.",
  },
  {
    icon: Package,
    tone: "#30d158",
    bg: "rgba(48, 209, 88, 0.14)",
    eyebrow: "Step 2 · Stock & Smart SKUs",
    title: "Auto SKUs & optional inventory",
    desc: "Every item & variant gets an automatic collision-free SKU. Stock tracking is optional—or add new items straight from the New Sale screen.",
    tip: "Open Stock in the sidebar or bottom dock to manage prices, variants, and low-stock alerts.",
  },
  {
    icon: FileText,
    tone: "#7d7aff",
    bg: "rgba(125, 122, 255, 0.15)",
    eyebrow: "Step 3 · Sales & Customer IDs",
    title: "Unique customer accounts & PDFs",
    desc: "Each customer gets a unique ID (CUST-…). Search by name, phone, or ID to track Paid vs. Due balances, print PDFs, or send via WhatsApp.",
    tip: "Go to Sales → Customers to open any buyer's ledger, record due payments, or add repeat sales in one tap.",
  },
  {
    icon: Building2,
    tone: "#ff9f0a",
    bg: "rgba(255, 159, 10, 0.15)",
    eyebrow: "Step 4 · Purchases & Suppliers",
    title: "Separate wholesaler & factory ledgers",
    desc: "Track raw materials and manufacturer bills under Purchases without cluttering your daily profit dashboard. Purchases auto-add to Stock.",
    tip: "Open Purchases → click any supplier account to view Paid vs. Balance Due and settle bills.",
  },
  {
    icon: Cloud,
    tone: "#0a84ff",
    bg: "rgba(10, 132, 255, 0.14)",
    eyebrow: "Step 5 · Cloud Sync & Security",
    title: "Google Drive backup & PIN lock",
    desc: "Connect Google in Settings to sync compact .lgz backups to your 'Folio Sales Manager Backup' Drive folder, and enable a 4/6-digit PIN lock.",
    tip: "Includes a full 7-day free trial. Upgrade anytime to 1 Month (₹199) or 1 Year (₹1,499).",
  },
];

export function FeatureTourModal({
  trialDaysLeft,
  onOpenPlans,
  onClose,
}: {
  trialDaysLeft?: number;
  onOpenPlans?: () => void;
  onClose: () => void;
}) {
  const [step, setStep] = useState(0);
  const current = WALKTHROUGH_STEPS[step];
  const Icon = current.icon;
  const isFirst = step === 0;
  const isLast = step === WALKTHROUGH_STEPS.length - 1;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowRight" && step < WALKTHROUGH_STEPS.length - 1) {
        setStep((s) => s + 1);
      } else if (e.key === "ArrowLeft" && step > 0) {
        setStep((s) => s - 1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, step]);

  return (
    <div
      className="tour-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section
        className="tour-card"
        role="dialog"
        aria-modal="true"
        aria-label={`Welcome to ${APP_NAME}`}
      >
        <div className="between" style={{ alignItems: "flex-start", gap: 12 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <span className="app-icon-tile">
              <img src="/app-icon.png" alt="" />
            </span>
            <div>
              <span className="badge accent">
                <Sparkles size={11} />
                {trialDaysLeft !== undefined
                  ? `7-Day Free Trial · ${trialDaysLeft}d left`
                  : "7-Day Free Trial"}
              </span>
              <h2
                style={{
                  margin: "5px 0 2px",
                  fontSize: 19,
                  letterSpacing: "-0.025em",
                }}
              >
                Welcome to {APP_NAME}
              </h2>
              <small className="muted">
                by {APP_ORG} · Quick walkthrough ({step + 1}/{WALKTHROUGH_STEPS.length})
              </small>
            </div>
          </div>

          <button
            type="button"
            className="btn btn-icon btn-ghost"
            aria-label="Close feature guide"
            onClick={onClose}
          >
            <X size={18} />
          </button>
        </div>

        <div className="tour-step-card">
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <span
              className="tour-icon"
              style={{ background: current.bg, color: current.tone }}
            >
              <Icon size={21} />
            </span>
            <div style={{ minWidth: 0 }}>
              <small
                style={{
                  color: current.tone,
                  fontWeight: 600,
                  fontSize: 11.5,
                  letterSpacing: "0.01em",
                }}
              >
                {current.eyebrow}
              </small>
              <h3 style={{ margin: "2px 0 0", fontSize: 16.5, letterSpacing: "-0.015em" }}>
                {current.title}
              </h3>
            </div>
          </div>

          <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.55, color: "var(--ink-2)" }}>
            {current.desc}
          </p>

          <div className="tour-tip">
            <strong style={{ fontSize: 11.5, color: "var(--ink)" }}>Where to find it:</strong>{" "}
            <span className="muted" style={{ fontSize: 12.2 }}>{current.tip}</span>
          </div>
        </div>

        <div className="tour-dots" role="tablist" aria-label="Walkthrough steps">
          {WALKTHROUGH_STEPS.map((item, idx) => (
            <button
              key={item.eyebrow}
              type="button"
              role="tab"
              aria-selected={idx === step}
              aria-label={`Step ${idx + 1}: ${item.title}`}
              className={`tour-dot${idx === step ? " active" : ""}`}
              onClick={() => setStep(idx)}
            />
          ))}
        </div>

        <div className="between" style={{ flexWrap: "wrap", gap: 10 }}>
          <div className="strip">
            <button type="button" className="btn btn-sm btn-ghost" onClick={onClose}>
              Skip
            </button>
            {onOpenPlans && isLast && (
              <button type="button" className="btn btn-sm btn-ghost" onClick={onOpenPlans}>
                View plans
              </button>
            )}
          </div>

          <div className="strip">
            {!isFirst && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setStep((s) => Math.max(0, s - 1))}
              >
                <ChevronLeft size={15} />
                Previous
              </button>
            )}
            {isLast ? (
              <button type="button" className="btn btn-primary" onClick={onClose}>
                Get started
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setStep((s) => Math.min(WALKTHROUGH_STEPS.length - 1, s + 1))}
              >
                Next
                <ChevronRight size={15} />
              </button>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
