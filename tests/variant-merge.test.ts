import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  generateAttributeCombinations,
  type VariantCombinationRow,
} from "../src/core/variants.ts";
import type { VariantAttribute } from "../src/core/types.ts";

describe("Variant Combination Merge/Upsert Generator", () => {
  it("appends new combinations without wiping previously generated or edited variants", () => {
    const set1Attrs: VariantAttribute[] = [
      { id: "a1", name: "Option A", values: [{ id: "v1", value: "Type 1" }] },
      { id: "a2", name: "Option B", values: [{ id: "s1", value: "Small" }, { id: "s2", value: "Medium" }] },
    ];

    const initial: VariantCombinationRow[] = [
      { id: "blank1", variant: "", valueIds: [], sku: "", cost: "", price: "", stock: "", minStock: "2" },
    ];

    // Generate Set 1
    const afterSet1 = generateAttributeCombinations(set1Attrs, initial, "2");
    assert.equal(afterSet1.length, 2);

    // User enters price, stock, and SKU for Set 1
    const editedSet1 = afterSet1.map((row, idx) => ({
      ...row,
      price: idx === 0 ? "199" : "299",
      stock: idx === 0 ? "10" : "5",
      sku: idx === 0 ? "ITEM-T1-S" : "ITEM-T1-M",
    }));

    // User changes attributes to Set 2 (Type 2 + Large) and regenerates
    const set2Attrs: VariantAttribute[] = [
      { id: "a1", name: "Option A", values: [{ id: "v2", value: "Type 2" }] },
      { id: "a2", name: "Option B", values: [{ id: "s3", value: "Large" }] },
    ];

    const afterSet2 = generateAttributeCombinations(set2Attrs, editedSet1, "2");
    assert.equal(afterSet2.length, 3); // Set 1 (2 rows) + Set 2 (1 new row)

    // Verify Set 1 values are 100% preserved
    assert.equal(afterSet2[0].price, "199");
    assert.equal(afterSet2[0].stock, "10");
    assert.equal(afterSet2[0].sku, "ITEM-T1-S");
    assert.equal(afterSet2[1].price, "299");
    assert.equal(afterSet2[1].stock, "5");
    assert.equal(afterSet2[1].sku, "ITEM-T1-M");

    // Verify Set 2 was appended cleanly
    assert.equal(afterSet2[2].variant, "Type 2 / Large");

    // Calling Generate again with same attrs creates ZERO duplicates
    const deduped = generateAttributeCombinations(set2Attrs, afterSet2, "2");
    assert.equal(deduped.length, 3);
  });

  it("supports scoped/selective value subset generation and merges into existing table", () => {
    const attrs: VariantAttribute[] = [
      { id: "a1", name: "Tier", values: [{ id: "t1", value: "Standard" }, { id: "t2", value: "Pro" }] },
      { id: "a2", name: "Pack", values: [{ id: "p1", value: "Single" }, { id: "p2", value: "Box" }] },
    ];

    // First generate only Standard x Single
    const first = generateAttributeCombinations(attrs, [], "2", {
      selectedValueIds: { a1: ["t1"], a2: ["p1"] },
    });
    assert.equal(first.length, 1);
    assert.equal(first[0].variant, "Standard / Single");

    first[0].price = "150";
    first[0].stock = "20";

    // Next generate only Pro x Box and merge
    const merged = generateAttributeCombinations(attrs, first, "2", {
      selectedValueIds: { a1: ["t2"], a2: ["p2"] },
    });
    assert.equal(merged.length, 2);
    assert.equal(merged[0].price, "150");
    assert.equal(merged[0].stock, "20");
    assert.equal(merged[1].variant, "Pro / Box");
  });
});
