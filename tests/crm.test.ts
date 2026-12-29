import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildCustomerCallUrl,
  computeCustomerCrm,
  sortAndFilterCustomers,
  type CustomerCrmSummary,
} from "../src/core/crm.ts";
import {
  addOrUpdateProduct,
  computeCustomerLedgers,
  createBook,
  recordSaleOrOrder,
  returnSale,
  settleTransaction,
} from "../src/core/ledger.ts";
import { toMinor } from "../src/core/money.ts";

test("CRM: segments VIP, Regular, New, Inactive, and Due accurately with configurable inactivity", () => {
  let book = createBook({ name: "CRM Shop", currency: "INR" });
  book = addOrUpdateProduct(book, {
    name: "CRM Item",
    sku: "CRM-1",
    category: "General",
    unit: "pcs",
    costMinor: toMinor("100"),
    priceMinor: toMinor("500"),
    taxRate: 0,
    stock: 100,
    minStock: 2,
  });
  const p = book.products[0];
  const makeLine = (qty: number, price: string) => [
    {
      productId: p.id,
      productName: p.name,
      qty,
      unitPriceMinor: toMinor(price),
      unitCostMinor: toMinor("100"),
      discountMinor: 0,
      taxRate: 0,
    },
  ];

  // VIP customer: 2 sales totaling ₹6,000 in last 10 days
  book = recordSaleOrOrder(book, {
    date: "2026-12-20",
    type: "Sale",
    channel: "In store",
    customerName: "VIP Buyer",
    customerPhone: "9876543210",
    lines: makeLine(1, "3000"),
    account: "Cash",
    paidMinor: toMinor("3000"),
  });
  book = recordSaleOrOrder(book, {
    date: "2026-12-26",
    type: "Sale",
    channel: "In store",
    customerName: "VIP Buyer",
    lines: makeLine(1, "3000"),
    account: "UPI",
    paidMinor: toMinor("2000"),
  });

  // Inactive customer: last sale 45 days ago
  book = recordSaleOrOrder(book, {
    date: "2026-11-14",
    type: "Sale",
    channel: "In store",
    customerName: "Old Buyer",
    lines: makeLine(1, "500"),
    account: "Cash",
    paidMinor: toMinor("500"),
  });

  // New customer: 1 sale today
  book = recordSaleOrOrder(book, {
    date: "2026-12-29",
    type: "Sale",
    channel: "In store",
    customerName: "New Buyer",
    lines: makeLine(1, "400"),
    account: "Cash",
    paidMinor: toMinor("400"),
  });

  // Record a payment on VIP's partial sale
  const partialSale = book.transactions.find(
    (t) => t.type === "Sale" && t.partyName === "VIP Buyer" && t.paidMinor < t.totalMinor,
  )!;
  book = settleTransaction(book, partialSale.id, toMinor("500"), "UPI");

  // Record a return on New Buyer's sale
  const newSale = book.transactions.find((t) => t.partyName === "New Buyer")!;
  book = returnSale(book, newSale.id, { mode: "refund", account: "Cash" });

  const ledgers = computeCustomerLedgers(book);
  const crmMap = new Map<string, CustomerCrmSummary>(
    ledgers.map((l) => [l.key, computeCustomerCrm(book, l, { todayIso: "2026-12-29", inactiveDays: 30 })]),
  );

  const vip = ledgers.find((l) => l.name === "VIP Buyer")!;
  const vipCrm = crmMap.get(vip.key)!;
  assert.equal(vipCrm.segment, "VIP");
  assert.equal(vipCrm.hasDue, true);
  assert.equal(vipCrm.avgOrderValueMinor, toMinor("3000"));
  assert.equal(vipCrm.firstSaleDate, "2026-12-20");
  assert.equal(vipCrm.lastSaleDate, "2026-12-26");
  assert.equal(vipCrm.purchaseFrequencyDays, 6);
  assert.ok(vipCrm.timeline.some((e) => e.kind === "sale"));
  assert.ok(vipCrm.timeline.some((e) => e.kind === "payment"));

  const old = ledgers.find((l) => l.name === "Old Buyer")!;
  assert.equal(crmMap.get(old.key)!.segment, "Inactive");

  // With inactiveDays=60, Old Buyer is NOT inactive
  const oldCrm60 = computeCustomerCrm(book, old, { todayIso: "2026-12-29", inactiveDays: 60 });
  assert.equal(oldCrm60.segment, "New");

  // Filtering and sorting
  const dueOnly = sortAndFilterCustomers(ledgers, crmMap, "Due", "highest_due");
  assert.equal(dueOnly.length, 1);
  assert.equal(dueOnly[0].name, "VIP Buyer");

  // Call URL helper never invents contact info
  assert.equal(buildCustomerCallUrl(vip.phone), "tel:9876543210");
  assert.equal(buildCustomerCallUrl(undefined), null);
  assert.equal(buildCustomerCallUrl("123"), null);
});
