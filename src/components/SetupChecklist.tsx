import { CheckCircle2, ChevronDown, ChevronRight, Circle, X } from "lucide-react";
import { useMemo, useState } from "react";
import { computeSetupChecklist, type SetupStep } from "../core/helpContent.ts";
import type { LedgerBook } from "../core/types.ts";

export function SetupChecklist({
  book,
  hasDriveSession,
  onAction,
  onDismiss,
  showWhenComplete = false,
}: {
  book: LedgerBook;
  hasDriveSession: boolean;
  onAction: (action: SetupStep["action"]) => void;
  onDismiss: () => void;
  showWhenComplete?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const steps = useMemo(
    () => computeSetupChecklist(book, hasDriveSession),
    [book, hasDriveSession],
  );
  const completed = steps.filter((s) => s.done).length;
  if (completed === steps.length && !showWhenComplete) return null;

  const pct = Math.round((completed / steps.length) * 100);
  const allDone = completed === steps.length;

  return (
    <section
      className="surface stack"
      aria-label="Business setup checklist"
      style={{ gap: expanded ? 10 : 6, padding: expanded ? "12px 14px" : "10px 14px" }}
    >
      <div className="between" style={{ gap: 8 }}>
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
            flex: 1,
            minWidth: 0,
            background: "transparent",
            border: 0,
            padding: "4px 0",
            textAlign: "left",
            cursor: "pointer",
            minHeight: 32,
          }}
        >
          <span
            style={{
              fontSize: 13,
              fontWeight: 500,
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
            }}
          >
            {allDone
              ? `All ${steps.length}/${steps.length} setup steps done`
              : `${completed}/${steps.length} steps completed`}
          </span>
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 3,
              fontSize: 12.5,
              fontWeight: 600,
              color: "var(--accent)",
              flexShrink: 0,
            }}
          >
            {expanded ? "Hide" : allDone ? "View" : "Continue"}
            {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          </span>
        </button>
        <button
          type="button"
          className="btn btn-icon btn-ghost hit-44"
          aria-label="Dismiss setup checklist"
          style={{ width: 28, height: 28, minWidth: 28, minHeight: 28, flexShrink: 0 }}
          onClick={onDismiss}
        >
          <X size={14} />
        </button>
      </div>

      <div
        aria-hidden="true"
        style={{
          height: 3,
          borderRadius: 999,
          background: "var(--subtle)",
          overflow: "hidden",
        }}
      >
        <div
          style={{
            width: `${pct}%`,
            height: "100%",
            background: allDone ? "var(--green)" : "var(--accent)",
            transition: "width 240ms ease",
          }}
        />
      </div>

      {expanded && (
        <div className="strip" style={{ gap: 6, flexWrap: "wrap", paddingTop: 2 }}>
          {steps.map((step) => (
            <button
              key={step.id}
              type="button"
              className="btn btn-sm btn-ghost"
              style={{
                fontSize: 12.5,
                opacity: step.done ? 0.65 : 1,
                textDecoration: step.done ? "line-through" : "none",
              }}
              onClick={() => onAction(step.action)}
            >
              {step.done ? (
                <CheckCircle2 size={14} style={{ color: "var(--green)" }} />
              ) : (
                <Circle size={14} style={{ color: "var(--ink-3)" }} />
              )}
              {step.label}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
