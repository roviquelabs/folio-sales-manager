import assert from "node:assert/strict";
import test from "node:test";
import {
  addOrUpdateProduct,
  createBook,
  recordPurchase,
  recordSaleOrOrder,
  updatePurchase,
  updateSaleOrOrder,
} from "../src/core/ledger.ts";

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

  // 2. Edit Sale 1 (first edit)
  book = updateSaleOrOrder(book, {
    id: sale1.id,
    type: "Sale",
    channel: "In store",
    lines: makeLine(2),
    account: "Cash",
    paidMinor: 40000,
    note: "First edit",
  });
  const edited1 = book.transactions.find((t) => t.id === sale1.id)!;
  assert.equal(edited1.number, sale1.number);
  assert.deepEqual(book.counters, seqAfterSale1);

  // 3. Edit Sale 1 (second edit)
  book = updateSaleOrOrder(book, {
    id: sale1.id,
    type: "Sale",
    channel: "In store",
    lines: makeLine(3),
    account: "UPI",
    paidMinor: 60000,
    note: "Second edit",
  });
  const edited2 = book.transactions.find((t) => t.id === sale1.id)!;
  assert.equal(edited2.number, sale1.number);
  assert.deepEqual(book.counters, seqAfterSale1);

  // 4. Failed validation on new sale must NOT consume an invoice number
  assert.throws(() =>
    recordSaleOrOrder(book, {
      type: "Sale",
      channel: "In store",
      lines: [],
      account: "Cash",
    }),
  );
  assert.deepEqual(book.counters, seqAfterSale1);

  // 5. Create Sale 2 -> MUST be INV-DEV1-0002 (never 0003 or 0004)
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

  // Order 1 -> edit -> Order 2
  book = recordSaleOrOrder(book, {
    type: "Order",
    channel: "WhatsApp",
    lines,
    account: "Cash",
  });
  const ord1 = book.transactions.find((t) => t.type === "Order")!;
  assert.match(ord1.number, /ORD-.*-0001$/);
  book = updateSaleOrOrder(book, {
    id: ord1.id,
    type: "Order",
    channel: "Instagram",
    lines,
    account: "Cash",
    note: "Updated channel",
  });
  assert.equal(book.transactions.find((t) => t.id === ord1.id)!.number, ord1.number);
  book = recordSaleOrOrder(book, {
    type: "Order",
    channel: "WhatsApp",
    lines,
    account: "Cash",
  });
  const ord2 = book.transactions.find((t) => t.type === "Order" && t.id !== ord1.id)!;
  assert.match(ord2.number, /ORD-.*-0002$/);

  // Purchase 1 -> edit -> Purchase 2
  book = recordPurchase(book, {
    supplierName: "Acme Supply",
    lines: [{ ...lines[0], qty: 5, unitPriceMinor: 10000 }],
    account: "Bank",
    paidMinor: 50000,
  });
  const pur1 = book.transactions.find((t) => t.type === "Purchase")!;
  assert.match(pur1.number, /PUR-.*-0001$/);
  book = updatePurchase(book, {
    id: pur1.id,
    supplierName: "Acme Supply",
    lines: [{ ...lines[0], qty: 6, unitPriceMinor: 10000 }],
    account: "Bank",
    paidMinor: 60000,
  });
  assert.equal(book.transactions.find((t) => t.id === pur1.id)!.number, pur1.number);
  book = recordPurchase(book, {
    supplierName: "Acme Supply",
    lines: [{ ...lines[0], qty: 2, unitPriceMinor: 10000 }],
    account: "Bank",
    paidMinor: 20000,
  });
  const pur2 = book.transactions.find((t) => t.type === "Purchase" && t.id !== pur1.id)!;
  assert.match(pur2.number, /PUR-.*-0002$/);
});
