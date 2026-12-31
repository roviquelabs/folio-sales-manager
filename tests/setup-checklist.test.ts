import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  computeSetupChecklist,
  HELP_ARTICLES,
  GLOSSARY_TERMS,
  isSetupChecklistDismissed,
  setSetupChecklistDismissed,
  SETUP_CHECKLIST_DISMISSED_KEY,
  type ChecklistStorageLike,
} from "../src/core/helpContent.ts";
import { createBook, addParty, addOrUpdateProduct, recordPurchase, recordSaleOrOrder } from "../src/core/ledger.ts";

describe("Setup Checklist & Help Centre", () => {
  it("tracks real completed business records and never marks tasks done prematurely", () => {
    let book = createBook({ name: "My Store", currency: "INR" });
    const initial = computeSetupChecklist(book, false);
    assert.equal(initial.find((s) => s.id === "business")?.done, true);
    assert.equal(initial.find((s) => s.id === "product")?.done, false);
    assert.equal(initial.find((s) => s.id === "customer")?.done, false);
    assert.equal(initial.find((s) => s.id === "purchase")?.done, false);
    assert.equal(initial.find((s) => s.id === "sale")?.done, false);
    assert.equal(initial.find((s) => s.id === "backup")?.done, false);

    book = addOrUpdateProduct(book, {
      name: "Widget",
      sku: "WDG-1",
      category: "General",
      unit: "pcs",
      costMinor: 5_000,
      priceMinor: 10_000,
      stock: 10,
      minStock: 2,
      taxRate: 0,
    });
    book = addParty(book, { name: "Riya", kind: "Customer", phone: "9876543210" });
    const prod = book.products[0];
    book = recordPurchase(book, {
      date: "2026-12-31",
      lines: [
        {
          productId: prod.id,
          productName: prod.name,
          qty: 2,
          unitPriceMinor: 5_000,
          unitCostMinor: 5_000,
          discountMinor: 0,
          taxRate: 0,
        },
      ],
      paidMinor: 10_000,
      account: "Cash",
    });
    book = recordSaleOrOrder(book, {
      type: "Sale",
      channel: "In store",
      date: "2026-12-31",
      lines: [
        {
          productId: prod.id,
          productName: prod.name,
          qty: 1,
          unitPriceMinor: 10_000,
          unitCostMinor: 5_000,
          discountMinor: 0,
          taxRate: 0,
        },
      ],
      discountMinor: 0,
      paidMinor: 10_000,
      account: "Cash",
    });

    const completed = computeSetupChecklist(book, true);
    assert.ok(completed.every((s) => s.done));
  });

  it("exposes concise Help Centre articles and glossary terms with current Dodo pricing", () => {
    assert.ok(HELP_ARTICLES.length >= 6);
    assert.ok(GLOSSARY_TERMS.attribute.length > 0);
    assert.ok(GLOSSARY_TERMS.sku.length > 0);
    const billing = HELP_ARTICLES.find((a) => a.id === "account-billing");
    assert.ok(billing?.body.includes("₹249"));
    assert.ok(billing?.body.includes("₹1,999"));
    assert.ok(!billing?.body.toLowerCase().includes("cashfree"));
  });

  it("persists dismiss and reopen cleanly using a single shared storage key", () => {
    const map = new Map<string, string>();
    const storage: ChecklistStorageLike = {
      getItem: (k) => map.get(k) ?? null,
      setItem: (k, v) => {
        map.set(k, v);
      },
      removeItem: (k) => {
        map.delete(k);
      },
    };
    assert.equal(isSetupChecklistDismissed(storage), false);
    setSetupChecklistDismissed(true, storage);
    assert.equal(map.get(SETUP_CHECKLIST_DISMISSED_KEY), "1");
    assert.equal(isSetupChecklistDismissed(storage), true);

    setSetupChecklistDismissed(false, storage);
    assert.equal(map.has(SETUP_CHECKLIST_DISMISSED_KEY), false);
    assert.equal(isSetupChecklistDismissed(storage), false);
  });
});
