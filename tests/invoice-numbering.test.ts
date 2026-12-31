import assert from "node:assert/strict";
import test from "node:test";
import {
  addOrUpdateProduct,
  allocateNumber,
  createBook,
  findDuplicateInvoiceNumbers,
  recordPurchase,
  recordSaleOrOrder,
  updatePurchase,
  updateSaleOrOrder,
} from "../src/core/ledger.ts";
import { extractNumberSequence, seedCountersFromBook } from "../src/core/migration.ts";

function makeSeedBook() {
  let book = createBook({ name: "Test Shop", currency: "INR" });
  book = { ...book, deviceId: "DEV1" };
  book = addOrUpdateProduct(book, {
    name: "Widget A",
    sku: "WGT-A",
    category: "General",
    unit: "pcs",
    costMinor: 10000,
    priceMinor: 20000,
    taxRate: 0,
    stock: 50,
    minStock: 5,
    trackStock: true,
  });
  return book;
}

test("extractNumberSequence parses both legacy and device-prefixed document numbers", () => {
  assert.deepEqual(extractNumberSequence("INV-0027"), { prefix: "INV", seq: 27 });
  assert.deepEqual(extractNumberSequence("INV-DEV1-0027"), { prefix: "INV-DEV1", seq: 27 });
  assert.deepEqual(extractNumberSequence("ord-ab12cd-0005"), { prefix: "ORD-AB12CD", seq: 5 });
  assert.equal(extractNumberSequence("CUSTOM-TEXT"), null);
});

test("allocateNumber skips existing colliding numbers and uses max(persistedSeq, maxExistingSuffix)", () => {
  let book = makeSeedBook();
  const prod = book.products[0];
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
        taxRate: 0,
        discountMinor: 0,
      },
    ],
    account: "Cash",
    paidMinor: 20000,
  });
  // Simulate a stale/lower persisted counter while INV-DEV1-0027 already exists
  const sale1 = book.transactions.find((t) => t.type === "Sale")!;
  book = {
    ...book,
    counters: { "INV-DEV1": 1 },
    transactions: [{ ...sale1, number: "INV-DEV1-0027" }],
  };
  const seeded = seedCountersFromBook(book);
  assert.equal(seeded["INV-DEV1"], 27);
  const alloc = allocateNumber(book, "INV");
  assert.equal(alloc.number, "INV-DEV1-0028");
});

test("editing a sale twice preserves invoice number and never skips the sequence counter", () => {
  let book = makeSeedBook();
  const prod = book.products[0];
  const makeLine = (qty: number) => [
    {
      productId: prod.id,
      productName: prod.name,
      qty,
      unitPriceMinor: prod.priceMinor,
      unitCostMinor: prod.costMinor,
      taxRate: 0,
      discountMinor: 0,
    },
  ];

  // 1. Create Sale 1 -> INV-DEV1-0001
  book = recordSaleOrOrder(book, {
    type: "Sale",
    channel: "In store",
    lines: makeLine(1),
    account: "Cash",
    paidMinor: 20000,
  });
  const sale1 = book.transactions.find((t) => t.type === "Sale")!;
  assert.match(sale1.number, /INV-.*-0001$/);
  const seqAfterSale1 = { ...book.counters };

  // 2. Edit Sale 1 twice
  book = updateSaleOrOrder(book, {
    id: sale1.id,
    type: "Sale",
    channel: "In store",
    lines: makeLine(2),
    account: "Cash",
    paidMinor: 40000,
    note: "First edit",
  });
  assert.equal(book.transactions.find((t) => t.id === sale1.id)!.number, sale1.number);
  assert.deepEqual(book.counters, seqAfterSale1);

  book = updateSaleOrOrder(book, {
    id: sale1.id,
    type: "Sale",
    channel: "In store",
    lines: makeLine(3),
    account: "UPI",
    paidMinor: 60000,
    note: "Second edit",
  });
  assert.equal(book.transactions.find((t) => t.id === sale1.id)!.number, sale1.number);
  assert.deepEqual(book.counters, seqAfterSale1);

  // 3. Failed validation must NOT consume a number
  assert.throws(() =>
    recordSaleOrOrder(book, {
      type: "Sale",
      channel: "In store",
      lines: [],
      account: "Cash",
    }),
  );
  assert.deepEqual(book.counters, seqAfterSale1);

  // 4. Create Sale 2 -> INV-DEV1-0002
  book = recordSaleOrOrder(book, {
    type: "Sale",
    channel: "In store",
    lines: makeLine(1),
    account: "Cash",
    paidMinor: 20000,
  });
  const sale2 = book.transactions.find((t) => t.type === "Sale" && t.id !== sale1.id)!;
  assert.match(sale2.number, /INV-.*-0002$/);
});

test("guarded manual invoice edit enforces blank check, duplicate block, and non-regressing counter", () => {
  let book = makeSeedBook();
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
  book = recordSaleOrOrder(book, { type: "Sale", channel: "In store", lines, account: "Cash", paidMinor: 20000 });
  book = recordSaleOrOrder(book, { type: "Sale", channel: "In store", lines, account: "Cash", paidMinor: 20000 });
  const [sale2, sale1] = book.transactions.filter((t) => t.type === "Sale");

  // Blank value guard
  assert.throws(() =>
    updateSaleOrOrder(book, {
      id: sale2.id,
      type: "Sale",
      channel: "In store",
      lines,
      account: "Cash",
      paidMinor: 20000,
      manualInvoiceNumber: "   ",
    }),
    /cannot be empty/i,
  );

  // Duplicate guard blocks by default
  assert.throws(() =>
    updateSaleOrOrder(book, {
      id: sale2.id,
      type: "Sale",
      channel: "In store",
      lines,
      account: "Cash",
      paidMinor: 20000,
      manualInvoiceNumber: sale1.number,
    }),
    /Duplicate invoice number/i,
  );

  // Lower manual number must NOT decrement sequence counter
  const beforeCounter = book.counters?.["INV-DEV1"] || 0;
  book = updateSaleOrOrder(book, {
    id: sale2.id,
    type: "Sale",
    channel: "In store",
    lines,
    account: "Cash",
    paidMinor: 20000,
    manualInvoiceNumber: "INV-DEV1-0001",
    allowDuplicateNumber: true,
  });
  assert.ok((book.counters?.["INV-DEV1"] || 0) >= beforeCounter);
  assert.ok(findDuplicateInvoiceNumbers(book.transactions).has("INV-DEV1-0001"));

  // Explicit higher manual number with syncSequenceToManual advances sequence
  book = updateSaleOrOrder(book, {
    id: sale2.id,
    type: "Sale",
    channel: "In store",
    lines,
    account: "Cash",
    paidMinor: 20000,
    manualInvoiceNumber: "INV-DEV1-0050",
    syncSequenceToManual: true,
  });
  assert.equal(book.counters?.["INV-DEV1"], 50);
  const nextAlloc = allocateNumber(book, "INV");
  assert.equal(nextAlloc.number, "INV-DEV1-0051");
});

test("editing orders and purchases preserves their document numbers and counters", () => {
  let book = makeSeedBook();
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

  book = recordSaleOrOrder(book, { type: "Order", channel: "WhatsApp", lines, account: "Cash" });
  const ord1 = book.transactions.find((t) => t.type === "Order")!;
  assert.match(ord1.number, /ORD-.*-0001$/);
  book = updateSaleOrOrder(book, { id: ord1.id, type: "Order", channel: "Instagram", lines, account: "Cash", note: "Updated channel" });
  assert.equal(book.transactions.find((t) => t.id === ord1.id)!.number, ord1.number);
  book = recordSaleOrOrder(book, { type: "Order", channel: "WhatsApp", lines, account: "Cash" });
  const ord2 = book.transactions.find((t) => t.type === "Order" && t.id !== ord1.id)!;
  assert.match(ord2.number, /ORD-.*-0002$/);

  book = recordPurchase(book, { supplierName: "Acme Supply", lines: [{ ...lines[0], qty: 5, unitPriceMinor: 10000 }], account: "Bank", paidMinor: 50000 });
  const pur1 = book.transactions.find((t) => t.type === "Purchase")!;
  assert.match(pur1.number, /PUR-.*-0001$/);
  book = updatePurchase(book, { id: pur1.id, supplierName: "Acme Supply", lines: [{ ...lines[0], qty: 6, unitPriceMinor: 10000 }], account: "Bank", paidMinor: 60000 });
  assert.equal(book.transactions.find((t) => t.id === pur1.id)!.number, pur1.number);
  book = recordPurchase(book, { supplierName: "Acme Supply", lines: [{ ...lines[0], qty: 2, unitPriceMinor: 10000 }], account: "Bank", paidMinor: 20000 });
  const pur2 = book.transactions.find((t) => t.type === "Purchase" && t.id !== pur1.id)!;
  assert.match(pur2.number, /PUR-.*-0002$/);
});
