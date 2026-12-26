import assert from "node:assert/strict";
import test from "node:test";
import { toMinor } from "../src/core/money.ts";
import {
  addOrUpdateProduct,
  addParty,
  allocateNumber,
  applyCustomerCredit,
  createBook,
  deleteTransaction,
  getCustomerCreditBalance,
  recordSaleOrOrder,
  returnSale,
  settleTransaction,
} from "../src/core/ledger.ts";
import type { LedgerBook } from "../src/core/types.ts";
import { encodeCompact } from "../src/storage/compact.ts";
import {
  canonicalV2DriveName,
  syncBookNow,
  type DriveFileMeta,
  type DriveTransport,
} from "../src/storage/drive.ts";

// Import the module we will implement next
import { mergeBooks, resolveSyncConflict } from "../src/core/sync.ts";

test("Phase 2B.1: device code prevents invoice number clashes and merge never renames shared numbers", () => {
  const base = createBook({ name: "Code Shop", currency: "INR" });
  const a1 = allocateNumber(base, "INV", "A7");
  const b1 = allocateNumber(base, "INV", "B9");
  assert.notEqual(a1.number, b1.number);
  assert.match(a1.number, /^INV-A7-0001$/);
  assert.match(b1.number, /^INV-B9-0001$/);

  // Simulate two legacy records that already share INV-0001 across two offline devices
  let devA = addOrUpdateProduct(base, {
    name: "Item A",
    sku: "ITM-1",
    category: "General",
    unit: "pcs",
    costMinor: toMinor("100"),
    priceMinor: toMinor("500"),
    taxRate: 0,
    stock: 10,
    minStock: 1,
  });
  const prod = devA.products[0];
  let devB = JSON.parse(JSON.stringify(devA)) as LedgerBook;

  devA = recordSaleOrOrder(devA, {
    date: "2026-12-20",
    type: "Sale",
    channel: "In store",
    lines: [{ productId: prod.id, productName: prod.name, qty: 1, unitPriceMinor: toMinor("500"), unitCostMinor: toMinor("100"), discountMinor: 0, taxRate: 0 }],
    account: "Cash",
  });
  devB = recordSaleOrOrder(devB, {
    date: "2026-12-20",
    type: "Sale",
    channel: "In store",
    lines: [{ productId: prod.id, productName: prod.name, qty: 2, unitPriceMinor: toMinor("500"), unitCostMinor: toMinor("100"), discountMinor: 0, taxRate: 0 }],
    account: "UPI",
  });

  const merged = mergeBooks(devA, devB);
  // Both sales are kept AND neither shared invoice number is silently renamed
  assert.equal(merged.book.transactions.length, 2);
  const numbers = merged.book.transactions.map((t) => t.number);
  assert.deepEqual(numbers, ["INV-0001", "INV-0001"]);
  // Both offline sales subtracted from stock: 10 - 1 - 2 = 7
  assert.equal(merged.book.products[0].stock, 7);
  // Conflict surfaced for duplicate number
  assert.ok(merged.conflicts.some((c) => c.kind === "duplicate-number"));
});

test("Phase 2B.2: concurrent edits on both devices keep both versions without trusting device clocks", () => {
  let base = createBook({ name: "Conflict Shop", currency: "INR" });
  base = addOrUpdateProduct(base, {
    name: "Item B",
    sku: "ITM-2",
    category: "General",
    unit: "pcs",
    costMinor: toMinor("100"),
    priceMinor: toMinor("500"),
    taxRate: 0,
    stock: 10,
    minStock: 1,
  });
  const devA = JSON.parse(JSON.stringify(base)) as LedgerBook;
  const devB = JSON.parse(JSON.stringify(base)) as LedgerBook;

  // Device A edits price with an OLDER clock
  devA.products[0].priceMinor = toMinor("600");
  devA.products[0].updatedAt = "2026-12-20T08:00:00.000Z";
  // Device B edits price with a NEWER clock
  devB.products[0].priceMinor = toMinor("750");
  devB.products[0].updatedAt = "2026-12-20T12:00:00.000Z";

  const merged = mergeBooks(devA, devB);
  const conflict = merged.conflicts.find((c) => c.kind === "edit-conflict");
  assert.ok(conflict, "Expected edit-conflict keeping both versions");
  assert.equal((conflict.localRecord as { priceMinor: number }).priceMinor, toMinor("600"));
  assert.equal((conflict.remoteRecord as { priceMinor: number }).priceMinor, toMinor("750"));

  // User explicitly chooses remote version
  const resolved = resolveSyncConflict(merged.book, conflict.id, "remote");
  assert.equal(resolved.products[0].priceMinor, toMinor("750"));
  assert.equal((resolved.syncConflicts || []).length, 0);
});

test("Phase 2B.3: restoring a safety copy surfaces other device entries for review instead of hiding them", () => {
  let base = createBook({ name: "Restore Shop", currency: "INR" });
  base = addOrUpdateProduct(base, {
    name: "Item C",
    sku: "ITM-3",
    category: "General",
    unit: "pcs",
    costMinor: toMinor("100"),
    priceMinor: toMinor("400"),
    taxRate: 0,
    stock: 10,
    minStock: 1,
  });
  const prod = base.products[0];

  const restored = JSON.parse(JSON.stringify(base)) as LedgerBook;
  restored.syncEpoch = 2; // bumped on restore
  restored.rev = 10;

  let otherDevice = JSON.parse(JSON.stringify(base)) as LedgerBook;
  otherDevice.syncEpoch = 1;
  otherDevice = recordSaleOrOrder(otherDevice, {
    date: "2026-12-22",
    type: "Sale",
    channel: "In store",
    lines: [{ productId: prod.id, productName: prod.name, qty: 1, unitPriceMinor: toMinor("400"), unitCostMinor: toMinor("100"), discountMinor: 0, taxRate: 0 }],
    account: "Cash",
  });

  const merged = mergeBooks(restored, otherDevice);
  const review = merged.conflicts.filter((c) => c.kind === "restore-review");
  assert.equal(review.length, 1);
  // Restored book does not silently absorb OR silently discard the other device's entry
  assert.equal(merged.book.transactions.length, 0);
  // User chooses to keep the entry from the other device
  const afterKeep = resolveSyncConflict(merged.book, review[0].id, "remote");
  assert.equal(afterKeep.transactions.length, 1);
});

test("Phase 2B.4: flags store credit spent twice or an invoice paid twice on offline devices", () => {
  let base = createBook({ name: "Double Spend Shop", currency: "INR" });
  base = addParty(base, { name: "Neha", kind: "Customer" });
  base = addOrUpdateProduct(base, {
    name: "Item D",
    sku: "ITM-4",
    category: "General",
    unit: "pcs",
    costMinor: toMinor("100"),
    priceMinor: toMinor("500"),
    taxRate: 0,
    stock: 20,
    minStock: 1,
  });
  const cust = base.parties[0];
  const prod = base.products[0];

  // Give customer ₹500 store credit via returned paid sale
  base = recordSaleOrOrder(base, {
    date: "2026-12-18",
    type: "Sale",
    channel: "In store",
    partyId: cust.id,
    lines: [{ productId: prod.id, productName: prod.name, qty: 1, unitPriceMinor: toMinor("500"), unitCostMinor: toMinor("100"), discountMinor: 0, taxRate: 0 }],
    account: "Cash",
  });
  base = returnSale(base, base.transactions[0].id, { mode: "credit" });
  assert.equal(getCustomerCreditBalance(base, cust.id), toMinor("500"));

  // Credit sale of ₹500 synced to both devices
  base = recordSaleOrOrder(base, {
    date: "2026-12-19",
    type: "Sale",
    channel: "In store",
    partyId: cust.id,
    lines: [{ productId: prod.id, productName: prod.name, qty: 1, unitPriceMinor: toMinor("500"), unitCostMinor: toMinor("100"), discountMinor: 0, taxRate: 0 }],
    account: "Cash",
    paidMinor: 0,
  });
  const targetSale = base.transactions[0];

  let devA = JSON.parse(JSON.stringify(base)) as LedgerBook;
  let devB = JSON.parse(JSON.stringify(base)) as LedgerBook;

  // Device A pays the invoice via UPI while offline
  devA = settleTransaction(devA, targetSale.id, toMinor("500"), "UPI");
  // Device B pays the same invoice via Cash while offline
  devB = settleTransaction(devB, targetSale.id, toMinor("500"), "Cash");

  const paidMerge = mergeBooks(devA, devB);
  assert.ok(paidMerge.conflicts.some((c) => c.kind === "overpayment"));

  // Now test double-spent store credit across two new sales offline
  let cA = JSON.parse(JSON.stringify(base)) as LedgerBook;
  let cB = JSON.parse(JSON.stringify(base)) as LedgerBook;
  cA = applyCustomerCredit(cA, cust.id, targetSale.id, toMinor("500"));
  cB = recordSaleOrOrder(cB, {
    date: "2026-12-20",
    type: "Sale",
    channel: "In store",
    partyId: cust.id,
    lines: [{ productId: prod.id, productName: prod.name, qty: 1, unitPriceMinor: toMinor("500"), unitCostMinor: toMinor("100"), discountMinor: 0, taxRate: 0 }],
    account: "Cash",
    paidMinor: 0,
  });
  cB = applyCustomerCredit(cB, cust.id, cB.transactions[0].id, toMinor("500"));

  const creditMerge = mergeBooks(cA, cB);
  assert.ok(creditMerge.conflicts.some((c) => c.kind === "credit-overdraft"));
});

test("Phase 2B.5: two upgraded devices creating v2 sync file simultaneously merge both files; legacy v1 file cannot overwrite v2", async () => {
  const files = new Map<string, { meta: DriveFileMeta; bytes: Uint8Array }>();
  let nextId = 1;
  const cloud: DriveTransport = {
    async listFiles() {
      return [...files.values()].map((f) => f.meta);
    },
    async upsertFile(_tok, book, bytes, existingFileId) {
      const id = existingFileId || `f_${nextId++}`;
      const isV2 = true;
      const meta: DriveFileMeta = {
        id,
        name: canonicalV2DriveName(book.id, book.profile.name),
        size: String(bytes.byteLength),
        appProperties: isV2
          ? {
              bookIdV2: book.id,
              syncFormat: "2",
              schemaVersion: String(book.version),
              rev: String(book.rev),
              title: book.profile.name,
              updatedAt: book.updatedAt,
            }
          : {},
      };
      files.set(id, { meta, bytes });
      return meta;
    },
    async downloadBytes(_tok, fileId) {
      const found = files.get(fileId);
      if (!found) throw Error("Not found");
      return found.bytes;
    },
  };

  let base = createBook({ name: "Drive Shop", currency: "INR" });
  base = addOrUpdateProduct(base, {
    name: "Item A",
    sku: "ITM-1",
    category: "General",
    unit: "pcs",
    costMinor: toMinor("100"),
    priceMinor: toMinor("500"),
    taxRate: 0,
    stock: 10,
    minStock: 1,
  });
  const prod = base.products[0];

  // Simulate TWO upgraded devices that both created a v2 sync file at the same time
  const devA = recordSaleOrOrder(JSON.parse(JSON.stringify(base)), {
    date: "2026-12-20",
    type: "Sale",
    channel: "In store",
    lines: [{ productId: prod.id, productName: prod.name, qty: 1, unitPriceMinor: toMinor("500"), unitCostMinor: toMinor("100"), discountMinor: 0, taxRate: 0 }],
    account: "Cash",
  });
  const devB = recordSaleOrOrder(JSON.parse(JSON.stringify(base)), {
    date: "2026-12-20",
    type: "Sale",
    channel: "In store",
    lines: [{ productId: prod.id, productName: prod.name, qty: 2, unitPriceMinor: toMinor("500"), unitCostMinor: toMinor("100"), discountMinor: 0, taxRate: 0 }],
    account: "UPI",
  });

  files.set("v2_a", {
    meta: {
      id: "v2_a",
      name: canonicalV2DriveName(base.id, base.profile.name),
      appProperties: { bookIdV2: base.id, syncFormat: "2", schemaVersion: "2", rev: String(devA.rev) },
    },
    bytes: await encodeCompact([devA]),
  });
  files.set("v2_b", {
    meta: {
      id: "v2_b",
      name: canonicalV2DriveName(base.id, base.profile.name),
      appProperties: { bookIdV2: base.id, syncFormat: "2", schemaVersion: "2", rev: String(devB.rev) },
    },
    bytes: await encodeCompact([devB]),
  });

  // Also add a legacy v1 file updated by an old device
  const v1Old = recordSaleOrOrder(JSON.parse(JSON.stringify(base)), {
    date: "2026-12-21",
    type: "Sale",
    channel: "In store",
    lines: [{ productId: prod.id, productName: prod.name, qty: 1, unitPriceMinor: toMinor("500"), unitCostMinor: toMinor("100"), discountMinor: 0, taxRate: 0 }],
    account: "Bank",
  });
  v1Old.version = 1;
  files.set("legacy_v1", {
    meta: {
      id: "legacy_v1",
      name: `Folio Sales Manager Backup - Drive Shop (${base.id}).lgz`,
      appProperties: { bookId: base.id, schemaVersion: "1", rev: "99", updatedAt: "2026-12-21T10:00:00.000Z" },
    },
    bytes: await encodeCompact([v1Old]),
  });

  const res = await syncBookNow(devA, "tok", cloud);
  // All 3 sales (v2_a, v2_b, legacy_v1) preserved!
  assert.equal(res.book.transactions.length, 3);
  // Legacy v1 file was NEVER overwritten (still version 1, rev 99)
  assert.equal(files.get("legacy_v1")?.meta.appProperties?.rev, "99");
  assert.equal(files.get("legacy_v1")?.meta.appProperties?.schemaVersion, "1");
  // Duplicate v2 files converged to canonical "v2_a"
  assert.equal(res.fileId, "v2_a");
  // Stock reflects all 3 sales: 10 - 1 - 2 - 1 = 6
  assert.equal(res.book.products[0].stock, 6);
  // Delete a transaction on devA and confirm tombstone propagates cleanly
  const afterDel = deleteTransaction(res.book, res.book.transactions[0].id);
  assert.ok(afterDel.tombstones?.some((t) => t.id === res.book.transactions[0].id));
});

test("Phase 2B.6: all new invoice and bill numbers use saved device code without changing old numbers", () => {
  let book = createBook({ name: "Device Code Shop", currency: "INR" });
  book.deviceId = "K7";
  book = addOrUpdateProduct(book, {
    name: "Item G",
    sku: "ITM-G",
    category: "General",
    unit: "pcs",
    costMinor: toMinor("100"),
    priceMinor: toMinor("500"),
    taxRate: 0,
    stock: 10,
    minStock: 1,
  });
  const prod = book.products[0];

  // Legacy record stays untouched
  book = recordSaleOrOrder(book, {
    date: "2026-12-20",
    type: "Sale",
    channel: "In store",
    lines: [{ productId: prod.id, productName: prod.name, qty: 1, unitPriceMinor: toMinor("500"), unitCostMinor: toMinor("100"), discountMinor: 0, taxRate: 0 }],
    account: "Cash",
    paidMinor: 0,
  });
  const sale = book.transactions[0];
  assert.match(sale.number, /^INV-K7-0001$/);

  book = settleTransaction(book, sale.id, toMinor("500"), "UPI");
  const pay = book.transactions.find((t) => t.type === "Payment")!;
  assert.match(pay.number, /^PAY-K7-0001$/);

  // Changing deviceId later must NOT alter existing sale or payment numbers
  book.deviceId = "M9";
  assert.equal(book.transactions.find((t) => t.id === sale.id)!.number, "INV-K7-0001");
  assert.equal(book.transactions.find((t) => t.id === pay.id)!.number, "PAY-K7-0001");
});

test("Phase 2B.7: manual stock edits survive merge and restore; unknown opening stock is flagged instead of guessed", () => {
  let base = createBook({ name: "Stock Merge Shop", currency: "INR" });
  base = addOrUpdateProduct(base, {
    name: "Item E",
    sku: "ITM-5",
    category: "General",
    unit: "pcs",
    costMinor: toMinor("100"),
    priceMinor: toMinor("400"),
    taxRate: 0,
    stock: 10,
    minStock: 1,
  });
  const prod = base.products[0];

  // Manual stock edit: owner recounts shelf and updates 10 -> 14
  const devA = addOrUpdateProduct(base, { ...prod, stock: 14 });
  let devB = JSON.parse(JSON.stringify(base)) as LedgerBook;
  devB = recordSaleOrOrder(devB, {
    date: "2026-12-20",
    type: "Sale",
    channel: "In store",
    lines: [{ productId: prod.id, productName: prod.name, qty: 2, unitPriceMinor: toMinor("400"), unitCostMinor: toMinor("100"), discountMinor: 0, taxRate: 0 }],
    account: "Cash",
  });

  // Merge devA (+4 manual adjustment -> 14) with devB (-2 sale -> 8) => 12
  const merged = mergeBooks(devA, devB);
  assert.equal(merged.book.products[0].stock, 12);

  // Unknown opening stock (no openingStock, no purchase/sale history mismatch) gets flagged
  const unknownBook = JSON.parse(JSON.stringify(base)) as LedgerBook;
  delete unknownBook.products[0].openingStock;
  unknownBook.products[0].stock = 7;
  const other = JSON.parse(JSON.stringify(base)) as LedgerBook;
  delete other.products[0].openingStock;
  other.products[0].stock = 9;
  const unknownMerged = mergeBooks(unknownBook, other);
  assert.ok(unknownMerged.conflicts.some((c) => c.summary.toLowerCase().includes("opening stock")));
});

test("Phase 2B.8: resolved conflict never returns on subsequent merges across two devices", () => {
  let base = createBook({ name: "No Repeat Shop", currency: "INR" });
  base = addOrUpdateProduct(base, {
    name: "Item F",
    sku: "ITM-6",
    category: "General",
    unit: "pcs",
    costMinor: toMinor("100"),
    priceMinor: toMinor("500"),
    taxRate: 0,
    stock: 10,
    minStock: 1,
  });
  const devA = JSON.parse(JSON.stringify(base)) as LedgerBook;
  const devB = JSON.parse(JSON.stringify(base)) as LedgerBook;
  devA.products[0].priceMinor = toMinor("550");
  devB.products[0].priceMinor = toMinor("650");

  const m1 = mergeBooks(devA, devB);
  const c1 = m1.conflicts.find((c) => c.kind === "edit-conflict")!;
  assert.ok(c1);

  const resolved = resolveSyncConflict(m1.book, c1.id, "local");
  assert.equal((resolved.syncConflicts || []).length, 0);
  assert.ok(resolved.resolvedConflictIds?.includes(c1.id));

  // Re-merging with the exact same stale devB must NOT resurrect the resolved conflict!
  const m2 = mergeBooks(resolved, devB);
  assert.equal(
    (m2.book.syncConflicts || []).filter((c) => c.kind === "edit-conflict").length,
    0,
  );
});
