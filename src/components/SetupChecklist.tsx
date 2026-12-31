import { CheckCircle2, Circle, X } from "lucide-react";
import { useMemo } from "react";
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
  const steps = useMemo(
    () => computeSetupChecklist(book, hasDriveSession),
    [book, hasDriveSession],
  );
  const completed = steps.filter((s) => s.done).length;
  if (completed === steps.length && !showWhenComplete) return null;

  const pct = Math.round((completed / steps.length) * 100);

  return (
    <section
      className="surface stack"
      aria-label="Business setup checklist"
      style={{ gap: 10, padding: "14px 16px" }}
    >
      <div className="between" style={{ gap: 8 }}>
        <div className="stack" style={{ gap: 2 }}>
          <strong style={{ fontSize: 14 }}>Setup checklist</strong>
          <small className="muted">
            {completed === steps.length
              ? `All ${steps.length} of ${steps.length} complete`
              : `${completed} of ${steps.length} complete`}
          </small>
        </div>
        <button
          type="button"
          className="btn btn-icon btn-ghost"
          aria-label="Dismiss setup checklist"
          style={{ width: 28, height: 28, minWidth: 28, minHeight: 28 }}
          onClick={onDismiss}
        >
          <X size={14} />
        </button>
      </div>

      <div
        aria-hidden="true"
        style={{
          height: 4,
          borderRadius: 999,
          background: "var(--subtle)",
          overflow: "hidden",
        }}
      >
        <div
          style={{
            width: `${pct}%`,
            height: "100%",
            background: "var(--accent)",
            transition: "width 240ms ease",
          }}
        />
      </div>

      <div className="strip" style={{ gap: 6, flexWrap: "wrap" }}>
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
    </section>
  );
}
