import { ArrowUpDown, LayoutGrid, List, Table2 } from "lucide-react";
import {
  SORT_OPTIONS_BY_KEY,
  type SortKey,
  type SortOptionId,
  type ViewMode,
} from "../core/preferences.ts";

export function SortSelect({
  sortKey,
  value,
  onChange,
  label = "Sort by",
}: {
  sortKey: SortKey;
  value: SortOptionId;
  onChange: (next: SortOptionId) => void;
  label?: string;
}) {
  const options = SORT_OPTIONS_BY_KEY[sortKey];
  return (
    <label
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 6,
        fontSize: 12.5,
        color: "var(--muted)",
        whiteSpace: "nowrap",
        minWidth: 0,
        maxWidth: "100%",
      }}
    >
      <ArrowUpDown size={13} aria-hidden="true" style={{ flexShrink: 0 }} />
      <span className="sr-only">{label}</span>
      <select
        className="input"
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value as SortOptionId)}
        style={{
          height: 36,
          minHeight: 36,
          padding: "0 30px 0 10px",
          fontSize: 12.5,
          width: "auto",
          minWidth: 126,
          maxWidth: "100%",
          borderRadius: 999,
        }}
      >
        {options.map((opt) => (
          <option key={opt.id} value={opt.id}>
            {opt.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function ViewToggle({
  value,
  onChange,
  modes = ["list", "table"],
  label = "View mode",
}: {
  value: ViewMode;
  onChange: (next: ViewMode) => void;
  modes?: ViewMode[];
  label?: string;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 2,
        padding: 3,
        borderRadius: 999,
        border: "1px solid var(--border)",
        background: "var(--surface)",
      }}
    >
      {modes.map((mode) => {
        const active = value === mode;
        const Icon =
          mode === "grid" ? LayoutGrid : mode === "table" ? Table2 : List;
        const title =
          mode === "grid"
            ? "Grid view"
            : mode === "table"
              ? "Table view"
              : "List view";
        return (
          <button
            key={mode}
            type="button"
            aria-label={title}
            aria-pressed={active}
            title={title}
            onClick={() => onChange(mode)}
            style={{
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              width: 32,
              height: 32,
              borderRadius: 999,
              border: "none",
              cursor: "pointer",
              background: active ? "var(--accent-soft)" : "transparent",
              color: active ? "var(--accent)" : "var(--muted)",
            }}
          >
            <Icon size={14} aria-hidden="true" />
          </button>
        );
      })}
    </div>
  );
}
