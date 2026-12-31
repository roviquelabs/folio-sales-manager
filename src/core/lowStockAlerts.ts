import { productDisplayName } from "./ledger.ts";
import type { Product } from "./types.ts";

export type LowStockAlertItem = {
  productId: string;
  label: string;
  stock: number;
  threshold: number;
  outOfStock: boolean;
};

/**
 * Compares previous and next product lists after a stock mutation and returns
 * any newly triggered low-stock / out-of-stock alerts with session deduplication.
 *
 * - Ignores untracked, archived, or threshold-unconfigured products (minStock <= 0).
 * - Clears seen key when stock is replenished strictly above minStock so future drops re-alert.
 */
export function detectLowStockAlerts(
  prevProducts: Product[],
  nextProducts: Product[],
  seenKeys: Set<string>,
): { triggered: LowStockAlertItem[]; nextSeenKeys: Set<string> } {
  const prevById = new Map(prevProducts.map((p) => [p.id, p]));
  const nextSeenKeys = new Set(seenKeys);
  const triggered: LowStockAlertItem[] = [];

  for (const p of nextProducts) {
    if (p.archived || p.trackStock === false) {
      nextSeenKeys.delete(p.id);
      continue;
    }
    const threshold = Number(p.minStock);
    if (!Number.isFinite(threshold) || threshold <= 0) {
      nextSeenKeys.delete(p.id);
      continue;
    }

    // Replenished strictly above threshold -> clear seen key so future drop re-alerts
    if (p.stock > threshold) {
      nextSeenKeys.delete(p.id);
      continue;
    }

    const prev = prevById.get(p.id);
    const stockDropped = !prev || p.stock < prev.stock;
    const hitZero = p.stock <= 0 && (!prev || prev.stock > 0);
    const crossedThreshold = !prev || prev.stock > threshold;

    if (!nextSeenKeys.has(p.id) && (stockDropped || crossedThreshold)) {
      nextSeenKeys.add(p.id);
      triggered.push({
        productId: p.id,
        label: productDisplayName(p),
        stock: p.stock,
        threshold,
        outOfStock: p.stock <= 0,
      });
    } else if (hitZero) {
      nextSeenKeys.add(p.id);
      triggered.push({
        productId: p.id,
        label: productDisplayName(p),
        stock: p.stock,
        threshold,
        outOfStock: true,
      });
    }
  }

  return { triggered, nextSeenKeys };
}

export function formatLowStockSummary(items: LowStockAlertItem[]): {
  title: string;
  subtitle: string;
  isOutOfStock: boolean;
} {
  if (items.length === 1) {
    const item = items[0];
    return {
      title: item.outOfStock
        ? `Out of stock: ${item.label}`
        : `Low stock: ${item.label}`,
      subtitle: `${Math.max(0, item.stock)} left (alert at ${item.threshold})`,
      isOutOfStock: item.outOfStock,
    };
  }

  const allOut = items.every((i) => i.outOfStock);
  const anyOut = items.some((i) => i.outOfStock);
  const shown = items.slice(0, 3).map((i) => i.label);
  const extra = items.length - shown.length;
  return {
    title: allOut
      ? `${items.length} items out of stock`
      : anyOut
        ? `${items.length} items low / out of stock`
        : `${items.length} items low on stock`,
    subtitle: `${shown.join(", ")}${extra > 0 ? ` +${extra} more` : ""}`,
    isOutOfStock: anyOut,
  };
}
