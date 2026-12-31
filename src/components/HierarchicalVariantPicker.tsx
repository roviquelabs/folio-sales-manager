import { useEffect, useMemo, useState } from "react";
import { ChevronDown, Plus, X } from "lucide-react";
import { formatMoney } from "../core/money.ts";
import {
  buildVariantDimensions,
  getValidOptionsForStep,
  groupProductsByParent,
  resolveExactVariant,
  selectAttributeValue,
  type ProductGroup,
} from "../core/variants.ts";
import type { Product } from "../core/types.ts";

export function HierarchicalVariantPicker({
  allProducts,
  filteredProducts,
  currency,
  isPurchase = false,
  onAddVariant,
  extraActions,
}: {
  allProducts: Product[];
  filteredProducts: Product[];
  currency: string;
  isPurchase?: boolean;
  onAddVariant: (product: Product) => void;
  extraActions?: React.ReactNode;
}) {
  const [openGroupKey, setOpenGroupKey] = useState<string | null>(null);
  const [selectedByAttrId, setSelectedByAttrId] = useState<Record<string, string>>({});

  const groups = useMemo(
    () => groupProductsByParent(allProducts, filteredProducts),
    [allProducts, filteredProducts],
  );

  // Lookup ALL active (non-archived) sibling variants for the currently open parent
  const openSiblings = useMemo(() => {
    if (!openGroupKey) return [];
    return allProducts.filter(
      (p) => !p.archived && (p.parentProductId || p.id) === openGroupKey,
    );
  }, [allProducts, openGroupKey]);

  const openGroup: ProductGroup | undefined = useMemo(
    () => groups.find((g) => g.key === openGroupKey),
    [groups, openGroupKey],
  );

  const dimensions = useMemo(
    () => buildVariantDimensions(openSiblings),
    [openSiblings],
  );

  const resolvedVariant = useMemo(
    () => resolveExactVariant(openSiblings, dimensions, selectedByAttrId),
    [openSiblings, dimensions, selectedByAttrId],
  );

  // Auto-select any attribute step that has only 1 valid option? No — keep it explicit
  // unless the user picks it, except reset when switching parent group.
  useEffect(() => {
    if (!openGroupKey) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpenGroupKey(null);
        setSelectedByAttrId({});
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openGroupKey]);

  function openParent(group: ProductGroup) {
    if (!group.hasMultipleVariants) {
      const only = group.variants[0];
      if (only) onAddVariant(only);
      return;
    }
    if (openGroupKey === group.key) {
      setOpenGroupKey(null);
      setSelectedByAttrId({});
      return;
    }
    setOpenGroupKey(group.key);
    setSelectedByAttrId({});
  }

  function handleConfirmAdd(variant: Product) {
    onAddVariant(variant);
    setOpenGroupKey(null);
    setSelectedByAttrId({});
  }

  const isOutOfStock =
    resolvedVariant !== null &&
    resolvedVariant.trackStock !== false &&
    resolvedVariant.stock <= 0;

  return (
    <div className="stack" style={{ gap: 10 }}>
      <div className="strip">
        {groups.slice(0, 24).map((group) => {
          const isOpen = openGroupKey === group.key;
          const single = !group.hasMultipleVariants ? group.variants[0] : null;
          return (
            <button
              key={group.key}
              type="button"
              className={`btn btn-sm${isOpen ? " btn-accent" : ""}`}
              aria-expanded={group.hasMultipleVariants ? isOpen : undefined}
              onClick={() => openParent(group)}
            >
              {group.hasMultipleVariants ? (
                <ChevronDown
                  size={14}
                  style={{
                    transform: isOpen ? "rotate(180deg)" : "rotate(0deg)",
                    transition: "transform 160ms ease",
                  }}
                />
              ) : (
                <Plus size={14} />
              )}
              <span>{group.parentName}</span>
              {group.hasMultipleVariants ? (
                <span
                  style={{
                    fontSize: 11,
                    opacity: 0.78,
                    fontWeight: 600,
                  }}
                >
                  ({group.totalVariantCount})
                </span>
              ) : single && single.trackStock !== false ? (
                <span style={{ fontSize: 11, opacity: 0.78 }}>
                  ({single.stock})
                </span>
              ) : null}
            </button>
          );
        })}
        {extraActions}
      </div>

      {openGroup && openSiblings.length > 1 && (
        <div
          className="surface-subtle stack mask-reveal"
          role="region"
          aria-label={`Select variant for ${openGroup.parentName}`}
          style={{
            padding: "12px 14px",
            borderRadius: 14,
            border: "1px solid var(--line-strong)",
            gap: 12,
          }}
        >
          <div className="between" style={{ gap: 8 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <strong style={{ fontSize: 14 }}>{openGroup.parentName}</strong>
              <small className="muted">
                {openGroup.totalVariantCount} variants
              </small>
            </div>
            <button
              type="button"
              className="btn btn-icon btn-ghost"
              aria-label="Close variant selector"
              style={{ width: 28, height: 28, minWidth: 28, minHeight: 28 }}
              onClick={() => {
                setOpenGroupKey(null);
                setSelectedByAttrId({});
              }}
            >
              <X size={14} />
            </button>
          </div>

          {dimensions.length > 0 ? (
            <div className="stack" style={{ gap: 10 }}>
              {dimensions.map((dim, idx) => {
                // Progressive reveal: show step N only after all prior steps have a selection
                const priorComplete = dimensions
                  .slice(0, idx)
                  .every((d) => Boolean(selectedByAttrId[d.id]));
                if (!priorComplete) return null;

                const validOptions = getValidOptionsForStep(
                  openSiblings,
                  dimensions,
                  selectedByAttrId,
                  idx,
                );
                const selectedVal = selectedByAttrId[dim.id];

                return (
                  <div key={dim.id} className="stack" style={{ gap: 6 }}>
                    <small
                      className="muted"
                      style={{
                        fontWeight: 600,
                        fontSize: 11.5,
                        textTransform: "uppercase",
                        letterSpacing: "0.04em",
                      }}
                    >
                      {dim.name}
                    </small>
                    <div className="strip" style={{ gap: 6 }}>
                      {validOptions.map((opt) => {
                        const active = selectedVal === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            className={`btn btn-sm${active ? " btn-accent" : ""}`}
                            aria-pressed={active}
                            onClick={() =>
                              setSelectedByAttrId((prev) =>
                                selectAttributeValue(
                                  openSiblings,
                                  dimensions,
                                  prev,
                                  idx,
                                  opt.id,
                                ),
                              )
                            }
                          >
                            {opt.value}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            // Fallback for sibling variants sharing parentProductId with no variant labels at all
            <div className="strip" style={{ gap: 6 }}>
              {openSiblings.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className="btn btn-sm"
                  onClick={() => handleConfirmAdd(p)}
                >
                  <Plus size={13} />
                  {p.variant || p.sku}
                  {p.trackStock !== false ? ` (${p.stock})` : ""}
                </button>
              ))}
            </div>
          )}

          {resolvedVariant && (
            <div
              className="between"
              style={{
                flexWrap: "wrap",
                gap: 10,
                padding: "10px 12px",
                borderRadius: 12,
                background: "var(--card)",
                border: "1px solid var(--line)",
              }}
            >
              <div className="stack" style={{ gap: 2 }}>
                <strong style={{ fontSize: 13.5 }}>
                  {resolvedVariant.variant || resolvedVariant.name}
                </strong>
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", fontSize: 12 }}>
                  <span className="muted">SKU: {resolvedVariant.sku}</span>
                  {resolvedVariant.trackStock !== false && (
                    <span
                      className={`badge ${
                        resolvedVariant.stock <= 0
                          ? "bad"
                          : resolvedVariant.stock <= resolvedVariant.minStock
                            ? "warn"
                            : "good"
                      }`}
                      style={{ fontSize: 10.5 }}
                    >
                      {resolvedVariant.stock <= 0
                        ? "Out of stock"
                        : `${resolvedVariant.stock} in stock`}
                    </span>
                  )}
                </div>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <strong style={{ fontSize: 15 }}>
                  {formatMoney(
                    isPurchase ? resolvedVariant.costMinor : resolvedVariant.priceMinor,
                    currency,
                  )}
                </strong>
                <button
                  type="button"
                  className="btn btn-sm btn-accent"
                  disabled={!isPurchase && isOutOfStock}
                  onClick={() => handleConfirmAdd(resolvedVariant)}
                >
                  <Plus size={14} />
                  {isPurchase
                    ? "Add to Purchase"
                    : isOutOfStock
                      ? "Out of Stock"
                      : "Add to Sale"}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
