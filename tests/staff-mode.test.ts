import assert from "node:assert/strict";
import test from "node:test";
import {
  isActionBlockedInStaffMode,
  loadStaffMode,
  persistStaffMode,
  preserveProductCostInStaffMode,
} from "../src/core/staffMode.ts";

test("Staff mode blocks all restricted actions and allows sales & payments", () => {
  const blocked = [
    "delete-transaction",
    "delete-product",
    "delete-party",
    "empty-trash",
    "delete-trash-item",
    "edit-business",
    "google-sync",
    "backup",
    "restore",
    "safety-copy",
    "export",
    "admin",
  ] as const;

  for (const action of blocked) {
    assert.equal(isActionBlockedInStaffMode(true, action), true, `Expected ${action} blocked`);
    assert.equal(isActionBlockedInStaffMode(false, action), false, `Expected ${action} allowed when off`);
  }

  // Staff can still record sales and payments
  for (const allowed of ["record-sale", "record-payment", "view-stock", "record-purchase"] as const) {
    assert.equal(isActionBlockedInStaffMode(true, allowed), false, `Expected ${allowed} allowed`);
  }
});

test("Staff mode preserves existing product cost when saving product edits", () => {
  assert.equal(preserveProductCostInStaffMode(true, 45000, 0), 45000);
  assert.equal(preserveProductCostInStaffMode(true, 45000, 12000), 45000);
  assert.equal(preserveProductCostInStaffMode(false, 45000, 12000), 12000);
  assert.equal(preserveProductCostInStaffMode(true, undefined, 12000), 0);
});

test("Staff mode persists across refresh and app restart", () => {
  const map = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => { map.set(k, v); },
    removeItem: (k: string) => { map.delete(k); },
  };
  assert.equal(loadStaffMode(mockStorage), false);
  persistStaffMode(true, mockStorage);
  assert.equal(loadStaffMode(mockStorage), true);
  persistStaffMode(false, mockStorage);
  assert.equal(loadStaffMode(mockStorage), false);
});
