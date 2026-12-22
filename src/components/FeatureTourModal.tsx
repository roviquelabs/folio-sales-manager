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
    bg: "rgba(10, 132, 255, 0.15)",
    title: "True Profit, Instantly",
    desc: "Track store, Instagram, WhatsApp & marketplace orders in one live graph.",
  },
  {
    icon: Building2,
    tone: "#30d158",
    bg: "rgba(48, 209, 88, 0.15)",
    title: "Clean Supplier Accounts",
    desc: "Keep wholesalers & manufacturers separate, paid vs. due, linked to stock.",
  },
  {
    icon: FileText,
    tone: "#7d7aff",
    bg: "rgba(125, 122, 255, 0.16)",
    title: "Branded PDF & WhatsApp",
    desc: "Generate signed PDF invoices and share straight to customer WhatsApp.",
  },
  {
    icon: Cloud,
    tone: "#ff9f0a",
    bg: "rgba(255, 159, 10, 0.16)",
    title: "Synced & Protected",
    desc: "Direct Google Drive sync across devices with optional 4/6-digit PIN lock.",
  },
];

export function FeatureTourModal({ onClose }: { onClose: () => void }) {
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
                Built for your business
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
                  <Icon size={21} />
                </span>
                <strong style={{ fontSize: 14.5, letterSpacing: "-0.015em" }}>
                  {item.title}
                </strong>
                <span
                  className="muted"
                  style={{ fontSize: 12.5, lineHeight: 1.42 }}
                >
                  {item.desc}
                </span>
              </div>
            );
          })}
        </div>

        <div className="between" style={{ flexWrap: "wrap", gap: 10 }}>
          <small className="muted">
            Reopen anytime from the About tab.
          </small>
          <button type="button" className="btn btn-primary" onClick={onClose}>
            Get started
          </button>
        </div>
      </section>
    </div>
  );
}
