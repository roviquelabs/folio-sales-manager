import assert from "node:assert/strict";
import { test } from "node:test";
import {
  addOrUpdateProduct,
  addProductWithVariants,
  createBook,
  recordSaleOrOrder,
  returnSale,
} from "../src/core/ledger.ts";
import { toMinor } from "../src/core/money.ts";
import {
  filterProductsByStockAndQuery,
  groupProductsByParent,
} from "../src/core/variants.ts";

test("Variants: create 2 variants and 10 variants, sell one, return, and preserve isolation", () => {
  let book = createBook({ name: "Electronics", currency: "INR" });

  // 2 variants
  book = addProductWithVariants(book, {
    name: "Phone T1",
    category: "Electronics",
    unit: "pcs",
    variants: [
      { variant: "6GB / 128GB", costMinor: toMinor("11000"), priceMinor: toMinor("13999"), stock: 5, minStock: 2 },
      { variant: "8GB / 128GB", costMinor: toMinor("12000"), priceMinor: toMinor("14999"), stock: 3, minStock: 2 },
    ],
  });
  assert.equal(book.products.length, 2);
  const v6 = book.products.find((p) => p.variant === "6GB / 128GB")!;
  const v8 = book.products.find((p) => p.variant === "8GB / 128GB")!;
  assert.notEqual(v6.sku, v8.sku);

  // Sell 2 units of 8GB/128GB ONLY
  book = recordSaleOrOrder(book, {
    date: "2026-12-29",
    type: "Sale",
    channel: "In store",
    customerName: "Buyer",
    lines: [
      {
        productId: v8.id,
        productName: `${v8.name} · ${v8.variant}`,
        qty: 2,
        unitPriceMinor: v8.priceMinor,
        unitCostMinor: v8.costMinor,
        discountMinor: 0,
        taxRate: 0,
      },
    ],
    account: "UPI",
    paidMinor: toMinor("29998"),
  });

  // Verify ONLY v8 decreased; v6 untouched
  assert.equal(book.products.find((p) => p.id === v8.id)!.stock, 1);
  assert.equal(book.products.find((p) => p.id === v6.id)!.stock, 5);

  // Edit v8 selling price -> historical sale snapshot MUST remain ₹29,998
  book = addOrUpdateProduct(book, {
    id: v8.id,
    name: v8.name,
    variant: v8.variant,
    sku: v8.sku,
    category: v8.category,
    unit: v8.unit,
    costMinor: v8.costMinor,
    priceMinor: toMinor("15999"),
    taxRate: 0,
    stock: 1,
    minStock: 2,
  });
  const sale = book.transactions[0];
  assert.equal(sale.totalMinor, toMinor("29998"));
  assert.equal(sale.lines[0].unitPriceMinor, toMinor("14999"));

  // Return sale -> restores ONLY v8 back to 3
  book = returnSale(book, sale.id, { mode: "refund", account: "UPI" });
  assert.equal(book.products.find((p) => p.id === v8.id)!.stock, 3);
  assert.equal(book.products.find((p) => p.id === v6.id)!.stock, 5);

  // 10 variants on another product (clothing/shoes/universal)
  book = addProductWithVariants(book, {
    name: "Shoe Runner",
    category: "Footwear",
    unit: "pair",
    variants: Array.from({ length: 10 }, (_, i) => ({
      variant: `Size ${i + 5}`,
      costMinor: toMinor("800"),
      priceMinor: toMinor("1500"),
      stock: i === 0 ? 0 : i === 1 ? 1 : 6,
      minStock: 2,
    })),
  });
  assert.equal(book.products.length, 12);

  // Grouping summary
  const groups = groupProductsByParent(book.products);
  const runnerGroup = groups.find((g) => g.parentName === "Shoe Runner")!;
  assert.equal(runnerGroup.hasMultipleVariants, true);
  assert.equal(runnerGroup.variants.length, 10);
  assert.equal(runnerGroup.outOfStockCount, 1);
  assert.equal(runnerGroup.lowStockCount, 1);
  assert.equal(runnerGroup.totalStock, 0 + 1 + 8 * 6);

  // Filtering & SKU search
  assert.equal(filterProductsByStockAndQuery(book.products, "", "out_of_stock").length, 1);
  assert.equal(filterProductsByStockAndQuery(book.products, "", "low_stock").length, 1);
  assert.equal(filterProductsByStockAndQuery(book.products, v8.sku, "all").length, 1);

  // Non-variant legacy product still works cleanly
  book = addOrUpdateProduct(book, {
    name: "Plain Notebook",
    sku: "NB-01",
    category: "Stationery",
    unit: "pcs",
    costMinor: toMinor("50"),
    priceMinor: toMinor("100"),
    taxRate: 0,
    stock: 10,
    minStock: 2,
  });
  const nbGroup = groupProductsByParent(book.products).find((g) => g.parentName === "Plain Notebook")!;
  assert.equal(nbGroup.hasMultipleVariants, false);
  assert.equal(nbGroup.totalStock, 10);
});
