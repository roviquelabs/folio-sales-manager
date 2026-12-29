import assert from "node:assert/strict";
import test from "node:test";
import { toMinor } from "../src/core/money.ts";
import {
  addOrUpdateProduct,
  createBook,
  deleteTransaction,
  recordPurchase,
  recordSaleOrOrder,
  restoreFromTrash,
  returnSale,
  updateSaleOrOrder,
} from "../src/core/ledger.ts";

test("Phase 5.1: purchase +5 adds stock; oversell requires confirm and supports negative stock", () => {
  let book = createBook({ name: "General Store", currency: "INR" });
  book = addOrUpdateProduct(book, {
    name: "Item A",
    sku: "ITM-A",
    category: "General",
    unit: "pcs",
    costMinor: toMinor("50"),
    priceMinor: toMinor("100"),
    taxRate: 0,
    stock: 0,
    minStock: 2,
  });
  const prod = book.products[0];

  // Purchase 5 -> stock +5
  book = recordPurchase(book, {
    date: "2026-12-26",
    lines: [{ productId: prod.id, productName: prod.name, qty: 5, unitPriceMinor: toMinor("50"), unitCostMinor: toMinor("50"), discountMinor: 0, taxRate: 0 }],
    account: "Cash",
  });
  assert.equal(book.products[0].stock, 5);

  // Oversell 8 without confirmation warns/throws
  assert.throws(() =>
    recordSaleOrOrder(book, {
      date: "2026-12-26",
      type: "Sale",
      channel: "In store",
      lines: [{ productId: prod.id, productName: prod.name, qty: 8, unitPriceMinor: toMinor("100"), unitCostMinor: toMinor("50"), discountMinor: 0, taxRate: 0 }],
      account: "Cash",
    }),
  );

  // Oversell 8 WITH allowOversell: true -> stock becomes -3
  book = recordSaleOrOrder(book, {
    date: "2026-12-26",
    type: "Sale",
    channel: "In store",
    lines: [{ productId: prod.id, productName: prod.name, qty: 8, unitPriceMinor: toMinor("100"), unitCostMinor: toMinor("50"), discountMinor: 0, taxRate: 0 }],
    account: "Cash",
    allowOversell: true,
  });
  const sale = book.transactions[0];
  assert.equal(book.products[0].stock, -3);

  // Edit sale 8 -> 6 => stock becomes -1 (corrected exactly once)
  book = updateSaleOrOrder(book, {
    id: sale.id,
    type: "Sale",
    channel: "In store",
    lines: [{ productId: prod.id, productName: prod.name, qty: 6, unitPriceMinor: toMinor("100"), unitCostMinor: toMinor("50"), discountMinor: 0, taxRate: 0 }],
    account: "Cash",
    allowOversell: true,
  });
  assert.equal(book.products[0].stock, -1);

  // Delete sale -> stock returns to 5
  book = deleteTransaction(book, sale.id);
  assert.equal(book.products[0].stock, 5);

  // Restore sale -> stock returns to -1 (with allowOversell safe)
  book = restoreFromTrash(book, book.trash![0].id);
  assert.equal(book.products[0].stock, -1);

  // Return sale -> stock returns to 5
  book = returnSale(book, sale.id);
  assert.equal(book.products[0].stock, 5);
});

test("Phase 5.2: defaultLowStock defaults to 2 and never overwrites existing per-item minStock", () => {
  let book = createBook({ name: "Alert Shop", currency: "INR" });
  assert.equal(book.profile.defaultLowStock, 2);

  // Item with explicit minStock=7 keeps 7
  book = addOrUpdateProduct(book, {
    name: "Item X",
    sku: "ITM-X",
    category: "General",
    unit: "pcs",
    costMinor: toMinor("10"),
    priceMinor: toMinor("20"),
    taxRate: 0,
    stock: 10,
    minStock: 7,
  });
  assert.equal(book.products[0].minStock, 7);

  // Changing profile defaultLowStock to 4 leaves existing Item X at 7
  book = {
    ...book,
    profile: { ...book.profile, defaultLowStock: 4 },
  };
  assert.equal(book.products.find((p) => p.sku === "ITM-X")!.minStock, 7);
});

test("Direct purchase: linkToStock=false keeps raw material out of products; linkToStock=true tracks stock and low-stock alert", () => {
  let book = createBook({ name: "Workshop", currency: "INR" });
  book = { ...book, profile: { ...book.profile, defaultLowStock: 3 } };

  // 1. Raw material / purchase only -> must NOT appear in products, name kept in note
  book = recordPurchase(book, {
    lines: [],
    directItemName: "Packing Tape",
    directQty: 4,
    directAmountMinor: toMinor("400"),
    linkToStock: false,
    account: "Cash",
    paidMinor: toMinor("400"),
  });
  assert.equal(book.products.length, 0);
  assert.ok(book.transactions[0].note?.includes("Packing Tape"));
  assert.ok(book.transactions[0].note?.includes("4 pcs"));

  // 2. User chooses "Yes, add to Products" -> added with stock, cost, selling price, and low-stock limit
  book = recordPurchase(book, {
    lines: [],
    directItemName: "Finished Mug",
    directQty: 5,
    directAmountMinor: toMinor("500"),
    linkToStock: true,
    minStock: 3,
    sellingPriceMinor: toMinor("250"),
    account: "Cash",
    paidMinor: toMinor("500"),
  });
  assert.equal(book.products.length, 1);
  const mug = book.products[0];
  assert.equal(mug.name, "Finished Mug");
  assert.equal(mug.category, "General");
  assert.equal(mug.stock, 5);
  assert.equal(mug.costMinor, toMinor("100"));
  assert.equal(mug.priceMinor, toMinor("250"));
  assert.equal(mug.minStock, 3);
  assert.equal(mug.trackStock, true);
});
