import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { AlertTriangle, Check, Info, X } from "lucide-react";

export function AnimatedNumber({
  value,
  format,
  duration = 320,
}: {
  value: number;
  format: (v: number) => string;
  duration?: number;
}) {
  const [display, setDisplay] = useState(value);
  const fromRef = useRef(value);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    const startVal = fromRef.current;
    if (startVal === value) {
      setDisplay(value);
      return;
    }
    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduced || duration <= 0) {
      fromRef.current = value;
      setDisplay(value);
      return;
    }
    const startAt = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - startAt) / duration);
      // Smooth cubic ease-out, never overshoots financial values
      const eased = 1 - Math.pow(1 - t, 3);
      const next = Math.round(startVal + (value - startVal) * eased);
      setDisplay(next);
      if (t < 1) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        fromRef.current = value;
        setDisplay(value);
        rafRef.current = null;
      }
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      fromRef.current = value;
    };
  }, [value, duration]);

  return <>{format(display)}</>;
}

export function CheckmarkDraw({ size = 16 }: { size?: number }) {
  return (
    <svg
      className="checkmark-draw"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M5 13l4 4L19 7" pathLength={1} />
    </svg>
  );
}

export type ToastKind = "success" | "warning" | "error" | "info";
export type ToastItem = {
  id: number;
  message: string;
  kind: ToastKind;
};

export function ToastStack({
  toasts,
  onDismiss,
}: {
  toasts: ToastItem[];
  onDismiss: (id: number) => void;
}) {
  if (!toasts.length) return null;
  return (
    <div className="toast-stack" role="region" aria-label="Notifications" aria-live="polite">
      {toasts.map((item) => (
        <output
          key={item.id}
          className={`toast-item toast-${item.kind}`}
          role={item.kind === "error" ? "alert" : "status"}
        >
          <span className="toast-icon" aria-hidden="true">
            {item.kind === "success" ? (
              <CheckmarkDraw size={15} />
            ) : item.kind === "error" ? (
              <AlertTriangle size={15} />
            ) : item.kind === "warning" ? (
              <AlertTriangle size={15} />
            ) : (
              <Info size={15} />
            )}
          </span>
          <span className="toast-text">{item.message}</span>
          <button
            type="button"
            className="toast-close"
            aria-label="Dismiss notification"
            onClick={() => onDismiss(item.id)}
          >
            {item.kind === "success" ? <X size={13} /> : <Check size={13} style={{ display: "none" }} />}
            {item.kind !== "success" && <X size={13} />}
          </button>
        </output>
      ))}
    </div>
  );
}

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
      data-no-page-swipe="true"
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
    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    const prevBodyOverscroll = document.body.style.overscrollBehavior;
    document.body.style.overflow = "hidden";
    document.documentElement.style.overflow = "hidden";
    document.body.style.overscrollBehavior = "none";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
      document.body.style.overscrollBehavior = prevBodyOverscroll;
    };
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
