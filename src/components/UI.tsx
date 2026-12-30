import { useEffect, type CSSProperties, type ReactNode } from "react";
import { X } from "lucide-react";

export function SegmentedControl({
  options,
  value,
  onChange,
  label,
}: {
  options: string[];
  value: string;
  onChange: (v: string) => void;
  label: string;
}) {
  const index = Math.max(0, options.indexOf(value));
  return (
    <div
      className="segmented"
      role="group"
      aria-label={label}
      style={
        {
          "--count": options.length,
          "--index": index,
        } as CSSProperties
      }
    >
      <span className="segmented-thumb" aria-hidden="true" />
      {options.map((opt) => (
        <button
          key={opt}
          type="button"
          aria-pressed={value === opt}
          onClick={() => onChange(opt)}
        >
          {opt}
        </button>
      ))}
    </div>
  );
}

export function Sheet({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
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
      className="sheet-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section
        className="sheet-panel"
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <header className="sheet-head">
          <h2>{title}</h2>
          <button
            type="button"
            className="btn btn-icon btn-ghost"
            aria-label="Close"
            onClick={onClose}
          >
            <X size={18} />
          </button>
        </header>
        <div className="sheet-body">{children}</div>
      </section>
    </div>
  );
}

export function SyncBadge({
  state,
  label,
  mobileLabel,
  onClick,
}: {
  state: "synced" | "saving" | "warn" | "error" | "offline";
  label: string;
  mobileLabel?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={`sync-badge ${state}`}
      data-state={state}
      onClick={onClick}
      aria-label={`Sync status: ${label}`}
    >
      <span key={state} className="sync-dot icon-swap" aria-hidden="true" />
      <span className="sync-label-desktop">{label}</span>
      <span className="sync-label-mobile">{mobileLabel || label}</span>
    </button>
  );
}

/**
 * Renders the theme-matched Folio wordmark (black text on light backgrounds,
 * white text on dark backgrounds) controlled by `html.dark`.
 */
export function BrandWordmark({
  height = 36,
  className = "",
}: {
  height?: number;
  className?: string;
}) {
  return (
    <span
      className={`brand-wordmark ${className}`.trim()}
      style={{ height, aspectRatio: "1024 / 378" }}
      role="img"
      aria-label="Folio - Sales Manager"
    >
      <img
        src="/folio-logo-light.png"
        alt=""
        className="logo-light"
      />
      <img
        src="/folio-logo-dark.png"
        alt=""
        className="logo-dark"
      />
    </span>
  );
}

/**
 * Apple-style smooth brand loader with orbiting conic halo, gentle icon float,
 * theme-matched wordmark, and gliding liquid capsule progress bar.
 */
export function AppLoader({
  label = "Preparing workspace…",
  compact = false,
}: {
  label?: string;
  compact?: boolean;
}) {
  const content = (
    <div
      className={`folio-loader ${compact ? "compact" : ""}`.trim()}
      role="status"
      aria-busy="true"
      aria-label={label}
    >
      <div className="folio-loader-orb">
        <img src="/app-icon.png" alt="" />
      </div>
      {!compact && <BrandWordmark height={32} />}
      <div className="folio-loader-track" aria-hidden="true">
        <div className="folio-loader-beam" />
      </div>
      {label && <span className="folio-loader-label">{label}</span>}
    </div>
  );

  if (compact) return content;
  return <main className="welcome-stage">{content}</main>;
}
