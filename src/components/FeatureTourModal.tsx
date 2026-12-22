import { useEffect } from "react";
import {
  Building2,
  Cloud,
  FileText,
  Sparkles,
  TrendingUp,
  X,
} from "lucide-react";
import { APP_NAME, APP_ORG } from "../core/appMeta.ts";

const HIGHLIGHTS = [
  {
    icon: TrendingUp,
    tone: "#0a84ff",
    bg: "rgba(10, 132, 255, 0.14)",
    title: "Live Profit Graph",
    desc: "Store, Instagram, WhatsApp & marketplaces in one view.",
  },
  {
    icon: Building2,
    tone: "#30d158",
    bg: "rgba(48, 209, 88, 0.14)",
    title: "Supplier Accounts",
    desc: "Clean wholesaler balances linked straight to stock.",
  },
  {
    icon: FileText,
    tone: "#7d7aff",
    bg: "rgba(125, 122, 255, 0.15)",
    title: "Universal Invoices",
    desc: "Branded PDFs shared to WhatsApp in one tap.",
  },
  {
    icon: Cloud,
    tone: "#ff9f0a",
    bg: "rgba(255, 159, 10, 0.15)",
    title: "Direct Drive Sync",
    desc: "Automatic cloud backup with optional PIN lock.",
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
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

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
                  fontSize: 20,
                  letterSpacing: "-0.025em",
                }}
              >
                Welcome to {APP_NAME}
              </h2>
              <small className="muted">
                by {APP_ORG} · Designed by Kashif Khatri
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

        <div className="tour-grid">
          {HIGHLIGHTS.map((item) => {
            const Icon = item.icon;
            return (
              <div key={item.title} className="tour-tile">
                <span
                  className="tour-icon"
                  style={{ background: item.bg, color: item.tone }}
                >
                  <Icon size={20} />
                </span>
                <div style={{ display: "flex", flexDirection: "column", gap: 3, minWidth: 0 }}>
                  <strong style={{ fontSize: 14, letterSpacing: "-0.015em" }}>
                    {item.title}
                  </strong>
                  <span
                    className="muted"
                    style={{ fontSize: 12.2, lineHeight: 1.38 }}
                  >
                    {item.desc}
                  </span>
                </div>
              </div>
            );
          })}
        </div>

        <div className="between" style={{ flexWrap: "wrap", gap: 10 }}>
          <small className="muted">
            Full access free for 7 days · Then ₹199/mo or ₹1,499/yr
          </small>
          <div className="strip">
            {onOpenPlans && (
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={onOpenPlans}
              >
                View plans
              </button>
            )}
            <button type="button" className="btn btn-primary" onClick={onClose}>
              Get started
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
