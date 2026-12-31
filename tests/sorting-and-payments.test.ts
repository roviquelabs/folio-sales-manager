import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  compareText,
  loadSortPref,
  loadViewPref,
  saveSortPref,
  saveViewPref,
  stableSort,
  type KeyValueStorage,
} from "../src/core/preferences.ts";
import { groupProductsByParent } from "../src/core/variants.ts";
import { computeCustomerCrm, sortAndFilterCustomers } from "../src/core/crm.ts";
import { computeCustomerLedgers, createBook, addOrUpdateProduct, recordSaleOrOrder } from "../src/core/ledger.ts";
import { getInvoiceUpiUri, isCurrencyUpiCompatible } from "../src/core/upi.ts";
import { buildInvoicePDF } from "../src/core/pdf.ts";
import type { BusinessProfile, Product, Transaction } from "../src/core/types.ts";

function makeStore(): KeyValueStorage {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => {
      m.set(k, v);
    },
  };
}

function makeProduct(id: string, name: string, stock = 5, priceMinor = 10000): Product {
  return {
    id,
    name,
    sku: `SKU-${id}`,
    category: "General",
    unit: "pcs",
    costMinor: Math.round(priceMinor / 2),
    priceMinor,
    taxRate: 0,
    stock,
    minStock: 1,
    trackStock: true,
    updatedAt: "2026-12-31T00:00:00Z",
  };
}

describe("Real Alphabetical Sorting Through groupProductsByParent", () => {
  it("preserves exact A-Z and Z-A order on mixed-case and numeric names", () => {
    const names = ["Zulu", "Apple", "mango", "Banana", "Product 10", "Product 2", "Alpha"];
    const products = names.map((n, i) => makeProduct(String(i + 1), n));
    const originalIds = products.map((p) => p.id);

    const ascSorted = stableSort(products, (a, b) => compareText(a.name, b.name));
    const ascGroups = groupProductsByParent(products, ascSorted);
    assert.deepEqual(
      ascGroups.map((g) => g.parentName),
      ["Alpha", "Apple", "Banana", "mango", "Product 2", "Product 10", "Zulu"],
    );

    const descSorted = stableSort(products, (a, b) => compareText(b.name, a.name));
    const descGroups = groupProductsByParent(products, descSorted);
    assert.deepEqual(
      descGroups.map((g) => g.parentName),
      ["Zulu", "Product 10", "Product 2", "mango", "Banana", "Apple", "Alpha"],
    );

    // Original array is never mutated
    assert.deepEqual(products.map((p) => p.id), originalIds);
  });

  it("handles leading/trailing spaces, empty names, duplicate names, and pagination after sort", () => {
    const products = [
      makeProduct("1", "  Zebra "),
      makeProduct("2", ""),
      makeProduct("3", "Beta"),
      makeProduct("4", "alpha"),
      makeProduct("5", "Beta"),
    ];
    const ascSorted = stableSort(products, (a, b) => compareText(a.name, b.name));
    const groups = groupProductsByParent(products, ascSorted);
    // Empty name sorts last; duplicate Betas remain stable in original order (3 before 5)
    assert.deepEqual(
      groups.map((g) => g.variants[0].id),
      ["4", "3", "5", "1", "2"],
    );
    // Page 1 of size 2 must be alpha + Beta (NOT unsorted Zebra + "")
    assert.deepEqual(groups.slice(0, 2).map((g) => g.variants[0].id), ["4", "3"]);
  });
});

describe("Customer A-Z and Z-A Sorting", () => {
  it("sorts customers alphabetically with locale-aware numeric ordering", () => {
    let book = createBook({ name: "Cust Sort Demo", currency: "INR" });
    book = addOrUpdateProduct(book, {
      name: "Item",
      sku: "ITM-1",
      category: "General",
      unit: "pcs",
      costMinor: 100,
      priceMinor: 200,
      taxRate: 0,
      stock: 100,
      minStock: 1,
    });
    const prod = book.products[0];
    for (const customerName of ["Zulu", "apple", "Customer 10", "Customer 2", "Banana"]) {
      book = recordSaleOrOrder(book, {
        type: "Sale",
        channel: "In store",
        customerName,
        date: "2026-12-30",
        lines: [{
          productId: prod.id,
          productName: prod.name,
          qty: 1,
          unitPriceMinor: 200,
          unitCostMinor: 100,
          discountMinor: 0,
          taxRate: 0,
        }],
        account: "Cash",
        paidMinor: 200,
      });
    }
    const ledgers = computeCustomerLedgers(book);
    const crmMap = new Map(ledgers.map((l) => [l.key, computeCustomerCrm(book, l)]));
    const asc = sortAndFilterCustomers(ledgers, crmMap, "All", "name_asc");
    assert.deepEqual(
      asc.map((c) => c.name),
      ["apple", "Banana", "Customer 2", "Customer 10", "Zulu"],
    );
    const desc = sortAndFilterCustomers(ledgers, crmMap, "All", "name_desc");
    assert.deepEqual(
      desc.map((c) => c.name),
      ["Zulu", "Customer 10", "Customer 2", "Banana", "apple"],
    );
  });
});

describe("Per-Screen Sort & View Preferences", () => {
  it("isolates invalid localStorage values and keeps screens independent", () => {
    const store = makeStore();
    store.setItem("folio.pref.products.sort", "invalid_garbage_value");
    assert.equal(loadSortPref("products.sort", store), "newest");

    saveSortPref("products.sort", "name_asc", store);
    saveSortPref("suppliers.sort", "name_desc", store);
    saveViewPref("products.view", "grid", store);

    assert.equal(loadSortPref("products.sort", store), "name_asc");
    assert.equal(loadSortPref("suppliers.sort", store), "name_desc");
    assert.equal(loadViewPref("products.view", "list", ["list", "grid", "table"], store), "grid");
  });
});

describe("International Currency & UPI Restrictions + Bank Details PDF", () => {
  const baseTx: Transaction = {
    id: "tx_int",
    type: "Sale",
    number: "INV-INT-1",
    date: "2026-12-31",
    lines: [{
      productId: "p1",
      productName: "Sample Item",
      qty: 1,
      unitPriceMinor: 50000,
      unitCostMinor: 20000,
      discountMinor: 0,
      taxRate: 0,
    }],
    subtotalMinor: 50000,
    discountMinor: 0,
    taxMinor: 0,
    shippingChargedMinor: 0,
    courierCostMinor: 0,
    commissionMinor: 0,
    packagingCostMinor: 0,
    totalMinor: 50000,
    paidMinor: 0,
    cogsMinor: 20000,
    account: "Bank",
    status: "Credit",
    note: "",
    createdAt: "2026-12-31T00:00:00Z",
    updatedAt: "2026-12-31T00:00:00Z",
  };

  it("only generates UPI QR for INR invoices and disables it for USD, EUR, GBP", () => {
    assert.equal(isCurrencyUpiCompatible("INR"), true);
    assert.equal(isCurrencyUpiCompatible("USD"), false);
    assert.equal(isCurrencyUpiCompatible("EUR"), false);
    assert.equal(isCurrencyUpiCompatible("GBP"), false);

    const make = (currency: string): BusinessProfile => ({
      id: "b1",
      name: "Global Shop",
      businessType: "Retail",
      currency,
      taxEnabled: false,
      upiQrEnabled: true,
      upiId: "global@okaxis",
      updatedAt: "2026-12-31T00:00:00Z",
    });

    assert.ok(getInvoiceUpiUri(make("INR"), baseTx)?.startsWith("upi://pay?"));
    assert.equal(getInvoiceUpiUri(make("USD"), baseTx), null);
    assert.equal(getInvoiceUpiUri(make("EUR"), baseTx), null);
    assert.equal(getInvoiceUpiUri(make("GBP"), baseTx), null);
  });

  it("renders international bank transfer details and thank-you note in invoice PDF cleanly", async () => {
    const profile: BusinessProfile = {
      id: "b2",
      name: "Acme Exports Ltd",
      businessType: "Wholesale",
      currency: "USD",
      country: "United States",
      taxEnabled: false,
      bankEnabled: true,
      bankAccountHolder: "Acme Exports Ltd",
      bankName: "First Global Bank",
      bankAccountNumber: "1234567890",
      bankSwift: "FGBKUS33",
      bankIban: "US00FGBK1234567890",
      bankRoutingCode: "021000021",
      thankYouEnabled: true,
      thankYouMessage: "Thank you for partnering with Acme Exports Ltd!",
      updatedAt: "2026-12-31T00:00:00Z",
    };

    const doc = await buildInvoicePDF(profile, baseTx);
    const bytes = doc.output("arraybuffer");
    assert.ok(bytes.byteLength > 2000);
  });
});
