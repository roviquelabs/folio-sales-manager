import assert from "node:assert/strict";
import test from "node:test";
import { formatCompactAxisTick, formatCompactMoney } from "../src/core/money.ts";

test("formatCompactMoney keeps values below 1 lakh in full standard INR format", () => {
  const res = formatCompactMoney(1_540_000, "INR"); // ₹15,400.00
  assert.equal(res.isCompact, false);
  assert.equal(res.compact, "₹15,400.00");
  assert.equal(res.full, "₹15,400.00");
});

test("formatCompactMoney formats lakhs and crores compactly while preserving exact full string", () => {
  const lakh = formatCompactMoney(12_500_000, "INR"); // ₹1,25,000.00
  assert.equal(lakh.isCompact, true);
  assert.equal(lakh.compact, "₹1.25L");
  assert.equal(lakh.full, "₹1,25,000.00");

  const bigLakh = formatCompactMoney(450_000_000, "INR"); // ₹45,00,000.00
  assert.equal(bigLakh.isCompact, true);
  assert.equal(bigLakh.compact, "₹45L");

  const crore = formatCompactMoney(12_500_000_000, "INR"); // ₹12,50,00,000.00
  assert.equal(crore.isCompact, true);
  assert.equal(crore.compact, "₹12.5Cr");
  assert.equal(crore.full, "₹12,50,00,000.00");

  const neg = formatCompactMoney(-25_000_000, "INR"); // -₹2,50,000.00
  assert.equal(neg.isCompact, true);
  assert.equal(neg.compact, "-₹2.5L");
});

test("formatCompactAxisTick formats Y-axis labels compactly", () => {
  assert.equal(formatCompactAxisTick(0, "INR"), "₹0");
  assert.equal(formatCompactAxisTick(5_000_000, "INR"), "₹50K");
  assert.equal(formatCompactAxisTick(12_000_000, "INR"), "₹1.2L");
  assert.equal(formatCompactAxisTick(3_500_000_000, "INR"), "₹3.5Cr");
});
