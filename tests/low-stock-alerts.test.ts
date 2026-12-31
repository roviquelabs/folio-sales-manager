import assert from "node:assert/strict";
import test from "node:test";
import {
  detectLowStockAlerts,
  formatLowStockSummary,
} from "../src/core/lowStockAlerts.ts";
import type { Product } from "../src/core/types.ts";

function makeProduct(overrides: Partial<Product> = {}): Product {
  return {
    id: "p1",
    name: "Sample Item",
    sku: "SMP-01",
    category: "General",
    unit: "pcs",
    costMinor: 10000,
    priceMinor: 20000,
    taxRate: 0,
    stock: 10,
    minStock: 5,
    trackStock: true,
    updatedAt: "2026-12-31T00:00:00.000Z",
    ...overrides,
  };
}

test("triggers when stock drops to or below threshold and ignores unconfigured/untracked", () => {
  const prev = [
    makeProduct({ id: "p1", name: "Item A", stock: 6, minStock: 5 }),
    makeProduct({ id: "p2", name: "Untracked", stock: 0, minStock: 5, trackStock: false }),
    makeProduct({ id: "p3", name: "No Alert", stock: 0, minStock: 0, trackStock: true }),
  ];
  const next = [
    makeProduct({ id: "p1", name: "Item A", stock: 5, minStock: 5 }),
    makeProduct({ id: "p2", name: "Untracked", stock: 0, minStock: 5, trackStock: false }),
    makeProduct({ id: "p3", name: "No Alert", stock: 0, minStock: 0, trackStock: true }),
  ];
  const { triggered, nextSeenKeys } = detectLowStockAlerts(prev, next, new Set());
  assert.equal(triggered.length, 1);
  assert.equal(triggered[0].productId, "p1");
  assert.equal(triggered[0].outOfStock, false);
  assert.ok(nextSeenKeys.has("p1"));
});

test("deduplicates within session and re-alerts after restock above threshold", () => {
  const p6 = makeProduct({ id: "p1", stock: 6, minStock: 5 });
  const p4 = makeProduct({ id: "p1", stock: 4, minStock: 5 });
  const p3 = makeProduct({ id: "p1", stock: 3, minStock: 5 });
  const p10 = makeProduct({ id: "p1", stock: 10, minStock: 5 });

  // Drop 6 -> 4 triggers
  const r1 = detectLowStockAlerts([p6], [p4], new Set());
  assert.equal(r1.triggered.length, 1);

  // Drop 4 -> 3 while already seen does NOT repeat
  const r2 = detectLowStockAlerts([p4], [p3], r1.nextSeenKeys);
  assert.equal(r2.triggered.length, 0);

  // Restock 3 -> 10 clears seen key
  const r3 = detectLowStockAlerts([p3], [p10], r2.nextSeenKeys);
  assert.equal(r3.triggered.length, 0);
  assert.equal(r3.nextSeenKeys.has("p1"), false);

  // Drop 10 -> 4 triggers again
  const r4 = detectLowStockAlerts([p10], [p4], r3.nextSeenKeys);
  assert.equal(r4.triggered.length, 1);
});

test("re-alerts with Out of stock label when stock hits zero", () => {
  const p3 = makeProduct({ id: "p1", name: "Widget", stock: 3, minStock: 5 });
  const p0 = makeProduct({ id: "p1", name: "Widget", stock: 0, minStock: 5 });
  const { triggered } = detectLowStockAlerts([p3], [p0], new Set(["p1"]));
  assert.equal(triggered.length, 1);
  assert.equal(triggered[0].outOfStock, true);
  const summary = formatLowStockSummary(triggered);
  assert.match(summary.title, /Out of stock/i);
  assert.equal(summary.isOutOfStock, true);
});

test("formats multi-item sale summaries cleanly", () => {
  const prev = [
    makeProduct({ id: "p1", name: "Citrus Item", stock: 6, minStock: 5 }),
    makeProduct({ id: "p2", name: "Discovery Pack", stock: 6, minStock: 5 }),
  ];
  const next = [
    makeProduct({ id: "p1", name: "Citrus Item", stock: 4, minStock: 5 }),
    makeProduct({ id: "p2", name: "Discovery Pack", stock: 2, minStock: 5 }),
  ];
  const { triggered } = detectLowStockAlerts(prev, next, new Set());
  assert.equal(triggered.length, 2);
  const summary = formatLowStockSummary(triggered);
  assert.equal(summary.title, "2 items low on stock");
  assert.equal(summary.subtitle, "Citrus Item, Discovery Pack");
});
