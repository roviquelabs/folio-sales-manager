import { useState } from "react";
import { Building2, Package, RotateCcw, ShoppingBag, Trash2 } from "lucide-react";
import {
  activeTrashItems,
  productDisplayName,
  trashDaysLeft,
} from "../core/ledger.ts";
import { formatMoney } from "../core/money.ts";
import type { LedgerBook } from "../core/types.ts";

export function TrashSheet({
  book,
  onRestore,
  onDeleteForever,
  onEmptyTrash,
}: {
  book: LedgerBook;
  onRestore: (trashId: string) => Promise<void>;
  onDeleteForever: (trashId: string) => Promise<void>;
  onEmptyTrash: () => Promise<void>;
}) {
  const [busyId, setBusyId] = useState("");
  const [confirmEmpty, setConfirmEmpty] = useState(false);
  const [err, setErr] = useState("");

  const items = activeTrashItems(book);
  const ccy = book.profile.currency;

  async function run(id: string, fn: () => Promise<void>) {
    setBusyId(id);
    setErr("");
    try {
      await fn();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusyId("");
    }
  }

  return (
    <div className="stack" style={{ gap: 14 }}>
      <div className="between" style={{ flexWrap: "wrap", gap: 8 }}>
        <p className="muted" style={{ margin: 0 }}>
          Deleted sales, purchases, expenses, and products stay here for{" "}
          <strong>7 days</strong> before automatic removal.
        </p>

        {items.length > 0 &&
          (confirmEmpty ? (
            <div className="strip">
              <button
                type="button"
                className="btn btn-sm btn-danger"
                disabled={!!busyId}
                onClick={() =>
                  void run("empty", async () => {
                    await onEmptyTrash();
                    setConfirmEmpty(false);
                  })
                }
              >
                Confirm empty
              </button>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => setConfirmEmpty(false)}
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => setConfirmEmpty(true)}
            >
              <Trash2 size={14} />
              Empty trash
            </button>
          ))}
      </div>

      {err && (
        <p className="alert-banner" role="alert" style={{ margin: 0 }}>
          {err}
        </p>
      )}

      {items.length ? (
        <div className="row-list">
          {items.map((entry) => {
            const days = trashDaysLeft(entry);
            const isProd = entry.kind === "product";
            const isParty = entry.kind === "party";
            const tx = entry.kind === "transaction" ? entry.transaction : null;
            const title = isProd
              ? productDisplayName(entry.product)
              : isParty
                ? entry.party.name
                : `${tx!.number} · ${tx!.partyName || tx!.category || tx!.type}`;
            const sub = isProd
              ? `Product · ${entry.product.sku} · ${formatMoney(entry.product.priceMinor, ccy)}`
              : isParty
                ? `${entry.party.kind}${entry.party.phone ? ` · ${entry.party.phone}` : ""}`
                : `${tx!.type} · ${tx!.date} · ${formatMoney(tx!.totalMinor, ccy)}`;

            return (
              <div
                key={entry.id}
                className="row-item"
                style={{ cursor: "default", flexWrap: "wrap" }}
              >
                <span className="row-icon">
                  {isProd ? (
                    <Package size={16} />
                  ) : isParty ? (
                    <Building2 size={16} />
                  ) : (
                    <ShoppingBag size={16} />
                  )}
                </span>
                <span
                  style={{
                    flex: "1 1 180px",
                    minWidth: 0,
                    display: "flex",
                    flexDirection: "column",
                    gap: 3,
                  }}
                >
                  <strong style={{ fontSize: 13.5 }}>{title}</strong>
                  <small className="muted" style={{ fontSize: 12 }}>
                    {sub}
                  </small>
                </span>
                <span className="badge warn">
                  {days}d left
                </span>
                <div className="strip">
                  <button
                    type="button"
                    className="btn btn-sm btn-accent"
                    disabled={busyId === entry.id}
                    onClick={() =>
                      void run(entry.id, () => onRestore(entry.id))
                    }
                  >
                    <RotateCcw size={13} />
                    Restore
                  </button>
                  <button
                    type="button"
                    className="btn btn-icon btn-ghost"
                    aria-label={`Delete ${title} forever`}
                    title="Delete forever"
                    disabled={busyId === entry.id}
                    onClick={() =>
                      void run(entry.id, () => onDeleteForever(entry.id))
                    }
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <section className="surface" style={{ textAlign: "center", padding: 28 }}>
          <p className="muted" style={{ margin: 0 }}>
            Trash is empty. Anything deleted stays recoverable here for 7 days.
          </p>
        </section>
      )}
    </div>
  );
}
