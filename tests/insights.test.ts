import assert from "node:assert/strict";
import { test } from "node:test";
import { computeBusinessInsights } from "../src/core/insights.ts";
import {
  addOrUpdateProduct,
  createBook,
  recordExpense,
  recordSaleOrOrder,
} from "../src/core/ledger.ts";
import { toMinor } from "../src/core/money.ts";

test("Business insights handles empty book safely with zero NaN values", () => {
  const book = createBook({ name: "Empty Shop", currency: "INR" });
  const res = computeBusinessInsights(book, { range: "30d", todayIso: "2026-12-29" });
  assert.equal(res.revenueMinor, 0);
  assert.equal(res.avgOrderValueMinor, 0);
  assert.equal(res.salesGrowthPct, null);
  assert.equal(res.grossMarginPct, null);
  assert.equal(res.netMarginPct, null);
  assert.equal(res.alerts.length, 0);
  assert.equal(res.recommendations.length, 0);
});

test("Business insights computes growth, margins, alerts, slow movers, overdue dues, and inactive customers from real records", () => {
  let book = createBook({ name: "Studio", currency: "INR" });
  book = addOrUpdateProduct(book, {
    name: "Item A",
    sku: "ITM-A",
    category: "General",
    unit: "pcs",
    costMinor: toMinor("80"),
    priceMinor: toMinor("200"),
    taxRate: 0,
    stock: 20,
    minStock: 2,
  });
  book = addOrUpdateProduct(book, {
    name: "Item B",
    sku: "ITM-B",
    category: "General",
    unit: "pcs",
    costMinor: toMinor("95"),
    priceMinor: toMinor("100"),
    taxRate: 0,
    stock: 2,
    minStock: 3,
  });
  book = addOrUpdateProduct(book, {
    name: "Slow Item",
    sku: "ITM-S",
    category: "General",
    unit: "pcs",
    costMinor: toMinor("50"),
    priceMinor: toMinor("100"),
    taxRate: 0,
    stock: 10,
    minStock: 2,
  });

  const prodA = book.products.find((p) => p.sku === "ITM-A")!;
  const prodB = book.products.find((p) => p.sku === "ITM-B")!;

  // Previous 30d period sale (40 days ago): Item A qty 5 = 1000
  book = recordSaleOrOrder(book, {
    date: "2026-11-19",
    type: "Sale",
    channel: "In store",
    customerName: "Old Customer",
    lines: [
      {
        productId: prodA.id,
        productName: prodA.name,
        qty: 5,
        unitPriceMinor: toMinor("200"),
        unitCostMinor: toMinor("80"),
        discountMinor: 0,
        taxRate: 0,
      },
    ],
    account: "Cash",
    paidMinor: toMinor("1000"),
  });

  // Current 30d period sale (today): Item A qty 2 = 400 (60% decline), unpaid credit
  book = recordSaleOrOrder(book, {
    date: "2026-12-29",
    type: "Sale",
    channel: "In store",
    customerName: "Active Customer",
    lines: [
      {
        productId: prodA.id,
        productName: prodA.name,
        qty: 2,
        unitPriceMinor: toMinor("200"),
        unitCostMinor: toMinor("80"),
        discountMinor: 0,
        taxRate: 0,
      },
      {
        productId: prodB.id,
        productName: prodB.name,
        qty: 1,
        unitPriceMinor: toMinor("100"),
        unitCostMinor: toMinor("95"),
        discountMinor: 0,
        taxRate: 0,
      },
    ],
    account: "UPI",
    paidMinor: toMinor("200"),
  });

  // Previous expense vs unusually high current expense
  book = recordExpense(book, {
    date: "2026-11-19",
    category: "Rent",
    amountMinor: toMinor("100"),
    account: "Cash",
  });
  book = recordExpense(book, {
    date: "2026-12-28",
    category: "Rent",
    amountMinor: toMinor("200"),
    account: "Cash",
  });

  const res = computeBusinessInsights(book, { range: "30d", todayIso: "2026-12-29" });
  assert.equal(res.todayRevenueMinor, toMinor("500"));
  assert.equal(res.weekRevenueMinor, toMinor("500"));
  assert.equal(res.monthRevenueMinor, toMinor("500"));
  assert.equal(res.prevRevenueMinor, toMinor("1000"));
  assert.equal(res.salesGrowthPct, -50);
  assert.equal(res.avgOrderValueMinor, toMinor("500"));
  assert.equal(res.totalOutstandingMinor, toMinor("300"));
  assert.equal(res.outstandingCustomerCount, 1);

  assert.equal(res.lowStockProducts.length, 1);
  assert.equal(res.lowStockProducts[0].productName, "Item B");
  assert.equal(res.slowMovingProducts.length, 1);
  assert.equal(res.slowMovingProducts[0].productName, "Slow Item");
  assert.equal(res.inactiveCustomers.length, 1);
  assert.equal(res.inactiveCustomers[0].name, "Old Customer");

  assert.ok(res.alerts.some((a) => a.id === "sales-decline"));
  assert.ok(res.alerts.some((a) => a.id === "low-stock"));
  assert.ok(res.alerts.some((a) => a.id === "overdue-dues"));
  assert.ok(res.alerts.some((a) => a.id === "high-expenses"));
  assert.ok(res.alerts.some((a) => a.id === "low-margin"));
  assert.ok(res.alerts.some((a) => a.id === "inactive-customers"));
  assert.ok(res.recommendations.some((r) => r.includes("Item A") && r.includes("60%")));
  assert.ok(res.recommendations.some((r) => r.includes("highest gross profit margin")));
});
