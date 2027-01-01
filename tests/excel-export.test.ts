import assert from "node:assert/strict";
import test from "node:test";
import {
  addOrUpdateProduct,
  createBook,
  recordExpense,
  recordPurchase,
  recordSaleOrOrder,
} from "../src/core/ledger.ts";
import {
  buildLedgerWorkbookSheets,
  buildXlsxBytes,
} from "../src/core/excelExport.ts";
import type { Channel } from "../src/core/types.ts";

test("buildLedgerWorkbookSheets generates all 8 tabs with normalized channels", () => {
  let book = createBook({ name: "Odour Studio", currency: "INR" });
  book = addOrUpdateProduct(book, {
    name: "Item <One>",
    sku: "ITM-1",
    category: "General",
    unit: "pcs",
    costMinor: 10000,
    priceMinor: 25000,
    taxRate: 0,
    stock: 10,
    minStock: 2,
    trackStock: true,
  });
  const p = book.products[0];
  book = recordSaleOrOrder(book, {
    type: "Sale",
    channel: "Amazon" as Channel,
    customerName: "=SUM(A1)",
    lines: [
      {
        productId: p.id,
        productName: p.name,
        qty: 2,
        unitPriceMinor: p.priceMinor,
        unitCostMinor: p.costMinor,
        taxRate: 0,
        discountMinor: 0,
      },
    ],
    account: "Bank",
    paidMinor: 50000,
  });
  book = recordPurchase(book, {
    supplierName: "Acme Supply",
    lines: [
      {
        productId: p.id,
        productName: p.name,
        qty: 5,
        unitPriceMinor: p.costMinor,
        unitCostMinor: p.costMinor,
        taxRate: 0,
        discountMinor: 0,
      },
    ],
    account: "Bank",
    paidMinor: 50000,
  });
  book = recordExpense(book, {
    category: "Rent",
    amountMinor: 10000,
    account: "Cash",
  });

  const sheets = buildLedgerWorkbookSheets(book);
  assert.deepEqual(
    sheets.map((s) => s.name),
    ["Summary", "Sales", "Purchases", "Expenses", "Payments", "Products", "Customers", "Suppliers"],
  );
  const salesSheet = sheets.find((s) => s.name === "Sales")!;
  assert.equal(salesSheet.rows.length, 1);
  // Legacy "Amazon" normalized to "Ecommerce"
  assert.equal(salesSheet.rows[0][5], "Ecommerce");

  const bytes = buildXlsxBytes(sheets);
  // Valid PKZIP local file header signature (PK\x03\x04)
  assert.equal(bytes[0], 0x50);
  assert.equal(bytes[1], 0x4b);
  assert.equal(bytes[2], 0x03);
  assert.equal(bytes[3], 0x04);
  const text = new TextDecoder().decode(bytes);
  // XML escaped and formula injection neutralized
  assert.ok(text.includes("Item &lt;One&gt;"));
  assert.ok(text.includes("&apos;=SUM(A1)"));
});
