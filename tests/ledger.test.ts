import assert from "node:assert/strict";
import test from "node:test";
import { fromMinor, toMinor } from "../src/core/money.ts";
import {
  buildWhatsAppInvoiceUrl,
  normalizeWhatsAppDigits,
} from "../src/core/whatsapp.ts";
import {
  activeTrashItems,
  addOrUpdateProduct,
  addParty,
  computeCustomerLedgers,
  computeSummary,
  computeSupplierLedgers,
  createBook,
  deleteParty,
  deleteProduct,
  deleteTransaction,
  findCustomerMatches,
  findDuplicateCustomersByName,
  generateCustomerCode,
  generateSku,
  orderProfitMinor,
  permanentlyDeleteTrash,
  purgeExpiredTrash,
  recordExpense,
  recordPurchase,
  recordSaleOrOrder,
  restoreFromTrash,
  returnSale,
  settleCustomerAccount,
  settleSupplierAccount,
  settleTransaction,
  trashDaysLeft,
  updateExpense,
  updateParty,
  updatePurchase,
  updateSaleOrOrder,
} from "../src/core/ledger.ts";
import { getSavedLang, LANGUAGE_OPTIONS, translate } from "../src/core/i18n.ts";

test("minor unit math stays exact without floating point drift", () => {
  assert.equal(toMinor("19.99"), 1999);
  assert.equal(toMinor("0.1") + toMinor("0.2"), 30);
  assert.equal(fromMinor(1999), "19.99");
  assert.throws(() => toMinor("-5"));
});

test("auto-generates unique name-inspired SKU IDs across variants and business types without collision", () => {
  assert.equal(generateSku("Oud Reserve 50ml"), "OUD-RES-50ML-01");
  assert.equal(generateSku("Rose Mist"), "ROS-MIS-01");
  assert.equal(generateSku("Mareva", [], undefined, "8ml"), "MAR-8ML-01");
  assert.equal(generateSku("Mareva", [], undefined, "6ml"), "MAR-6ML-01");
  assert.equal(generateSku("Mareva", [], undefined, "30ml"), "MAR-30ML-01");
  assert.equal(generateSku("Mareva Royal Elixir 30ml"), "MAR-ROY-30ML-01");
  assert.equal(generateSku("Mareva Royal Elixir 6ml"), "MAR-ROY-6ML-01");
  assert.equal(generateSku("Classic Cotton T-Shirt", [], undefined, "XL"), "CLA-COT-XL-01");
  assert.equal(generateSku("Organic Honey 500g"), "ORG-HON-500G-01");

  let book = createBook({ name: "Odour Elixirs", businessType: "Perfume & Cosmetics" });
  for (const v of ["8ml", "6ml", "30ml"]) {
    book = addOrUpdateProduct(book, {
      name: "Mareva",
      variant: v,
      sku: "",
      category: "Attar",
      unit: "pcs",
      costMinor: toMinor("150"),
      priceMinor: toMinor("450"),
      taxRate: 0,
      stock: 10,
      minStock: 2,
    });
  }
  const skus = book.products.map((p) => p.sku);
  assert.equal(new Set(skus).size, 3);
  assert.ok(skus.includes("MAR-8ML-01"));
  assert.ok(skus.includes("MAR-6ML-01"));
  assert.ok(skus.includes("MAR-30ML-01"));

  // Duplicate variant increments cleanly
  book = addOrUpdateProduct(book, {
    name: "Mareva",
    variant: "8ml",
    sku: "",
    category: "Attar",
    unit: "pcs",
    costMinor: toMinor("150"),
    priceMinor: toMinor("450"),
    taxRate: 0,
    stock: 5,
    minStock: 1,
  });
  assert.equal(book.products[0].sku, "MAR-8ML-02");

  // Manual duplicate SKU is rejected
  assert.throws(() =>
    addOrUpdateProduct(book, {
      name: "Another Item",
      sku: "MAR-8ML-01",
      category: "Attar",
      unit: "pcs",
      costMinor: toMinor("100"),
      priceMinor: toMinor("200"),
      taxRate: 0,
      stock: 1,
      minStock: 0,
    }),
  );
});

test("channel orders compute exact net profit after courier, commission and packaging", () => {
  let book = createBook({ name: "Odour Elixirs", currency: "INR" });
  book = addOrUpdateProduct(book, {
    name: "Oud 50ml",
    sku: "OUD-50",
    category: "Perfume",
    unit: "pcs",
    costMinor: toMinor("400"),
    priceMinor: toMinor("1000"),
    taxRate: 0,
    stock: 10,
    minStock: 2,
  });
  const item = book.products[0];

  // Unbilled order does not deduct stock or count as profit yet
  book = recordSaleOrOrder(book, {
    date: "2026-12-18",
    type: "Order",
    channel: "Instagram",
    orderRef: "IG-100",
    lines: [
      {
        productId: item.id,
        productName: item.name,
        qty: 2,
        unitPriceMinor: item.priceMinor,
        unitCostMinor: item.costMinor,
        discountMinor: 0,
        taxRate: 0,
      },
    ],
    account: "UPI",
  });
  assert.equal(book.products[0].stock, 10);
  assert.equal(computeSummary(book).netProfitMinor, 0);

  // Billed channel sale deducts stock and records seller costs
  book = recordSaleOrOrder(book, {
    date: "2026-12-19",
    type: "Sale",
    channel: "Meesho",
    orderRef: "MS-200",
    lines: [
      {
        productId: item.id,
        productName: item.name,
        qty: 2,
        unitPriceMinor: item.priceMinor,
        unitCostMinor: item.costMinor,
        discountMinor: 0,
        taxRate: 0,
      },
    ],
    shippingChargedMinor: toMinor("50"),
    courierCostMinor: toMinor("70"),
    commissionMinor: toMinor("120"),
    packagingCostMinor: toMinor("30"),
    account: "Bank",
  });

  // Revenue: 2000 + 50 = 2050; COGS: 800; Order costs: 70+120+30 = 220 => Profit = 1030
  assert.equal(book.products[0].stock, 8);
  assert.equal(orderProfitMinor(book.transactions[0]), toMinor("1030"));

  // Rejects duplicate orderRef in same channel
  assert.throws(() =>
    recordSaleOrOrder(book, {
      type: "Sale",
      channel: "Meesho",
      orderRef: "MS-200",
      lines: [
        {
          productId: item.id,
          productName: item.name,
          qty: 1,
          unitPriceMinor: item.priceMinor,
          unitCostMinor: item.costMinor,
          discountMinor: 0,
          taxRate: 0,
        },
      ],
      account: "Bank",
    }),
  );
});

test("credit settlement, weighted average purchase, expense and sale return", () => {
  let book = createBook({ name: "Studio", currency: "INR" });
  book = addParty(book, { name: "Aroma Supply", kind: "Supplier" });
  book = addOrUpdateProduct(book, {
    name: "Amber Oil",
    sku: "AMB",
    category: "Raw",
    unit: "pcs",
    costMinor: toMinor("100"),
    priceMinor: toMinor("250"),
    taxRate: 0,
    stock: 2,
    minStock: 1,
  });

  const item = book.products[0];
  const party = book.parties[0];

  // Buy 2 more at 200 => weighted avg cost becomes 150
  book = recordPurchase(book, {
    date: "2026-12-19",
    partyId: party.id,
    lines: [
      {
        productId: item.id,
        productName: item.name,
        qty: 2,
        unitPriceMinor: toMinor("200"),
        unitCostMinor: toMinor("200"),
        discountMinor: 0,
        taxRate: 0,
      },
    ],
    account: "Bank",
    paidMinor: 0,
  });
  assert.equal(book.products[0].stock, 4);
  assert.equal(book.products[0].costMinor, toMinor("150"));
  assert.equal(computeSummary(book).payableMinor, toMinor("400"));

  // Settle half
  const pur = book.transactions[0];
  book = settleTransaction(book, pur.id, toMinor("200"), "Bank");
  assert.equal(computeSummary(book).payableMinor, toMinor("200"));

  // Sale + expense + return
  book = recordSaleOrOrder(book, {
    date: "2026-12-20",
    type: "Sale",
    channel: "Instagram",
    lines: [
      {
        productId: item.id,
        productName: item.name,
        qty: 2,
        unitPriceMinor: toMinor("250"),
        unitCostMinor: toMinor("150"),
        discountMinor: 0,
        taxRate: 0,
      },
    ],
    account: "UPI",
  });
  const saleTx = book.transactions[0];
  assert.equal(book.products[0].stock, 2);

  book = recordExpense(book, {
    date: "2026-12-20",
    category: "Ads",
    amountMinor: toMinor("50"),
    account: "UPI",
  });

  const beforeReturn = computeSummary(book);
  assert.equal(beforeReturn.netProfitMinor, toMinor("150")); // (500 - 300) - 50
  assert.equal(beforeReturn.series.length, 3);

  book = returnSale(book, saleTx.id);
  assert.equal(book.products[0].stock, 4);
  assert.equal(computeSummary(book).netProfitMinor, -toMinor("50"));
});

test("untracked products sell without stock, customerName auto-adds party and deleteProduct removes cleanly", () => {
  let book = createBook({ name: "Folio Test" });
  book = addOrUpdateProduct(book, {
    name: "Custom Perfume",
    sku: "",
    category: "Perfume",
    unit: "pcs",
    costMinor: toMinor("200"),
    priceMinor: toMinor("600"),
    taxRate: 0,
    stock: 0,
    minStock: 0,
    trackStock: false,
  });
  const p = book.products[0];
  assert.equal(p.trackStock, false);

  book = recordSaleOrOrder(book, {
    type: "Sale",
    channel: "WhatsApp",
    customerName: "Aarav Sharma",
    customerPhone: "9876543210",
    lines: [
      {
        productId: p.id,
        productName: p.name,
        qty: 3,
        unitPriceMinor: p.priceMinor,
        unitCostMinor: p.costMinor,
        discountMinor: 0,
        taxRate: 0,
      },
    ],
    account: "UPI",
  });
  assert.equal(book.transactions[0].partyName, "Aarav Sharma");
  assert.equal(book.transactions[0].partyPhone, "9876543210");
  assert.equal(book.parties.length, 1);
  assert.equal(book.parties[0].name, "Aarav Sharma");
  assert.equal(book.parties[0].phone, "9876543210");
  assert.equal(book.products[0].stock, 0);

  assert.equal(normalizeWhatsAppDigits("98765 43210", "INR"), "919876543210");
  assert.equal(normalizeWhatsAppDigits("+971 50 123 4567", "AED"), "971501234567");
  const waUrl = buildWhatsAppInvoiceUrl(
    book.profile,
    book.transactions[0],
    book.transactions[0].partyPhone!,
  );
  assert.match(waUrl, /^https:\/\/wa\.me\/919876543210\?text=/);
  assert.ok(decodeURIComponent(waUrl).includes("Aarav Sharma"));
  assert.ok(decodeURIComponent(waUrl).includes("Custom Perfume"));

  book = deleteProduct(book, p.id);
  assert.equal(book.products.length, 0);
});

test("supplier ledgers track manufacturer/wholesaler paid vs balance due per business and link to stock", () => {
  let bookA = createBook({ name: "Odour Elixirs" });
  bookA = addOrUpdateProduct(bookA, {
    name: "50ml Bottle",
    sku: "BOT-50",
    category: "Packaging",
    unit: "pcs",
    costMinor: toMinor("20"),
    priceMinor: toMinor("50"),
    taxRate: 0,
    stock: 10,
    minStock: 2,
  });
  const bottle = bookA.products[0];

  // Record purchase from inline Manufacturer with discount and partial payment
  bookA = recordPurchase(bookA, {
    date: "2026-12-22",
    supplierName: "Royal Glass Manufacturer",
    supplierKind: "Manufacturer",
    supplierPhone: "9988776655",
    lines: [
      {
        productId: bottle.id,
        productName: bottle.name,
        qty: 10,
        unitPriceMinor: toMinor("25"),
        unitCostMinor: toMinor("20"),
        discountMinor: 0,
        taxRate: 0,
      },
    ],
    discountMinor: toMinor("50"), // 250 - 50 = 200 total
    account: "Bank",
    paidMinor: toMinor("80"),
  });

  // Linked to stock: 10 + 10 = 20
  assert.equal(bookA.products[0].stock, 20);
  const ledgersA = computeSupplierLedgers(bookA);
  assert.equal(ledgersA.length, 1);
  assert.equal(ledgersA[0].name, "Royal Glass Manufacturer");
  assert.equal(ledgersA[0].kind, "Manufacturer");
  assert.equal(ledgersA[0].totalPurchasedMinor, toMinor("200"));
  assert.equal(ledgersA[0].paidMinor, toMinor("80"));
  assert.equal(ledgersA[0].balanceDueMinor, toMinor("120"));

  // Settle remaining 120 balance due via supplier account
  bookA = settleSupplierAccount(
    bookA,
    ledgersA[0].key,
    toMinor("120"),
    "UPI",
    "Cleared balance",
  );
  const settledLedgers = computeSupplierLedgers(bookA);
  assert.equal(settledLedgers[0].paidMinor, toMinor("200"));
  assert.equal(settledLedgers[0].balanceDueMinor, 0);
  assert.equal(settledLedgers[0].payments.length, 1);

  // Second business remains isolated
  const bookB = createBook({ name: "Other Store" });
  assert.equal(computeSupplierLedgers(bookB).length, 0);

  // Direct purchase amount without pre-existing catalog item creates & links Stock item
  const bookC = recordPurchase(bookB, {
    supplierName: "Attar Wholesaler",
    supplierKind: "Wholesaler",
    lines: [],
    directAmountMinor: toMinor("1500"),
    directItemName: "Sandalwood Oil",
    directQty: 3,
    account: "Cash",
    paidMinor: toMinor("500"),
  });
  assert.equal(bookC.products.length, 1);
  assert.equal(bookC.products[0].name, "Sandalwood Oil");
  assert.equal(bookC.products[0].stock, 3);
  const ledgersC = computeSupplierLedgers(bookC);
  assert.equal(ledgersC[0].totalPurchasedMinor, toMinor("1500"));
  assert.equal(ledgersC[0].balanceDueMinor, toMinor("1000"));
});

test("deleting sales or products moves them to 7-day trash, adjusts stock, and supports recovery", () => {
  const t0 = Date.parse("2026-12-22T10:00:00.000Z");
  let book = createBook({ name: "Odour Elixirs" });
  book = addOrUpdateProduct(book, {
    name: "Velvet Oud",
    sku: "VEL-30",
    category: "Perfume",
    unit: "pcs",
    costMinor: toMinor("300"),
    priceMinor: toMinor("900"),
    taxRate: 0,
    stock: 10,
    minStock: 2,
  });
  const prod = book.products[0];
  book = recordSaleOrOrder(book, {
    date: "2026-12-22",
    type: "Sale",
    channel: "Instagram",
    customerName: "Riya",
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
    ],
    account: "UPI",
  });
  assert.equal(book.products[0].stock, 8);
  const sale = book.transactions[0];

  // Delete sale -> moves to 7-day trash and restocks
  book = deleteTransaction(book, sale.id, t0);
  assert.equal(book.transactions.length, 0);
  assert.equal(book.products[0].stock, 10);
  let trash = activeTrashItems(book, t0);
  assert.equal(trash.length, 1);
  assert.equal(trashDaysLeft(trash[0], t0), 7);

  // Recover within 6 days -> restores sale and re-deducts stock
  const day6 = t0 + 6 * 24 * 60 * 60 * 1000;
  assert.equal(trashDaysLeft(trash[0], day6), 1);
  book = restoreFromTrash(book, trash[0].id, day6);
  assert.equal(book.transactions.length, 1);
  assert.equal(book.products[0].stock, 8);
  assert.equal(activeTrashItems(book, day6).length, 0);

  // Deleted product expires after 7 days
  book = deleteProduct(book, prod.id, t0);
  assert.equal(book.products.length, 0);
  trash = activeTrashItems(book, t0);
  assert.equal(trash.length, 1);
  const after8Days = t0 + 8 * 24 * 60 * 60 * 1000;
  assert.equal(activeTrashItems(book, after8Days).length, 0);
  assert.throws(() => restoreFromTrash(book, trash[0].id, after8Days));
  book = purgeExpiredTrash(book, after8Days);
  assert.equal(book.trash?.length, 0);

  // Permanent delete removes immediately
  book = addOrUpdateProduct(book, {
    name: "Temp Item",
    sku: "TMP-1",
    category: "General",
    unit: "pcs",
    costMinor: 100,
    priceMinor: 200,
    taxRate: 0,
    stock: 1,
    minStock: 0,
  });
  book = deleteProduct(book, book.products[0].id, t0);
  const tmpTrashId = activeTrashItems(book, t0)[0].id;
  book = permanentlyDeleteTrash(book, tmpTrashId, t0);
  assert.equal(activeTrashItems(book, t0).length, 0);
});

test("updating sales, purchases, expenses, and parties preserves stock & ledger integrity and supports party trash recovery", () => {
  let book = createBook({ name: "Odour Elixirs" });
  book = addOrUpdateProduct(book, {
    name: "Rose Elixir",
    sku: "ROS-1",
    category: "Perfume",
    unit: "pcs",
    costMinor: toMinor("200"),
    priceMinor: toMinor("600"),
    taxRate: 0,
    stock: 10,
    minStock: 1,
  });
  const prod = book.products[0];

  // Sale 2 -> stock 8; update qty to 4 -> stock 6
  book = recordSaleOrOrder(book, {
    type: "Sale",
    channel: "Instagram",
    customerName: "Zaid",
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
    ],
    account: "UPI",
  });
  assert.equal(book.products[0].stock, 8);
  const sale = book.transactions[0];
  book = updateSaleOrOrder(book, {
    id: sale.id,
    type: "Sale",
    channel: "Instagram",
    customerName: "Zaid Khan",
    lines: [
      {
        productId: prod.id,
        productName: prod.name,
        qty: 4,
        unitPriceMinor: prod.priceMinor,
        unitCostMinor: prod.costMinor,
        discountMinor: toMinor("100"),
        taxRate: 0,
      },
    ],
    account: "UPI",
  });
  assert.equal(book.products[0].stock, 6);
  assert.equal(book.transactions[0].totalMinor, toMinor("2300"));
  assert.equal(book.transactions[0].partyName, "Zaid Khan");

  // Purchase 5 -> stock 11; update qty to 3 -> stock 9
  book = recordPurchase(book, {
    supplierName: "Global Glass",
    supplierKind: "Wholesaler",
    lines: [
      {
        productId: prod.id,
        productName: prod.name,
        qty: 5,
        unitPriceMinor: toMinor("150"),
        unitCostMinor: prod.costMinor,
        discountMinor: 0,
        taxRate: 0,
      },
    ],
    account: "Bank",
  });
  assert.equal(book.products[0].stock, 11);
  const pur = book.transactions[0];
  book = updatePurchase(book, {
    id: pur.id,
    partyId: pur.partyId,
    lines: [
      {
        productId: prod.id,
        productName: prod.name,
        qty: 3,
        unitPriceMinor: toMinor("150"),
        unitCostMinor: prod.costMinor,
        discountMinor: 0,
        taxRate: 0,
      },
    ],
    account: "Bank",
  });
  assert.equal(book.products[0].stock, 9);

  // Update expense
  book = recordExpense(book, {
    category: "Ads",
    amountMinor: toMinor("300"),
    account: "Cash",
  });
  const exp = book.transactions[0];
  book = updateExpense(book, {
    id: exp.id,
    category: "Marketing",
    amountMinor: toMinor("450"),
    account: "UPI",
  });
  assert.equal(book.transactions[0].category, "Marketing");
  assert.equal(book.transactions[0].totalMinor, toMinor("450"));

  // Update & delete party -> recover from 7-day trash
  const party = book.parties[0];
  book = updateParty(book, {
    id: party.id,
    name: "Global Glass Updated",
    kind: "Manufacturer",
    phone: "9111222333",
  });
  assert.equal(book.parties[0].name, "Global Glass Updated");
  book = deleteParty(book, party.id);
  assert.ok(!book.parties.some((p) => p.id === party.id));
  const partyTrash = activeTrashItems(book).find((t) => t.kind === "party");
  assert.ok(partyTrash);
  book = restoreFromTrash(book, partyTrash.id);
  assert.ok(book.parties.some((p) => p.id === party.id));

  // Language default is English and 19 languages are registered
  assert.equal(getSavedLang(), "en");
  assert.ok(LANGUAGE_OPTIONS.length >= 18);
  assert.equal(translate("en", "tab.Home"), "Home");
  assert.equal(translate("hi", "tab.Home"), "होम");
});

test("universal PDF invoice renders business name without logo and leaves empty signature blank", async () => {
  const { buildInvoicePDF } = await import("../src/core/pdf.ts");
  let book = createBook({ name: "Aurora Crafts", currency: "USD" });
  assert.equal(book.profile.ownerName, undefined);
  assert.equal(book.profile.phone, undefined);
  assert.equal(book.profile.logoDataUrl, undefined);
  assert.equal(book.profile.signatureDataUrl, undefined);

  book = addOrUpdateProduct(book, {
    name: "Ceramic Mug",
    sku: "CER-MUG-01",
    category: "Homeware",
    unit: "pcs",
    costMinor: 600,
    priceMinor: 1500,
    taxRate: 0,
    stock: 10,
    minStock: 1,
  });
  const mug = book.products[0];
  book = recordSaleOrOrder(book, {
    type: "Sale",
    channel: "In store",
    customerName: "Maya",
    lines: [
      {
        productId: mug.id,
        productName: mug.name,
        qty: 2,
        unitPriceMinor: mug.priceMinor,
        unitCostMinor: mug.costMinor,
        discountMinor: 0,
        taxRate: 0,
      },
    ],
    account: "Cash",
  });
  const doc = await buildInvoicePDF(book.profile, book.transactions[0]);
  const rawPdf = Buffer.from(doc.output("arraybuffer")).toString("latin1");
  assert.ok(rawPdf.includes("AURORA CRAFTS"));
  assert.ok(!rawPdf.includes("Kashif Khatri"));
  assert.ok(!rawPdf.includes("Odour Elixirs"));
});

test("customer accounts assign unique IDs, search by name/phone/ID, handle duplicate names, and track paid vs due", () => {
  let book = createBook({ name: "Odour Elixirs", currency: "INR" });
  book = addOrUpdateProduct(book, {
    name: "Oud Mist",
    sku: "OUD-01",
    category: "Perfume",
    unit: "pcs",
    costMinor: toMinor("150"),
    priceMinor: toMinor("500"),
    taxRate: 0,
    stock: 50,
    minStock: 2,
  });
  const prod = book.products[0];

  // First customer auto-gets CUST-AAR-01
  book = recordSaleOrOrder(book, {
    type: "Sale",
    channel: "WhatsApp",
    customerName: "Aarav Sharma",
    customerPhone: "+91 98765-43210",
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
    account: "UPI",
    paidMinor: 0,
  });

  // Second customer with same name gets distinct CUST-AAR-02 when createNewCustomer is chosen
  assert.equal(findDuplicateCustomersByName(book, "aarav sharma").length, 1);
  assert.equal(generateCustomerCode("Aarav Sharma", book.parties), "CUST-AAR-02");
  book = recordSaleOrOrder(book, {
    type: "Sale",
    channel: "In store",
    customerName: "Aarav Sharma",
    customerPhone: "9111222333",
    createNewCustomer: true,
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
    ],
    account: "Cash",
  });

  assert.equal(book.parties.length, 2);
  assert.equal(findDuplicateCustomersByName(book, "Aarav Sharma").length, 2);
  assert.deepEqual(
    book.parties.map((p) => p.customerCode).sort(),
    ["CUST-AAR-01", "CUST-AAR-02"],
  );

  // Search by phone digits and by customer ID
  const byPhone = findCustomerMatches(book, "9876543210");
  assert.equal(byPhone.length, 1);
  assert.equal(byPhone[0].customerCode, "CUST-AAR-01");

  const byId = findCustomerMatches(book, "CUST-AAR-02");
  assert.equal(byId.length, 1);
  assert.equal(byId[0].phone, "9111222333");

  // Reject colliding manual Customer ID
  assert.throws(
    () =>
      addParty(book, {
        name: "Another Buyer",
        kind: "Customer",
        customerCode: "CUST-AAR-01",
      }),
    /already in use/,
  );

  // Customer ledgers track Paid vs Due and settle cleanly
  let ledgers = computeCustomerLedgers(book);
  const cust1 = ledgers.find((c) => c.customerCode === "CUST-AAR-01")!;
  const cust2 = ledgers.find((c) => c.customerCode === "CUST-AAR-02")!;
  assert.equal(cust1.balanceDueMinor, toMinor("500"));
  assert.equal(cust2.balanceDueMinor, 0);
  assert.equal(cust2.paidMinor, toMinor("1000"));

  book = settleCustomerAccount(book, cust1.key, toMinor("500"), "UPI", "Settled via GPay");
  ledgers = computeCustomerLedgers(book);
  assert.equal(ledgers.find((c) => c.customerCode === "CUST-AAR-01")!.balanceDueMinor, 0);
  assert.equal(ledgers.find((c) => c.customerCode === "CUST-AAR-01")!.paidMinor, toMinor("500"));
});
