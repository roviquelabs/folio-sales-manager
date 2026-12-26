import assert from "node:assert/strict";
import test from "node:test";
import { toMinor } from "../src/core/money.ts";
import {
  addOrUpdateProduct,
  addParty,
  createBook,
  recordExpense,
  recordSaleOrOrder,
} from "../src/core/ledger.ts";
import {
  buildCsvExport,
  buildPaymentReminderUrl,
  computeDailyClosingExpected,
  computeDueReminders,
  computeGstSummary,
  computeProductPerformance,
  computeRepeatCustomers,
} from "../src/core/reports.ts";

test("Phase 4.1: due reminders compute age and build editable WhatsApp URL", () => {
  let book = createBook({ name: "Reminder Shop", currency: "INR" });
  book = addParty(book, { name: "Riya", kind: "Customer", phone: "9876543210" });
  book = addOrUpdateProduct(book, {
    name: "Item A",
    sku: "OUD-R1",
    category: "General",
    unit: "pcs",
    costMinor: toMinor("100"),
    priceMinor: toMinor("500"),
    taxRate: 0,
    stock: 10,
    minStock: 1,
  });
  const cust = book.parties[0];
  const prod = book.products[0];
  book = recordSaleOrOrder(book, {
    date: "2026-12-10",
    type: "Sale",
    channel: "In store",
    partyId: cust.id,
    lines: [{ productId: prod.id, productName: prod.name, qty: 1, unitPriceMinor: toMinor("500"), unitCostMinor: toMinor("100"), discountMinor: 0, taxRate: 0 }],
    account: "Cash",
    paidMinor: 0,
  });

  const dues = computeDueReminders(book, "2026-12-23");
  assert.equal(dues.length, 1);
  assert.equal(dues[0].dueMinor, toMinor("500"));
  assert.equal(dues[0].ageDays, 13);

  const url = buildPaymentReminderUrl("9876543210", "INR", "Hi Riya, ₹500 pending");
  assert.match(url, /^https:\/\/wa\.me\/919876543210\?text=/);
  assert.ok(decodeURIComponent(url).includes("Hi Riya"));
});

test("Phase 4.2: CSV export escapes quotes and respects date range", () => {
  let book = createBook({ name: "Export Shop", currency: "INR" });
  book = addOrUpdateProduct(book, {
    name: 'Item "Deluxe"',
    sku: "OUD-E1",
    category: "General",
    unit: "pcs",
    costMinor: toMinor("100"),
    priceMinor: toMinor("500"),
    taxRate: 0,
    stock: 10,
    minStock: 1,
  });
  const prod = book.products[0];
  book = recordSaleOrOrder(book, {
    date: "2026-12-01",
    type: "Sale",
    channel: "In store",
    lines: [{ productId: prod.id, productName: prod.name, qty: 1, unitPriceMinor: toMinor("500"), unitCostMinor: toMinor("100"), discountMinor: 0, taxRate: 0 }],
    account: "Cash",
  });
  book = recordSaleOrOrder(book, {
    date: "2026-12-20",
    type: "Sale",
    channel: "WhatsApp",
    lines: [{ productId: prod.id, productName: prod.name, qty: 1, unitPriceMinor: toMinor("500"), unitCostMinor: toMinor("100"), discountMinor: 0, taxRate: 0 }],
    account: "UPI",
  });
  book = recordExpense(book, { date: "2026-12-20", category: "Bags", amountMinor: toMinor("50"), account: "Cash" });

  const csv = buildCsvExport(book, "sales", "2026-12-15", "2026-12-31");
  assert.ok(csv.startsWith("\uFEFF"));
  const lines = csv.trim().split("\n");
  assert.equal(lines.length, 2); // header + 1 sale in range
  assert.ok(lines[1].includes("2026-12-20"));
});

test("Phase 4.3: GST report groups monthly taxable value and tax by rate without inventing GSTIN/HSN", () => {
  let book = createBook({ name: "Tax Shop", currency: "INR", taxEnabled: true });
  book = addOrUpdateProduct(book, {
    name: "Item B",
    sku: "MST-T1",
    category: "General",
    unit: "pcs",
    costMinor: toMinor("100"),
    priceMinor: toMinor("1000"),
    taxRate: 18,
    stock: 10,
    minStock: 1,
  });
  const prod = book.products[0];
  book = recordSaleOrOrder(book, {
    date: "2026-12-10",
    type: "Sale",
    channel: "In store",
    lines: [{ productId: prod.id, productName: prod.name, qty: 1, unitPriceMinor: toMinor("1000"), unitCostMinor: toMinor("100"), discountMinor: 0, taxRate: 18 }],
    account: "UPI",
  });

  const rows = computeGstSummary(book, "2026-12");
  assert.equal(rows.length, 1);
  assert.equal(rows[0].taxRate, 18);
  assert.equal(rows[0].taxableMinor, toMinor("1000"));
  assert.equal(rows[0].taxMinor, toMinor("180"));
  assert.equal("gstin" in rows[0], false);
  assert.equal("hsn" in rows[0], false);
});

test("Phase 4.4 & 4.5: daily closing expected cash/UPI, product profit ranking, and repeat customers", () => {
  let book = createBook({ name: "Report Shop", currency: "INR" });
  book = addParty(book, { name: "Kabir", kind: "Customer" });
  book = addOrUpdateProduct(book, {
    name: "Item C",
    sku: "ROS-R1",
    category: "General",
    unit: "pcs",
    costMinor: toMinor("200"),
    priceMinor: toMinor("600"),
    taxRate: 0,
    stock: 20,
    minStock: 1,
  });
  const cust = book.parties[0];
  const prod = book.products[0];

  book = recordSaleOrOrder(book, {
    date: "2026-12-23",
    type: "Sale",
    channel: "In store",
    partyId: cust.id,
    lines: [{ productId: prod.id, productName: prod.name, qty: 2, unitPriceMinor: toMinor("600"), unitCostMinor: toMinor("200"), discountMinor: 0, taxRate: 0 }],
    account: "Cash",
  });
  book = recordSaleOrOrder(book, {
    date: "2026-12-23",
    type: "Sale",
    channel: "WhatsApp",
    partyId: cust.id,
    lines: [{ productId: prod.id, productName: prod.name, qty: 1, unitPriceMinor: toMinor("600"), unitCostMinor: toMinor("200"), discountMinor: 0, taxRate: 0 }],
    account: "UPI",
  });
  book = recordExpense(book, { date: "2026-12-23", category: "Tea", amountMinor: toMinor("100"), account: "Cash" });

  const expected = computeDailyClosingExpected(book, "2026-12-23");
  assert.equal(expected.expectedCashMinor, toMinor("1100")); // 1200 - 100
  assert.equal(expected.expectedUpiMinor, toMinor("600"));

  const perf = computeProductPerformance(book);
  assert.equal(perf[0].qtySold, 3);
  assert.equal(perf[0].profitMinor, toMinor("1200"));

  const repeats = computeRepeatCustomers(book);
  assert.equal(repeats.length, 1);
  assert.equal(repeats[0].orders, 2);
});
