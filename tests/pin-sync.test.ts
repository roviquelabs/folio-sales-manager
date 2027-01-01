import assert from "node:assert/strict";
import test from "node:test";
import { createBook } from "../src/core/ledger.ts";
import { mergeBooks } from "../src/core/sync.ts";

test("mergeBooks syncs hashed App Lock PIN from phone to PC and respects newer updates/removals", () => {
  const pcBook = createBook({ name: "Odour Studio", currency: "INR" });
  const phonePin = {
    length: 4 as const,
    salt: "abc123",
    hash: "deadbeef",
    updatedAt: "2027-01-01T10:00:00.000Z",
  };
  const phoneBook = {
    ...pcBook,
    rev: pcBook.rev + 1,
    pinLock: phonePin,
    pinLockUpdatedAt: phonePin.updatedAt,
  };

  // Phone enables PIN -> PC receives it via Drive merge
  const m1 = mergeBooks(pcBook, phoneBook);
  assert.equal(m1.changed, true);
  assert.equal(m1.book.pinLock?.hash, "deadbeef");
  assert.equal(m1.book.pinLockUpdatedAt, phonePin.updatedAt);

  // PC later removes PIN -> newer explicit null wins
  const pcRemoved = {
    ...m1.book,
    rev: m1.book.rev + 1,
    pinLock: null,
    pinLockUpdatedAt: "2027-01-01T12:00:00.000Z",
  };
  const m2 = mergeBooks(phoneBook, pcRemoved);
  assert.equal(m2.book.pinLock, null);
  assert.equal(m2.book.pinLockUpdatedAt, "2027-01-01T12:00:00.000Z");
});
