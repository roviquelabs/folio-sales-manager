import { useRef, useState, type ReactNode } from "react";
import { Trash2 } from "lucide-react";

const REVEAL_WIDTH = 88;
const FULL_SWIPE_THRESHOLD = 178;

export function SwipeToDelete({
  label,
  onDelete,
  children,
}: {
  label: string;
  onDelete: () => Promise<void> | void;
  children: ReactNode;
}) {
  const [offset, setOffset] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [collapsing, setCollapsing] = useState(false);

  const startRef = useRef<{
    id: number;
    x: number;
    y: number;
    base: number;
    locked: "h" | "v" | null;
  } | null>(null);
  const suppressClickRef = useRef(false);

  async function triggerDelete() {
    if (busy || collapsing) return;
    setBusy(true);
    setOffset(0);
    try {
      await onDelete();
      setCollapsing(true);
    } catch {
      setCollapsing(false);
    } finally {
      setBusy(false);
    }
  }

  function finishDrag(currentOffset: number) {
    setDragging(false);
    if (currentOffset <= -FULL_SWIPE_THRESHOLD) {
      void triggerDelete();
      return;
    }
    setOffset(currentOffset <= -REVEAL_WIDTH / 2 ? -REVEAL_WIDTH : 0);
  }

  return (
    <div className={`swipe-row${collapsing ? " delete-collapse" : ""}`}>
      <div
        className={`swipe-action${offset < -4 ? " visible" : ""}${
          offset <= -FULL_SWIPE_THRESHOLD ? " armed" : ""
        }`}
        style={{
          width: Math.max(REVEAL_WIDTH, Math.round(-offset) + 12),
        }}
        aria-hidden={offset >= -4}
      >
        <button
          type="button"
          className="swipe-delete-btn"
          aria-label={`Slide delete ${label}`}
          tabIndex={offset < -4 ? 0 : -1}
          disabled={busy}
          onClick={(e) => {
            e.stopPropagation();
            void triggerDelete();
          }}
        >
          <Trash2 size={16} />
          <span>{offset <= -FULL_SWIPE_THRESHOLD ? "Release" : "Delete"}</span>
        </button>
      </div>

      <div
        className={`swipe-content${dragging ? " dragging" : ""}`}
        style={{ transform: `translate3d(${offset}px, 0, 0)` }}
        onPointerDown={(e) => {
          if (busy || e.button !== 0) return;
          const target = e.target as HTMLElement | null;
          if (target?.closest("input, select, textarea")) return;
          startRef.current = {
            id: e.pointerId,
            x: e.clientX,
            y: e.clientY,
            base: offset,
            locked: null,
          };
        }}
        onPointerMove={(e) => {
          const s = startRef.current;
          if (!s || s.id !== e.pointerId) return;
          const dx = e.clientX - s.x;
          const dy = e.clientY - s.y;

          if (!s.locked) {
            if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
            if (Math.abs(dy) > Math.abs(dx)) {
              s.locked = "v";
              return;
            }
            s.locked = "h";
            suppressClickRef.current = true;
            setDragging(true);
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch {
              // Ignore synthetic pointer capture unavailability
            }
          }

          if (s.locked !== "h") return;
          const raw = s.base + dx;
          let next = Math.min(0, raw);
          if (next < -REVEAL_WIDTH) {
            const extra = -next - REVEAL_WIDTH;
            next = -(REVEAL_WIDTH + extra * 0.68);
          }
          next = Math.max(-220, next);
          setOffset(next);
        }}
        onPointerUp={(e) => {
          const s = startRef.current;
          if (!s || s.id !== e.pointerId) return;
          startRef.current = null;
          if (s.locked === "h") {
            finishDrag(offset);
            setTimeout(() => {
              suppressClickRef.current = false;
            }, 120);
          } else if (offset < 0) {
            // Tapping an open row closes it smoothly
            suppressClickRef.current = true;
            setOffset(0);
            setTimeout(() => {
              suppressClickRef.current = false;
            }, 80);
          }
        }}
        onPointerCancel={(e) => {
          const s = startRef.current;
          if (!s || s.id !== e.pointerId) return;
          startRef.current = null;
          setDragging(false);
          setOffset(0);
          suppressClickRef.current = false;
        }}
        onClickCapture={(e) => {
          if (suppressClickRef.current) {
            e.preventDefault();
            e.stopPropagation();
          }
        }}
      >
        {children}
      </div>
    </div>
  );
}
