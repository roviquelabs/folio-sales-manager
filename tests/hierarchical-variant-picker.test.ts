import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildVariantDimensions,
  getValidOptionsForStep,
  groupProductsByParent,
  resolveExactVariant,
  selectAttributeValue,
} from "../src/core/variants.ts";
import { createBook, recordSaleOrOrder, returnSale } from "../src/core/ledger.ts";
import type { Product, VariantAttribute } from "../src/core/types.ts";

function makeProduct(partial: Partial<Product> & { id: string; name: string }): Product {
  return {
    sku: partial.id.toUpperCase(),
    category: "General",
    unit: "pcs",
    costMinor: 10_000,
    priceMinor: 20_000,
    stock: 5,
    minStock: 2,
    taxRate: 0,
    updatedAt: "2026-12-31T00:00:00Z",
    ...partial,
  };
}

describe("Hierarchical Variant Picker", () => {
  it("groups parent products only once while preserving non-variant products", () => {
    const attrs: VariantAttribute[] = [
      { id: "a_type", name: "Type", values: [{ id: "v_a", value: "Type A" }, { id: "v_b", value: "Type B" }] },
      { id: "a_size", name: "Size", values: [{ id: "s_1", value: "Small" }, { id: "s_2", value: "Large" }] },
    ];
    const products: Product[] = [
      makeProduct({ id: "p1", parentProductId: "par_1", name: "Sample Item", variant: "Type A / Small", variantAttributes: attrs, variantValueIds: ["v_a", "s_1"] }),
      makeProduct({ id: "p2", parentProductId: "par_1", name: "Sample Item", variant: "Type A / Large", variantAttributes: attrs, variantValueIds: ["v_a", "s_2"] }),
      makeProduct({ id: "p3", parentProductId: "par_1", name: "Sample Item", variant: "Type B / Small", variantAttributes: attrs, variantValueIds: ["v_b", "s_1"] }),
      makeProduct({ id: "simple", name: "Plain Item" }),
    ];

    const groups = groupProductsByParent(products, products);
    assert.equal(groups.length, 2);
    assert.equal(groups[0].parentName, "Sample Item");
    assert.equal(groups[0].hasMultipleVariants, true);
    assert.equal(groups[0].totalVariantCount, 3);
    assert.equal(groups[1].parentName, "Plain Item");
    assert.equal(groups[1].hasMultipleVariants, false);
  });

  it("supports 1 attribute and 2 attributes with valid-only combinations", () => {
    // 1 attribute
    const singleAttr: VariantAttribute[] = [
      { id: "opt", name: "Tier", values: [{ id: "t1", value: "Basic" }, { id: "t2", value: "Plus" }] },
    ];
    const oneAttrProds = [
      makeProduct({ id: "o1", parentProductId: "par_o", name: "Plan Box", variant: "Basic", variantAttributes: singleAttr, variantValueIds: ["t1"] }),
      makeProduct({ id: "o2", parentProductId: "par_o", name: "Plan Box", variant: "Plus", variantAttributes: singleAttr, variantValueIds: ["t2"] }),
    ];
    const d1 = buildVariantDimensions(oneAttrProds);
    assert.equal(d1.length, 1);
    assert.equal(getValidOptionsForStep(oneAttrProds, d1, {}, 0).length, 2);
    assert.equal(resolveExactVariant(oneAttrProds, d1, { opt: "t2" })?.id, "o2");

    // 2 attributes with asymmetric valid combinations (Type A has 6/12, Type B has 8/30/100)
    const attrs: VariantAttribute[] = [
      { id: "style", name: "Style", values: [{ id: "st_a", value: "Style A" }, { id: "st_b", value: "Style B" }] },
      { id: "pack", name: "Pack", values: [{ id: "p6", value: "6u" }, { id: "p8", value: "8u" }, { id: "p12", value: "12u" }, { id: "p30", value: "30u" }] },
    ];
    const twoAttrProds = [
      makeProduct({ id: "a6", parentProductId: "par_2", name: "Mix", variant: "Style A / 6u", variantAttributes: attrs, variantValueIds: ["st_a", "p6"] }),
      makeProduct({ id: "a12", parentProductId: "par_2", name: "Mix", variant: "Style A / 12u", variantAttributes: attrs, variantValueIds: ["st_a", "p12"] }),
      makeProduct({ id: "b8", parentProductId: "par_2", name: "Mix", variant: "Style B / 8u", variantAttributes: attrs, variantValueIds: ["st_b", "p8"] }),
      makeProduct({ id: "b30", parentProductId: "par_2", name: "Mix", variant: "Style B / 30u", variantAttributes: attrs, variantValueIds: ["st_b", "p30"] }),
    ];
    const d2 = buildVariantDimensions(twoAttrProds);
    assert.deepEqual(
      getValidOptionsForStep(twoAttrProds, d2, { style: "st_a" }, 1).map((o) => o.value),
      ["6u", "12u"],
    );
    assert.deepEqual(
      getValidOptionsForStep(twoAttrProds, d2, { style: "st_b" }, 1).map((o) => o.value),
      ["8u", "30u"],
    );
    // Invalid combination must NEVER resolve
    assert.equal(resolveExactVariant(twoAttrProds, d2, { style: "st_a", pack: "p30" }), null);
  });

  it("supports 3+ custom attributes and resets invalid dependent selections", () => {
    const attrs: VariantAttribute[] = [
      { id: "c", name: "Finish", values: [{ id: "c1", value: "Matte" }, { id: "c2", value: "Gloss" }] },
      { id: "m", name: "Material", values: [{ id: "m1", value: "Cotton" }, { id: "m2", value: "Wool" }] },
      { id: "s", name: "Measure", values: [{ id: "s1", value: "M" }, { id: "s2", value: "XL" }] },
    ];
    const prods = [
      makeProduct({ id: "v1", parentProductId: "par_3", name: "Garment", variant: "Matte / Cotton / M", variantAttributes: attrs, variantValueIds: ["c1", "m1", "s1"], stock: 0 }),
      makeProduct({ id: "v2", parentProductId: "par_3", name: "Garment", variant: "Matte / Cotton / XL", variantAttributes: attrs, variantValueIds: ["c1", "m1", "s2"], stock: 7 }),
      makeProduct({ id: "v3", parentProductId: "par_3", name: "Garment", variant: "Gloss / Wool / M", variantAttributes: attrs, variantValueIds: ["c2", "m2", "s1"], stock: 4 }),
    ];

    const dims = buildVariantDimensions(prods);
    assert.equal(dims.length, 3);

    // Select Matte / Cotton / XL
    let sel = selectAttributeValue(prods, dims, {}, 0, "c1");
    sel = selectAttributeValue(prods, dims, sel, 1, "m1");
    sel = selectAttributeValue(prods, dims, sel, 2, "s2");
    assert.equal(resolveExactVariant(prods, dims, sel)?.id, "v2");

    // Switching Finish to Gloss resets invalid Material (Cotton) & Measure (XL)
    sel = selectAttributeValue(prods, dims, sel, 0, "c2");
    assert.equal(sel.c, "c2");
    assert.equal(sel.m, undefined);
    assert.equal(sel.s, undefined);

    // Out-of-stock variant resolves accurately without substituting an in-stock sibling
    const oos = resolveExactVariant(prods, dims, { c: "c1", m: "m1", s: "s1" });
    assert.equal(oos?.id, "v1");
    assert.equal(oos?.stock, 0);
  });

  it("supports legacy slash-separated sibling variants and preserves exact stock on sale + return", () => {
    const legacy = [
      makeProduct({ id: "l1", parentProductId: "par_l", name: "Device", variant: "6GB / 128GB", sku: "DEV-6-128", stock: 5, priceMinor: 150_000 }),
      makeProduct({ id: "l2", parentProductId: "par_l", name: "Device", variant: "8GB / 256GB", sku: "DEV-8-256", stock: 3, priceMinor: 190_000 }),
    ];
    const dims = buildVariantDimensions(legacy);
    assert.equal(dims.length, 2);
    const chosen = resolveExactVariant(legacy, dims, {
      seg_0: "seg_0_8gb",
      seg_1: "seg_1_256gb",
    });
    assert.equal(chosen?.id, "l2");
    assert.equal(chosen?.sku, "DEV-8-256");

    // Record a sale of multiple variants of the same parent -> exact stock deduction + return
    let book = createBook({ name: "Test Store", currency: "INR" });
    book = { ...book, products: legacy };
    book = recordSaleOrOrder(book, {
      type: "Sale",
      channel: "In store",
      date: "2026-12-31",
      lines: [
        {
          productId: "l1",
          productName: "Device · 6GB / 128GB",
          qty: 1,
          unitPriceMinor: 150_000,
          unitCostMinor: 10_000,
          discountMinor: 0,
          taxRate: 0,
        },
        {
          productId: "l2",
          productName: "Device · 8GB / 256GB",
          qty: 2,
          unitPriceMinor: 190_000,
          unitCostMinor: 10_000,
          discountMinor: 0,
          taxRate: 0,
        },
      ],
      discountMinor: 0,
      paidMinor: 530_000,
      account: "Cash",
    });
    assert.equal(book.products.find((p) => p.id === "l1")?.stock, 4);
    assert.equal(book.products.find((p) => p.id === "l2")?.stock, 1);

    // Return restores exact variant stocks
    const txId = book.transactions[0].id;
    book = returnSale(book, txId);
    assert.equal(book.products.find((p) => p.id === "l1")?.stock, 5);
    assert.equal(book.products.find((p) => p.id === "l2")?.stock, 3);
  });
});
