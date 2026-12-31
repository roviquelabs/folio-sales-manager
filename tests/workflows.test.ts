import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  compareDate,
  compareNumber,
  compareText,
  loadSortPref,
  loadViewPref,
  saveSortPref,
  saveViewPref,
  stableSort,
  type KeyValueStorage,
} from "../src/core/preferences.ts";
import {
  addOrUpdateProduct,
  computeSummary,
  createBook,
  recordPurchase,
  recordSaleOrOrder,
  returnSale,
} from "../src/core/ledger.ts";
import { buildStockMovements } from "../src/core/stockLedger.ts";
import {
  cancelAccountTransfer,
  createAccountTransfer,
  updateAccountTransfer,
} from "../src/core/transfers.ts";
import {
  createPurchaseOrder,
  recordPoDelivery,
  recordPoReturn,
} from "../src/core/purchaseOrders.ts";
import {
  applyCsvImport,
  autoMapCsvColumns,
  parseCsvText,
  validateCsvRows,
} from "../src/core/csvImport.ts";

function makeMemoryStorage(): KeyValueStorage {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
  };
}

describe("Global Sorting & Preferences", () => {
  it("sorts text locale-aware, numbers safely, and preserves stability without mutating input", () => {
    const input = [
      { id: 1, name: "beta", amount: 200, date: "2026-01-01" },
      { id: 2, name: "Alpha", amount: 100, date: "2026-01-02" },
      { id: 3, name: "alpha", amount: 100, date: "2026-01-02" },
      { id: 4, name: "", amount: null as unknown as number, date: "" },
    ];
    const snapshot = [...input];

    const byName = stableSort(input, (a, b) => compareText(a.name, b.name));
    assert.deepEqual(byName.map((x) => x.id), [2, 3, 1, 4]); // stable & empty last
    assert.deepEqual(input, snapshot); // non-mutating

    const byAmountDesc = stableSort(input, (a, b) => compareNumber(a.amount, b.amount, true));
    assert.deepEqual(byAmountDesc.map((x) => x.id), [1, 2, 3, 4]);

    const byDateAsc = stableSort(input, (a, b) => compareDate(a.date, b.date, false));
    assert.deepEqual(byDateAsc.map((x) => x.id), [1, 2, 3, 4]);
  });

  it("persists sort and view preferences independently per screen", () => {
    const store = makeMemoryStorage();
    saveSortPref("products.sort", "name_asc", store);
    saveSortPref("sales.sort", "amount_desc", store);
    saveViewPref("products.view", "grid", store);
    saveViewPref("stockMovements.view", "table", store);

    assert.equal(loadSortPref("products.sort", store), "name_asc");
    assert.equal(loadSortPref("sales.sort", store), "amount_desc");
    assert.equal(loadSortPref("expenses.sort", store), "newest");
    assert.equal(loadViewPref("products.view", "list", ["list", "grid", "table"], store), "grid");
    assert.equal(loadViewPref("stockMovements.view", "list", ["list", "table"], store), "table");
  });
});

describe("Account Transfers", () => {
  it("debits source, credits destination, keeps total cash unchanged, and blocks invalid/duplicate transfers", () => {
    let book = createBook({ name: "Transfer Demo", currency: "INR" });
    book = addOrUpdateProduct(book, {
      name: "Widget",
      sku: "WDG-1",
      category: "General",
      unit: "pcs",
      costMinor: 10000,
      priceMinor: 20000,
      taxRate: 0,
      stock: 5,
      minStock: 1,
    });
    const prod = book.products[0];
    book = recordSaleOrOrder(book, {
      type: "Sale",
      channel: "In store",
      date: "2026-12-30",
      lines: [
        {
          productId: prod.id,
          productName: prod.name,
          qty: 2,
          unitPriceMinor: 20000,
          unitCostMinor: 10000,
          discountMinor: 0,
          taxRate: 0,
        },
      ],
      account: "Cash",
      paidMinor: 40000,
    });

    const before = computeSummary(book, "all");
    assert.equal(before.walletBalances.Cash, 40000);
    assert.equal(before.walletBalances.Bank, 0);

    // Same account rejected
    assert.throws(() =>
      createAccountTransfer(book, {
        fromAccount: "Cash",
        toAccount: "Cash",
        amountMinor: 10000,
      }),
    );

    // Insufficient balance rejected
    assert.throws(() =>
      createAccountTransfer(book, {
        fromAccount: "Bank",
        toAccount: "Cash",
        amountMinor: 5000,
      }),
    );

    // Valid transfer Cash -> Bank
    book = createAccountTransfer(book, {
      fromAccount: "Cash",
      toAccount: "Bank",
      amountMinor: 15000,
      date: "2026-12-30",
      note: "Cash deposit",
      idempotencyKey: "dep-1",
    });

    // Duplicate rejected
    assert.throws(() =>
      createAccountTransfer(book, {
        fromAccount: "Cash",
        toAccount: "Bank",
        amountMinor: 15000,
        date: "2026-12-30",
        idempotencyKey: "dep-1",
      }),
    );

    const after = computeSummary(book, "all");
    assert.equal(after.walletBalances.Cash, 25000);
    assert.equal(after.walletBalances.Bank, 15000);
    assert.equal(after.cashTotalMinor, before.cashTotalMinor);
    assert.equal(after.revenueMinor, before.revenueMinor);
    assert.equal(after.expensesMinor, before.expensesMinor);

    // Edit transfer amount
    const trfId = book.transfers![0].id;
    book = updateAccountTransfer(book, trfId, { amountMinor: 10000 });
    const edited = computeSummary(book, "all");
    assert.equal(edited.walletBalances.Cash, 30000);
    assert.equal(edited.walletBalances.Bank, 10000);

    // Cancel transfer restores original wallet balances
    book = cancelAccountTransfer(book, trfId);
    const cancelled = computeSummary(book, "all");
    assert.equal(cancelled.walletBalances.Cash, 40000);
    assert.equal(cancelled.walletBalances.Bank, 0);
  });
});

describe("Purchase Orders, Partial Deliveries & Returns", () => {
  it("supports multiple partial deliveries, prevents duplicate posting, validates returns, and updates stock ledger", () => {
    let book = createBook({ name: "PO Demo", currency: "INR" });
    book = addOrUpdateProduct(book, {
      name: "Gadget",
      sku: "GDG-1",
      category: "General",
      unit: "pcs",
      costMinor: 5000,
      priceMinor: 9000,
      taxRate: 0,
      stock: 0,
      minStock: 2,
    });
    const prod = book.products[0];

    book = createPurchaseOrder(book, {
      supplierName: "Acme Supply",
      date: "2026-12-20",
      lines: [{ productId: prod.id, orderedQty: 10, unitCostMinor: 5000 }],
    });
    const poId = book.purchaseOrders![0].id;
    const lineId = book.purchaseOrders![0].lines[0].id;

    // First partial delivery (+4)
    book = recordPoDelivery(book, poId, {
      date: "2026-12-21",
      items: [{ lineId, qty: 4 }],
      idempotencyKey: "del-1",
    });
    assert.equal(book.products[0].stock, 4);
    assert.equal(book.purchaseOrders![0].status, "Partial");

    // Duplicate delivery blocked
    assert.throws(() =>
      recordPoDelivery(book, poId, {
        date: "2026-12-21",
        items: [{ lineId, qty: 4 }],
        idempotencyKey: "del-1",
      }),
    );

    // Second delivery (+6) completes PO
    book = recordPoDelivery(book, poId, {
      date: "2026-12-22",
      items: [{ lineId, qty: 6 }],
      idempotencyKey: "del-2",
    });
    assert.equal(book.products[0].stock, 10);
    assert.equal(book.purchaseOrders![0].status, "Received");

    // Return more than received fails
    assert.throws(() =>
      recordPoReturn(book, poId, {
        date: "2026-12-23",
        items: [{ lineId, qty: 11 }],
      }),
    );

    // Valid purchase return (-2)
    book = recordPoReturn(book, poId, {
      date: "2026-12-23",
      items: [{ lineId, qty: 2 }],
    });
    assert.equal(book.products[0].stock, 8);

    const movements = buildStockMovements(book);
    assert.equal(movements.length, 3);
    assert.equal(movements[0].kind, "purchase_return");
    assert.equal(movements[0].previousQty, 10);
    assert.equal(movements[0].newQty, 8);
  });
});

describe("Stock Movement Ledger running quantities", () => {
  it("tracks previousQty and newQty accurately across purchase, sale, and return", () => {
    let book = createBook({ name: "Ledger Demo", currency: "INR" });
    book = addOrUpdateProduct(book, {
      name: "Bottle",
      sku: "BTL-1",
      category: "General",
      unit: "pcs",
      costMinor: 1000,
      priceMinor: 2000,
      taxRate: 0,
      stock: 0,
      minStock: 1,
    });
    const prod = book.products[0];
    book = recordPurchase(book, {
      date: "2026-12-01",
      lines: [
        {
          productId: prod.id,
          productName: prod.name,
          qty: 5,
          unitPriceMinor: 1000,
          unitCostMinor: 1000,
          discountMinor: 0,
          taxRate: 0,
        },
      ],
      account: "Bank",
      paidMinor: 5000,
    });
    book = recordSaleOrOrder(book, {
      type: "Sale",
      channel: "In store",
      date: "2026-12-02",
      lines: [
        {
          productId: prod.id,
          productName: prod.name,
          qty: 3,
          unitPriceMinor: 2000,
          unitCostMinor: 1000,
          discountMinor: 0,
          taxRate: 0,
        },
      ],
      account: "Cash",
      paidMinor: 6000,
    });
    const saleId = book.transactions.find((t) => t.type === "Sale")!.id;
    book = returnSale(book, saleId, { mode: "refund", account: "Cash" });

    const movements = buildStockMovements(book);
    // Oldest -> newest: +5 (0->5), -3 (5->2), +3 (2->5)
    const asc = [...movements].reverse();
    assert.equal(asc.length, 3);
    assert.equal(asc[0].previousQty, 0);
    assert.equal(asc[0].newQty, 5);
    assert.equal(asc[1].previousQty, 5);
    assert.equal(asc[1].newQty, 2);
    assert.equal(asc[2].previousQty, 2);
    assert.equal(asc[2].newQty, 5);
  });
});

describe("Validated CSV Import Wizard", () => {
  it("parses quoted CSV, validates required/duplicate/invalid rows, and imports only valid rows", () => {
    const csv = [
      'Name,SKU,Price,Cost,Stock',
      '"Item One, Deluxe",SKU-1,199.50,100,10',
      'Bad Item,SKU-2,not-a-number,50,5',
      'Duplicate SKU,SKU-1,250,100,3',
      'Item Three,SKU-3,300,150,7',
    ].join("\n");

    const parsed = parseCsvText(csv);
    assert.equal(parsed.rows.length, 4);
    assert.equal(parsed.rows[0][0], "Item One, Deluxe");

    const map = autoMapCsvColumns("products", parsed.headers);
    const book = createBook({ name: "CSV Demo", currency: "INR" });
    const validated = validateCsvRows("products", parsed.rows, map, book);

    assert.equal(validated[0].status, "valid");
    assert.equal(validated[1].status, "invalid");
    assert.equal(validated[2].status, "duplicate");
    assert.equal(validated[3].status, "valid");

    const res = applyCsvImport("products", validated, book);
    assert.equal(res.imported, 2);
    assert.equal(res.skipped, 1);
    assert.equal(res.failed, 1);
    assert.equal(res.book.products.length, 2);
    assert.equal(res.book.products[0].priceMinor, 19950);
  });
});
