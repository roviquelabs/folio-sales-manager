import assert from "node:assert/strict";
import test from "node:test";
import { addOrUpdateProduct, computeSummary, createBook, recordSaleOrOrder } from "../src/core/ledger.ts";
import { CHANNELS, normalizeChannel, type Channel } from "../src/core/types.ts";

test("CHANNELS replaces Amazon and Meesho with unified Ecommerce", () => {
  assert.ok(CHANNELS.includes("Ecommerce"));
  assert.ok(!CHANNELS.includes("Amazon" as Channel));
  assert.ok(!CHANNELS.includes("Meesho" as Channel));
});

test("normalizeChannel maps legacy Amazon/Meesho variants to Ecommerce", () => {
  assert.equal(normalizeChannel("Amazon"), "Ecommerce");
  assert.equal(normalizeChannel("amazon"), "Ecommerce");
  assert.equal(normalizeChannel("Meesho"), "Ecommerce");
  assert.equal(normalizeChannel(" meesho "), "Ecommerce");
  assert.equal(normalizeChannel("e-commerce"), "Ecommerce");
  assert.equal(normalizeChannel("Ecommerce"), "Ecommerce");
  assert.equal(normalizeChannel("Instagram"), "Instagram");
  assert.equal(normalizeChannel("WhatsApp"), "WhatsApp");
  assert.equal(normalizeChannel(undefined), "In store");
});

test("computeSummary aggregates legacy Amazon and Meesho sales under Ecommerce without losing totals", () => {
  let book = createBook({ name: "Test", currency: "INR" });
  book = addOrUpdateProduct(book, {
    name: "Item A",
    sku: "ITM-A",
    category: "General",
    unit: "pcs",
    costMinor: 10000,
    priceMinor: 20000,
    taxRate: 0,
    stock: 10,
    minStock: 2,
    trackStock: true,
  });
  const prod = book.products[0];
  const lines = [
    {
      productId: prod.id,
      productName: prod.name,
      qty: 1,
      unitPriceMinor: prod.priceMinor,
      unitCostMinor: prod.costMinor,
      taxRate: 0,
      discountMinor: 0,
    },
  ];
  book = recordSaleOrOrder(book, { type: "Sale", channel: "Amazon" as Channel, lines, account: "Bank", paidMinor: 20000 });
  book = recordSaleOrOrder(book, { type: "Sale", channel: "Meesho" as Channel, lines, account: "Bank", paidMinor: 20000 });
  const summary = computeSummary(book);
  const ecom = summary.channels.find(([ch]) => ch === "Ecommerce");
  assert.ok(ecom);
  assert.equal(ecom[1], 40000);
  assert.equal(summary.revenueMinor, 40000);
});
