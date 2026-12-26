import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import test from "node:test";
import { toMinor } from "../src/core/money.ts";
import { migrateBookToV2 } from "../src/core/migration.ts";
import type { LedgerBook } from "../src/core/types.ts";
import { decodeCompact, encodeCompact } from "../src/storage/compact.ts";
import {
  listLocalBooks,
  listPreMigrationBackups,
  restorePreMigrationBackup,
  saveLocalBook,
} from "../src/storage/idb.ts";
import { syncBookNow, type DriveFileMeta, type DriveTransport } from "../src/storage/drive.ts";
import {
  addOrUpdateProduct,
  addParty,
  applyCustomerCredit,
  computeCustomerLedgers,
  computeSummary,
  createBook,
  deleteTransaction,
  getCustomerCreditBalance,
  recordPurchase,
  recordSaleOrOrder,
  refundCustomerCredit,
  restoreFromTrash,
  returnSale,
  settleCustomerAccount,
  settleSupplierAccount,
  settleTransaction,
  updatePurchase,
} from "../src/core/ledger.ts";

test("Phase 1.1: credit sale paid later counts cash exactly once in wallets and cash flow chart", () => {
  let book = createBook({ name: "Cash Once Store", currency: "INR" });
  book = addParty(book, { name: "Riya", kind: "Customer" });
  book = addOrUpdateProduct(book, {
    name: "Item A",
    sku: "ITM-1",
    category: "General",
    unit: "pcs",
    costMinor: toMinor("400"),
    priceMinor: toMinor("1000"),
    taxRate: 0,
    stock: 10,
    minStock: 1,
  });
  const cust = book.parties[0];
  const prod = book.products[0];

  // ₹1,000 credit sale (paid 0 at billing, account Cash)
  book = recordSaleOrOrder(book, {
    date: "2026-12-20",
    type: "Sale",
    channel: "In store",
    partyId: cust.id,
    lines: [
      {
        productId: prod.id,
        productName: prod.name,
        qty: 1,
        unitPriceMinor: prod.priceMinor,
        unitCostMinor: prod.costMinor,
        discountMinor: 0,
        taxRate: 0,
      },
    ],
    account: "Cash",
    paidMinor: 0,
  });
  const sale = book.transactions[0];

  // Paid later in UPI
  book = settleTransaction(book, sale.id, toMinor("1000"), "UPI");

  const summary = computeSummary(book);
  assert.equal(summary.cashTotalMinor, toMinor("1000"));
  assert.equal(summary.walletBalances.Cash, 0);
  assert.equal(summary.walletBalances.UPI, toMinor("1000"));
  assert.equal(summary.receivableMinor, 0);

  const totalCashFlow = summary.series.reduce((s, p) => s + p.cashFlowMinor, 0);
  assert.equal(totalCashFlow, toMinor("1000"));
});

test("Phase 1.1b: supplier settlement counts cash out exactly once in the payment wallet", () => {
  let book = createBook({ name: "Supplier Cash Store", currency: "INR" });
  book = addParty(book, { name: "Glass Co", kind: "Supplier" });
  book = addOrUpdateProduct(book, {
    name: "Bottle",
    sku: "BOT-1",
    category: "Packaging",
    unit: "pcs",
    costMinor: toMinor("50"),
    priceMinor: toMinor("100"),
    taxRate: 0,
    stock: 0,
    minStock: 1,
  });
  const sup = book.parties[0];
  const prod = book.products[0];

  book = recordPurchase(book, {
    date: "2026-12-20",
    partyId: sup.id,
    lines: [
      {
        productId: prod.id,
        productName: prod.name,
        qty: 10,
        unitPriceMinor: toMinor("50"),
        unitCostMinor: toMinor("50"),
        discountMinor: 0,
        taxRate: 0,
      },
    ],
    account: "Bank",
    paidMinor: 0,
  });

  book = settleSupplierAccount(book, sup.id, toMinor("500"), "Cash");
  const summary = computeSummary(book);
  assert.equal(summary.cashTotalMinor, -toMinor("500"));
  assert.equal(summary.walletBalances.Bank, 0);
  assert.equal(summary.walletBalances.Cash, -toMinor("500"));
  assert.equal(summary.payableMinor, 0);
});

test("Phase 1.2: bulk customer settlement stores per-invoice allocations", () => {
  let book = createBook({ name: "Alloc Store", currency: "INR" });
  book = addParty(book, { name: "Kabir", kind: "Customer" });
  book = addOrUpdateProduct(book, {
    name: "Mist",
    sku: "MST-1",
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
    date: "2026-12-18",
    type: "Sale",
    channel: "In store",
    partyId: cust.id,
    lines: [
      {
        productId: prod.id,
        productName: prod.name,
        qty: 1,
        unitPriceMinor: prod.priceMinor,
        unitCostMinor: prod.costMinor,
        discountMinor: 0,
        taxRate: 0,
      },
    ],
    account: "Cash",
    paidMinor: 0,
  });
  const inv1 = book.transactions[0];

  book = recordSaleOrOrder(book, {
    date: "2026-12-19",
    type: "Sale",
    channel: "In store",
    partyId: cust.id,
    lines: [
      {
        productId: prod.id,
        productName: prod.name,
        qty: 1,
        unitPriceMinor: prod.priceMinor,
        unitCostMinor: prod.costMinor,
        discountMinor: 0,
        taxRate: 0,
      },
    ],
    account: "Cash",
    paidMinor: 0,
  });
  const inv2 = book.transactions[0];

  book = settleCustomerAccount(book, cust.id, toMinor("700"), "UPI");
  const payment = book.transactions.find((t) => t.type === "Payment")!;
  assert.deepEqual(
    (payment as { allocations?: Array<{ txId: string; amountMinor: number }> }).allocations,
    [
      { txId: inv1.id, amountMinor: toMinor("500") },
      { txId: inv2.id, amountMinor: toMinor("200") },
    ],
  );
  const summary = computeSummary(book);
  assert.equal(summary.cashTotalMinor, toMinor("700"));
  assert.equal(summary.receivableMinor, toMinor("300"));
});

test("Phase 1.3: returning a sale paid later does not leave money stuck in cash", () => {
  let book = createBook({ name: "Return Store", currency: "INR" });
  book = addParty(book, { name: "Neha", kind: "Customer" });
  book = addOrUpdateProduct(book, {
    name: "Rose",
    sku: "ROS-1",
    category: "General",
    unit: "pcs",
    costMinor: toMinor("200"),
    priceMinor: toMinor("1000"),
    taxRate: 0,
    stock: 10,
    minStock: 1,
  });
  const cust = book.parties[0];
  const prod = book.products[0];

  book = recordSaleOrOrder(book, {
    date: "2026-12-18",
    type: "Sale",
    channel: "In store",
    partyId: cust.id,
    lines: [
      {
        productId: prod.id,
        productName: prod.name,
        qty: 1,
        unitPriceMinor: prod.priceMinor,
        unitCostMinor: prod.costMinor,
        discountMinor: 0,
        taxRate: 0,
      },
    ],
    account: "Cash",
    paidMinor: 0,
  });
  const sale = book.transactions[0];
  book = settleTransaction(book, sale.id, toMinor("1000"), "UPI");
  book = returnSale(book, sale.id);

  // Returning without keeping credit must refund the ₹1,000 paid later
  const summary = computeSummary(book);
  assert.equal(summary.cashTotalMinor, 0);
  assert.equal(summary.walletBalances.UPI, 0);
});

test("Phase 1.4: deleting a payment reverses its invoice allocation and restoring re-applies it", () => {
  let book = createBook({ name: "Delete Pay Store", currency: "INR" });
  book = addParty(book, { name: "Aarav", kind: "Customer" });
  book = addOrUpdateProduct(book, {
    name: "Amber",
    sku: "AMB-1",
    category: "General",
    unit: "pcs",
    costMinor: toMinor("200"),
    priceMinor: toMinor("1000"),
    taxRate: 0,
    stock: 10,
    minStock: 1,
  });
  const cust = book.parties[0];
  const prod = book.products[0];

  book = recordSaleOrOrder(book, {
    date: "2026-12-20",
    type: "Sale",
    channel: "In store",
    partyId: cust.id,
    lines: [
      {
        productId: prod.id,
        productName: prod.name,
        qty: 1,
        unitPriceMinor: prod.priceMinor,
        unitCostMinor: prod.costMinor,
        discountMinor: 0,
        taxRate: 0,
      },
    ],
    account: "Cash",
    paidMinor: 0,
  });
  const sale = book.transactions[0];
  book = settleTransaction(book, sale.id, toMinor("1000"), "UPI");
  const pay = book.transactions.find((t) => t.type === "Payment")!;

  // Delete payment -> invoice must revert to Credit with full balance due
  book = deleteTransaction(book, pay.id);
  const afterDelete = book.transactions.find((t) => t.id === sale.id)!;
  assert.equal(afterDelete.paidMinor, 0);
  assert.equal(afterDelete.status, "Credit");
  assert.equal(computeSummary(book).receivableMinor, toMinor("1000"));
  assert.equal(computeCustomerLedgers(book)[0].balanceDueMinor, toMinor("1000"));

  // Restore payment -> invoice must become Paid again
  const trashId = book.trash![0].id;
  book = restoreFromTrash(book, trashId);
  const afterRestore = book.transactions.find((t) => t.id === sale.id)!;
  assert.equal(afterRestore.paidMinor, toMinor("1000"));
  assert.equal(afterRestore.status, "Paid");
  assert.equal(computeSummary(book).receivableMinor, 0);
  assert.equal(computeSummary(book).cashTotalMinor, toMinor("1000"));
});

test("Phase 1.5: deleting an invoice never causes duplicate invoice numbers", () => {
  let book = createBook({ name: "Seq Store", currency: "INR" });
  book = addOrUpdateProduct(book, {
    name: "Soap",
    sku: "SOP-1",
    category: "Care",
    unit: "pcs",
    costMinor: toMinor("20"),
    priceMinor: toMinor("100"),
    taxRate: 0,
    stock: 20,
    minStock: 1,
  });
  const prod = book.products[0];

  const addSale = (b: typeof book) =>
    recordSaleOrOrder(b, {
      date: "2026-12-20",
      type: "Sale",
      channel: "In store",
      lines: [
        {
          productId: prod.id,
          productName: prod.name,
          qty: 1,
          unitPriceMinor: prod.priceMinor,
          unitCostMinor: prod.costMinor,
          discountMinor: 0,
          taxRate: 0,
        },
      ],
      account: "Cash",
    });

  book = addSale(book); // INV-0001
  const inv1 = book.transactions[0];
  book = addSale(book); // INV-0002
  book = deleteTransaction(book, inv1.id);
  book = addSale(book); // MUST be INV-0003, not INV-0002

  const numbers = book.transactions.map((t) => t.number);
  assert.equal(new Set(numbers).size, numbers.length);
  assert.ok(numbers.includes("INV-0003"), `Expected INV-0003, got ${numbers.join(", ")}`);
});

test("Phase 1.6a: returnSale restocks every matching line for the same product", () => {
  let book = createBook({ name: "MultiLine Store", currency: "INR" });
  book = addOrUpdateProduct(book, {
    name: "Item B",
    sku: "ATR-1",
    category: "General",
    unit: "pcs",
    costMinor: toMinor("100"),
    priceMinor: toMinor("300"),
    taxRate: 0,
    stock: 10,
    minStock: 1,
  });
  const prod = book.products[0];

  book = recordSaleOrOrder(book, {
    date: "2026-12-20",
    type: "Sale",
    channel: "In store",
    lines: [
      {
        productId: prod.id,
        productName: prod.name,
        qty: 2,
        unitPriceMinor: prod.priceMinor,
        unitCostMinor: prod.costMinor,
        discountMinor: 0,
        taxRate: 0,
      },
      {
        productId: prod.id,
        productName: prod.name,
        qty: 3,
        unitPriceMinor: prod.priceMinor,
        unitCostMinor: prod.costMinor,
        discountMinor: 0,
        taxRate: 0,
      },
    ],
    account: "Cash",
  });
  assert.equal(book.products[0].stock, 5);
  const sale = book.transactions[0];

  book = returnSale(book, sale.id);
  assert.equal(book.products[0].stock, 10);
});

test("Phase 1.6b: deleting or editing a purchase recalculates weighted average cost from history", () => {
  let book = createBook({ name: "Cost History Store", currency: "INR" });
  book = addOrUpdateProduct(book, {
    name: "Oil",
    sku: "OIL-1",
    category: "Raw",
    unit: "pcs",
    costMinor: 0,
    priceMinor: toMinor("500"),
    taxRate: 0,
    stock: 0,
    minStock: 1,
  });
  const prod = book.products[0];

  // Purchase 1: 10 units @ ₹100
  book = recordPurchase(book, {
    date: "2026-12-18",
    lines: [
      {
        productId: prod.id,
        productName: prod.name,
        qty: 10,
        unitPriceMinor: toMinor("100"),
        unitCostMinor: toMinor("100"),
        discountMinor: 0,
        taxRate: 0,
      },
    ],
    account: "Bank",
  });
  // Purchase 2: 10 units @ ₹200 -> avg cost = ₹150
  book = recordPurchase(book, {
    date: "2026-12-19",
    lines: [
      {
        productId: prod.id,
        productName: prod.name,
        qty: 10,
        unitPriceMinor: toMinor("200"),
        unitCostMinor: toMinor("200"),
        discountMinor: 0,
        taxRate: 0,
      },
    ],
    account: "Bank",
  });
  const pur2 = book.transactions[0];
  assert.equal(book.products[0].stock, 20);
  assert.equal(book.products[0].costMinor, toMinor("150"));

  // Edit purchase 2 to 10 units @ ₹300 -> avg cost must become ₹200
  book = updatePurchase(book, {
    id: pur2.id,
    date: "2026-12-19",
    lines: [
      {
        productId: prod.id,
        productName: prod.name,
        qty: 10,
        unitPriceMinor: toMinor("300"),
        unitCostMinor: toMinor("300"),
        discountMinor: 0,
        taxRate: 0,
      },
    ],
    account: "Bank",
  });
  assert.equal(book.products[0].costMinor, toMinor("200"));

  // Delete purchase 2 -> avg cost must return to ₹100 (only purchase 1 remains)
  book = deleteTransaction(book, pur2.id);
  assert.equal(book.products[0].stock, 10);
  assert.equal(book.products[0].costMinor, toMinor("100"));
});

test("Addition 2 & 3: v1 migration preserves legacy returned sales, reports before/after balances, and keeps unmatched payments in cash", () => {
  const now = "2026-12-20T10:00:00.000Z";
  const v1Book: LedgerBook = {
    id: "book_v1_test",
    version: 1,
    rev: 5,
    updatedAt: now,
    profile: {
      id: "book_v1_test",
      name: "Legacy Shop",
      businessType: "Retail",
      currency: "INR",
      taxEnabled: false,
      updatedAt: now,
    },
    products: [],
    parties: [{ id: "p1", name: "Maya", kind: "Customer", updatedAt: now }],
    transactions: [
      // Legacy already-returned sale (paid ₹500 in Cash at billing)
      {
        id: "tx_ret",
        number: "INV-0001",
        date: "2026-12-18",
        type: "Sale",
        status: "Returned",
        partyId: "p1",
        partyName: "Maya",
        lines: [],
        shippingChargedMinor: 0,
        courierCostMinor: 0,
        commissionMinor: 0,
        packagingCostMinor: 0,
        discountMinor: 0,
        taxMinor: 0,
        subtotalMinor: toMinor("500"),
        totalMinor: toMinor("500"),
        paidMinor: toMinor("500"),
        cogsMinor: 0,
        account: "Cash",
        createdAt: now,
        updatedAt: now,
      },
      // Credit sale ₹1,000 paid later in UPI (was double counted in v1!)
      {
        id: "tx_s1",
        number: "INV-0002",
        date: "2026-12-19",
        type: "Sale",
        status: "Paid",
        partyId: "p1",
        partyName: "Maya",
        lines: [],
        shippingChargedMinor: 0,
        courierCostMinor: 0,
        commissionMinor: 0,
        packagingCostMinor: 0,
        discountMinor: 0,
        taxMinor: 0,
        subtotalMinor: toMinor("1000"),
        totalMinor: toMinor("1000"),
        paidMinor: toMinor("1000"),
        cogsMinor: 0,
        account: "Cash",
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "tx_pay1",
        number: "PAY-0001",
        date: "2026-12-20",
        type: "Payment",
        status: "Paid",
        partyId: "p1",
        partyName: "Maya",
        lines: [],
        shippingChargedMinor: 0,
        courierCostMinor: 0,
        commissionMinor: 0,
        packagingCostMinor: 0,
        discountMinor: 0,
        taxMinor: 0,
        subtotalMinor: toMinor("1000"),
        totalMinor: toMinor("1000"),
        paidMinor: toMinor("1000"),
        cogsMinor: 0,
        account: "UPI",
        note: "Settlement for INV-0002",
        refTxId: "tx_s1",
        createdAt: now,
        updatedAt: now,
      },
      // Unmatched bulk payment referencing multiple invoices
      {
        id: "tx_pay_bulk",
        number: "PAY-0002",
        date: "2026-12-20",
        type: "Payment",
        status: "Paid",
        partyId: "p1",
        partyName: "Maya",
        lines: [],
        shippingChargedMinor: 0,
        courierCostMinor: 0,
        commissionMinor: 0,
        packagingCostMinor: 0,
        discountMinor: 0,
        taxMinor: 0,
        subtotalMinor: toMinor("300"),
        totalMinor: toMinor("300"),
        paidMinor: toMinor("300"),
        cogsMinor: 0,
        account: "Bank",
        note: "Customer payment (INV-0003, INV-0004)",
        createdAt: now,
        updatedAt: now,
      },
    ],
  };

  const { book: migrated, migrated: didMigrate, report } = migrateBookToV2(v1Book);
  assert.equal(didMigrate, true);
  assert.equal(migrated.version, 2);
  assert.ok(report);

  // Legacy before had ₹1,000 in Cash (wrong double count) + ₹1,000 in UPI; legacy returned INV-0001 excluded
  assert.equal(report.before.walletBalances.Cash, toMinor("1000"));
  assert.equal(report.before.walletBalances.UPI, toMinor("1000"));
  // After: Cash = 0 (legacy return stays excluded, double count removed), UPI = ₹1,000, Bank = ₹300 (unmatched STILL counts in cash!)
  assert.equal(report.after.walletBalances.Cash, 0);
  assert.equal(report.after.walletBalances.UPI, toMinor("1000"));
  assert.equal(report.after.walletBalances.Bank, toMinor("300"));
  assert.equal(report.unmatchedPayments.length, 1);
  assert.equal(report.unmatchedPayments[0].paymentId, "tx_pay_bulk");
  assert.ok(report.differences.length > 0);
  // Counter seeded from highest existing INV-0002 / PAY-0002
  assert.equal(migrated.counters?.INV, 2);
  assert.equal(migrated.counters?.PAY, 2);
});

test("Addition 4: v1 migration migrates Trash payment records so restoring old payments works", () => {
  const now = "2026-12-20T10:00:00.000Z";
  const expires = "2026-12-27T10:00:00.000Z";
  const v1Book: LedgerBook = {
    id: "book_v1_trash",
    version: 1,
    rev: 1,
    updatedAt: now,
    profile: {
      id: "book_v1_trash",
      name: "Trash Shop",
      businessType: "Retail",
      currency: "INR",
      taxEnabled: false,
      updatedAt: now,
    },
    products: [],
    parties: [{ id: "p1", name: "Rohan", kind: "Customer", updatedAt: now }],
    transactions: [
      {
        id: "tx_s1",
        number: "INV-0001",
        date: "2026-12-19",
        type: "Sale",
        status: "Credit",
        partyId: "p1",
        partyName: "Rohan",
        lines: [],
        shippingChargedMinor: 0,
        courierCostMinor: 0,
        commissionMinor: 0,
        packagingCostMinor: 0,
        discountMinor: 0,
        taxMinor: 0,
        subtotalMinor: toMinor("600"),
        totalMinor: toMinor("600"),
        paidMinor: 0,
        cogsMinor: 0,
        account: "Cash",
        createdAt: now,
        updatedAt: now,
      },
    ],
    trash: [
      {
        id: "trash_pay",
        kind: "transaction",
        deletedAt: now,
        expiresAt: expires,
        transaction: {
          id: "tx_pay_trashed",
          number: "PAY-0001",
          date: "2026-12-20",
          type: "Payment",
          status: "Paid",
          partyId: "p1",
          partyName: "Rohan",
          lines: [],
          shippingChargedMinor: 0,
          courierCostMinor: 0,
          commissionMinor: 0,
          packagingCostMinor: 0,
          discountMinor: 0,
          taxMinor: 0,
          subtotalMinor: toMinor("600"),
          totalMinor: toMinor("600"),
          paidMinor: toMinor("600"),
          cogsMinor: 0,
          account: "UPI",
          refTxId: "tx_s1",
          createdAt: now,
          updatedAt: now,
        },
      },
    ],
  };

  const { book: migrated } = migrateBookToV2(v1Book);
  const trashed = migrated.trash![0];
  assert.equal(trashed.kind, "transaction");
  if (trashed.kind === "transaction") {
    assert.deepEqual(trashed.transaction.allocations, [
      { txId: "tx_s1", amountMinor: toMinor("600") },
    ]);
  }
  const restored = restoreFromTrash(migrated, "trash_pay", Date.parse(now) + 1000);
  const inv = restored.transactions.find((t) => t.id === "tx_s1")!;
  assert.equal(inv.paidMinor, toMinor("600"));
  assert.equal(inv.status, "Paid");
});

test("Addition 5: customer store credit can be earned on return, applied to next sale, or refunded later; walk-in gets refund only", () => {
  let book = createBook({ name: "Credit Store", currency: "INR" });
  book = addParty(book, { name: "Diya", kind: "Customer" });
  book = addOrUpdateProduct(book, {
    name: "Mist",
    sku: "MST-1",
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

  // Walk-in sale cannot keep store credit
  book = recordSaleOrOrder(book, {
    type: "Sale",
    channel: "In store",
    lines: [
      {
        productId: prod.id,
        productName: prod.name,
        qty: 1,
        unitPriceMinor: prod.priceMinor,
        unitCostMinor: prod.costMinor,
        discountMinor: 0,
        taxRate: 0,
      },
    ],
    account: "Cash",
  });
  const walkIn = book.transactions[0];
  assert.throws(
    () => returnSale(book, walkIn.id, { mode: "credit" }),
    /Walk-in/,
  );

  // Customer sale paid in Cash -> return and keep as store credit
  book = recordSaleOrOrder(book, {
    type: "Sale",
    channel: "In store",
    partyId: cust.id,
    lines: [
      {
        productId: prod.id,
        productName: prod.name,
        qty: 1,
        unitPriceMinor: prod.priceMinor,
        unitCostMinor: prod.costMinor,
        discountMinor: 0,
        taxRate: 0,
      },
    ],
    account: "Cash",
  });
  const sale1 = book.transactions[0];
  book = returnSale(book, sale1.id, { mode: "credit" });
  assert.equal(getCustomerCreditBalance(book, cust.id), toMinor("500"));
  // Cash stays in Cash wallet because we kept the customer's money as credit
  assert.equal(computeSummary(book).walletBalances.Cash, toMinor("1000")); // 500 walk-in + 500 kept

  // Apply ₹300 credit to a new credit sale of ₹500
  book = recordSaleOrOrder(book, {
    type: "Sale",
    channel: "In store",
    partyId: cust.id,
    lines: [
      {
        productId: prod.id,
        productName: prod.name,
        qty: 1,
        unitPriceMinor: prod.priceMinor,
        unitCostMinor: prod.costMinor,
        discountMinor: 0,
        taxRate: 0,
      },
    ],
    account: "Cash",
    paidMinor: 0,
  });
  const sale2 = book.transactions[0];
  book = applyCustomerCredit(book, cust.id, sale2.id, toMinor("300"));
  assert.equal(getCustomerCreditBalance(book, cust.id), toMinor("200"));
  assert.equal(book.transactions.find((t) => t.id === sale2.id)!.paidMinor, toMinor("300"));
  assert.equal(book.transactions.find((t) => t.id === sale2.id)!.status, "Partial");
  // Applying credit must NOT add cash
  assert.equal(computeSummary(book).walletBalances.Cash, toMinor("1000"));

  // Refund remaining ₹200 credit via UPI
  book = refundCustomerCredit(book, cust.id, toMinor("200"), "UPI");
  assert.equal(getCustomerCreditBalance(book, cust.id), 0);
  assert.equal(computeSummary(book).walletBalances.UPI, -toMinor("200"));
});

test("Addition 6: opening stock flags cost instead of reversing or guessing, and past sale profit stays unchanged", () => {
  let book = createBook({ name: "Opening Cost Store", currency: "INR" });
  book = addOrUpdateProduct(book, {
    name: "Amber",
    sku: "AMB-OP",
    category: "Raw",
    unit: "pcs",
    costMinor: toMinor("120"),
    priceMinor: toMinor("300"),
    taxRate: 0,
    stock: 5, // Opening stock with no prior purchase
    minStock: 1,
  });
  const prod = book.products[0];

  book = recordPurchase(book, {
    date: "2026-12-19",
    lines: [
      {
        productId: prod.id,
        productName: prod.name,
        qty: 5,
        unitPriceMinor: toMinor("200"),
        unitCostMinor: toMinor("200"),
        discountMinor: 0,
        taxRate: 0,
      },
    ],
    account: "Bank",
  });
  const pur = book.transactions[0];
  book = recordSaleOrOrder(book, {
    date: "2026-12-20",
    type: "Sale",
    channel: "In store",
    lines: [
      {
        productId: prod.id,
        productName: prod.name,
        qty: 1,
        unitPriceMinor: prod.priceMinor,
        unitCostMinor: prod.costMinor,
        discountMinor: 0,
        taxRate: 0,
      },
    ],
    account: "Cash",
  });
  const sale = book.transactions[0];
  const originalCogs = sale.cogsMinor;

  // Deleting purchase when opening stock exists must flag product and leave past sale COGS unchanged
  book = deleteTransaction(book, pur.id);
  assert.ok(book.costFlags?.some((f) => f.productId === prod.id));
  assert.equal(book.transactions.find((t) => t.id === sale.id)!.cogsMinor, originalCogs);
});

test("Addition 7 & 8: IDB pre-migration backup restores cleanly, compact/Drive round-trip keeps all v2 fields, and newer schemaVersion is protected", async () => {
  const email = `phase1_${Date.now()}@test.local`;
  const now = "2026-12-20T10:00:00.000Z";
  const v1Book: LedgerBook = {
    id: "book_rt_1",
    version: 1,
    rev: 1,
    updatedAt: now,
    profile: {
      id: "book_rt_1",
      name: "RoundTrip Shop",
      businessType: "Retail",
      currency: "INR",
      taxEnabled: false,
      updatedAt: now,
    },
    products: [],
    parties: [{ id: "p1", name: "Ira", kind: "Customer", updatedAt: now }],
    transactions: [],
  };

  // Save raw v1 book, then listLocalBooks triggers backup + migration
  await saveLocalBook(v1Book, email);
  const migratedList = await listLocalBooks(email);
  assert.equal(migratedList[0].version, 2);

  // Pre-migration backup exists and restores cleanly
  const backups = await listPreMigrationBackups(email);
  assert.equal(backups.length, 1);
  assert.equal(backups[0].book.version, 1);
  const restored = await restorePreMigrationBackup(backups[0].id, email);
  assert.equal(restored.version, 1);

  // Compact encode/decode keeps all v2 fields
  const v2Book = migratedList[0];
  v2Book.counters = { INV: 7, PAY: 3 };
  const encoded = await encodeCompact([v2Book]);
  const [decoded] = await decodeCompact(encoded);
  assert.equal(decoded.version, 2);
  assert.deepEqual(decoded.counters, { INV: 7, PAY: 3 });

  // Drive sync refuses to overwrite a higher schemaVersion file
  const files = new Map<string, { meta: DriveFileMeta; bytes: Uint8Array }>();
  files.set("f_future", {
    meta: {
      id: "f_future",
      name: `Folio Sales Manager Backup - RoundTrip Shop (${v2Book.id}).lgz`,
      appProperties: {
        bookId: v2Book.id,
        rev: "99",
        schemaVersion: "99",
      },
    },
    bytes: encoded,
  });
  const cloud: DriveTransport = {
    async listFiles() {
      return [...files.values()].map((x) => x.meta);
    },
    async upsertFile() {
      throw Error("Should not overwrite newer schema");
    },
    async downloadBytes() {
      return encoded;
    },
  };
  await assert.rejects(() => syncBookNow(v2Book, "tok", cloud), /newer version/);
});

test("Full lifecycle: credit sale -> part payment -> return as credit -> apply to new sale -> delete -> restore checks cash, dues, credit and stock at every step", () => {
  let book = createBook({ name: "Lifecycle Shop", currency: "INR" });
  book = addParty(book, { name: "Zoya", kind: "Customer" });
  book = addOrUpdateProduct(book, {
    name: "Item C",
    sku: "JAS-1",
    category: "General",
    unit: "pcs",
    costMinor: toMinor("300"),
    priceMinor: toMinor("1000"),
    taxRate: 0,
    stock: 10,
    minStock: 1,
  });
  const cust = book.parties[0];
  const prod = book.products[0];

  const snap = (b: LedgerBook) => {
    const s = computeSummary(b);
    return {
      cash: s.cashTotalMinor,
      upi: s.walletBalances.UPI,
      cashWallet: s.walletBalances.Cash,
      dues: s.receivableMinor,
      credit: getCustomerCreditBalance(b, cust.id),
      stock: b.products[0].stock,
    };
  };

  // Step 1: Credit sale of ₹1,000 (paid 0 at billing)
  book = recordSaleOrOrder(book, {
    date: "2026-12-20",
    type: "Sale",
    channel: "In store",
    partyId: cust.id,
    lines: [
      {
        productId: prod.id,
        productName: prod.name,
        qty: 1,
        unitPriceMinor: prod.priceMinor,
        unitCostMinor: prod.costMinor,
        discountMinor: 0,
        taxRate: 0,
      },
    ],
    account: "Cash",
    paidMinor: 0,
  });
  const sale1 = book.transactions[0];
  assert.deepEqual(snap(book), {
    cash: 0,
    upi: 0,
    cashWallet: 0,
    dues: toMinor("1000"),
    credit: 0,
    stock: 9,
  });

  // Step 2: Part payment of ₹400 via UPI
  book = settleTransaction(book, sale1.id, toMinor("400"), "UPI");
  const partPay = book.transactions.find((t) => t.type === "Payment")!;
  assert.deepEqual(snap(book), {
    cash: toMinor("400"),
    upi: toMinor("400"),
    cashWallet: 0,
    dues: toMinor("600"),
    credit: 0,
    stock: 9,
  });

  // Step 3: Return sale 1 and keep paid ₹400 as customer credit
  book = returnSale(book, sale1.id, { mode: "credit" });
  assert.deepEqual(snap(book), {
    cash: toMinor("400"),
    upi: toMinor("400"),
    cashWallet: 0,
    dues: 0,
    credit: toMinor("400"),
    stock: 10,
  });

  // Step 4: New sale of ₹1,000 on credit, then apply ₹400 credit
  book = recordSaleOrOrder(book, {
    date: "2026-12-21",
    type: "Sale",
    channel: "In store",
    partyId: cust.id,
    lines: [
      {
        productId: prod.id,
        productName: prod.name,
        qty: 1,
        unitPriceMinor: prod.priceMinor,
        unitCostMinor: prod.costMinor,
        discountMinor: 0,
        taxRate: 0,
      },
    ],
    account: "Cash",
    paidMinor: 0,
  });
  const sale2 = book.transactions[0];
  book = applyCustomerCredit(book, cust.id, sale2.id, toMinor("400"));
  const creditApplyTx = book.transactions.find((t) => t.paymentKind === "CreditApply")!;
  assert.deepEqual(snap(book), {
    cash: toMinor("400"),
    upi: toMinor("400"),
    cashWallet: 0,
    dues: toMinor("600"),
    credit: 0,
    stock: 9,
  });

  // Step 5: Delete the credit-apply payment -> credit returns, dues go back to ₹1,000
  book = deleteTransaction(book, creditApplyTx.id);
  assert.deepEqual(snap(book), {
    cash: toMinor("400"),
    upi: toMinor("400"),
    cashWallet: 0,
    dues: toMinor("1000"),
    credit: toMinor("400"),
    stock: 9,
  });

  // Step 6: Restore the credit-apply payment -> credit consumed again, dues back to ₹600
  book = restoreFromTrash(book, book.trash![0].id);
  assert.deepEqual(snap(book), {
    cash: toMinor("400"),
    upi: toMinor("400"),
    cashWallet: 0,
    dues: toMinor("600"),
    credit: 0,
    stock: 9,
  });

  // Step 7: Delete sale 2 (which removes its linked credit-apply payment too) -> stock & credit restored
  book = deleteTransaction(book, sale2.id);
  assert.deepEqual(snap(book), {
    cash: toMinor("400"),
    upi: toMinor("400"),
    cashWallet: 0,
    dues: 0,
    credit: toMinor("400"),
    stock: 10,
  });

  // Step 8: Restore sale 2 -> stock, dues, and credit return to exact Step 4 state
  book = restoreFromTrash(book, book.trash![0].id);
  assert.deepEqual(snap(book), {
    cash: toMinor("400"),
    upi: toMinor("400"),
    cashWallet: 0,
    dues: toMinor("600"),
    credit: 0,
    stock: 9,
  });

  // Confirm partPay from step 2 still exists untouched in UPI
  assert.ok(book.transactions.some((t) => t.id === partPay.id));
});
