import test from "node:test";
import assert from "node:assert/strict";
import {
  filterOutstandingReceivables,
  getWhatsAppPdfShareMessage,
  resolveDockTabFromPoint,
} from "../src/core/receivables.ts";
import type { CustomerLedger } from "../src/core/ledger.ts";

function makeCustomer(overrides: Partial<CustomerLedger>): CustomerLedger {
  return {
    key: "c1",
    customerCode: "CUST-001",
    name: "Test Customer",
    kind: "Customer",
    totalBilledMinor: 10000,
    paidMinor: 10000,
    balanceDueMinor: 0,
    creditBalanceMinor: 0,
    orderCount: 1,
    orders: [],
    payments: [],
    ...overrides,
  };
}

test("filterOutstandingReceivables excludes zero-balance customers and sorts highest due first", () => {
  const input = [
    makeCustomer({ key: "paid", name: "Paid Co", balanceDueMinor: 0 }),
    makeCustomer({ key: "low", name: "Low Due", balanceDueMinor: 5000 }),
    makeCustomer({ key: "high", name: "High Due", balanceDueMinor: 25000 }),
    makeCustomer({ key: "neg", name: "Overpaid", balanceDueMinor: -100 }),
  ];
  const result = filterOutstandingReceivables(input);
  assert.deepEqual(
    result.map((c) => c.key),
    ["high", "low"],
  );
});

test("resolveDockTabFromPoint detects hovered item and returns null outside dock bounds", () => {
  const items = [
    { id: "Home", left: 10, right: 58, top: 760, bottom: 808 },
    { id: "Sales", left: 66, right: 114, top: 760, bottom: 808 },
    { id: "Stock", left: 122, right: 170, top: 760, bottom: 808 },
  ] as const;

  assert.equal(resolveDockTabFromPoint(30, 780, items), "Home");
  assert.equal(resolveDockTabFromPoint(90, 790, items), "Sales");
  assert.equal(resolveDockTabFromPoint(150, 770, items), "Stock");
  assert.equal(resolveDockTabFromPoint(250, 780, items), null);
  assert.equal(resolveDockTabFromPoint(90, 650, items), null);
});

test("getWhatsAppPdfShareMessage returns honest messages for shared, downloaded, and cancelled", () => {
  const shared = getWhatsAppPdfShareMessage("shared", "+919876543210");
  assert.equal(shared.tone, "ok");
  assert.match(shared.text, /share sheet/i);
  assert.match(shared.text, /WhatsApp/i);

  const downloaded = getWhatsAppPdfShareMessage("downloaded", "+919876543210");
  assert.equal(downloaded.tone, "warn");
  assert.match(downloaded.text, /downloaded/i);
  assert.match(downloaded.text, /attach/i);

  const cancelled = getWhatsAppPdfShareMessage("cancelled");
  assert.equal(cancelled.tone, "info");
  assert.match(cancelled.text, /cancelled/i);
});
