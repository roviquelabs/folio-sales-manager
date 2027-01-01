import { useState, type CSSProperties } from "react";
import { formatCompactMoney } from "../core/money.ts";

/**
 * Toggleable compact currency display.
 * - Values below ₹1,00,000 render in full standard Indian format.
 * - Values >= ₹1,00,000 render compactly (e.g. ₹1.25L, ₹2.4Cr) and expand to
 *   exact full rupees on click/tap or Enter/Space without triggering parent row clicks.
 */
export function CompactAmount({
  minor,
  currency = "INR",
  prefix = "",
  className = "",
  style,
}: {
  minor: number;
  currency?: string;
  prefix?: string;
  className?: string;
  style?: CSSProperties;
}) {
  const [expanded, setExpanded] = useState(false);
  const { compact, full, isCompact } = formatCompactMoney(minor, currency);

  if (!isCompact) {
    return (
      <span
        className={className}
        style={{ fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap", ...style }}
      >
        {prefix}
        {full}
      </span>
    );
  }

  return (
    <span
      role="button"
      tabIndex={0}
      aria-pressed={expanded}
      aria-label={`${prefix}${full}. ${expanded ? "Showing full amount; activate for compact." : "Activate to show exact amount."}`}
      title={expanded ? "Tap for compact format" : full}
      className={`compact-amount-btn${className ? ` ${className}` : ""}`}
      style={{ fontVariantNumeric: "tabular-nums", ...style }}
      onClick={(e) => {
        e.stopPropagation();
        setExpanded((v) => !v);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          e.stopPropagation();
          setExpanded((v) => !v);
        }
      }}
    >
      {prefix}
      {expanded ? full : compact}
    </span>
  );
}
