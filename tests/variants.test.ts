import assert from "node:assert/strict";
import { test } from "node:test";
import {
  addOrUpdateProduct,
  addProductWithVariants,
  createBook,
  recordPurchase,
  recordSaleOrOrder,
  returnSale,
} from "../src/core/ledger.ts";
import { toMinor } from "../src/core/money.ts";
import { decodeCompact, encodeCompact } from "../src/storage/compact.ts";
import {
  archiveVariantSafely,
  filterProductsByStockAndQuery,
  generateAttributeCombinations,
  groupProductsByParent,
  isProductReferencedInHistory,
  renameAttributeInDefs,
  renameAttributeValueInDefs,
} from "../src/core/variants.ts";

test("Variants: flexible attribute generation, duplicate prevention, rename, regeneration preserves SKU/price/stock", () => {
  let attrs = [
    {
      id: "attr_1",
      name: "Option A",
      values: [
        { id: "v_a1", value: "Val 1" },
        { id: "v_a2", value: "Val 2" },
        { id: "v_dup", value: "val 1" }, // duplicate value (case-insensitive)
      ],
    },
    {
      id: "attr_2",
      name: "Option B",
      values: [
        { id: "v_b1", value: "Type X" },
        { id: "v_b2", value: "Type Y" },
      ],
    },
  ];

  // 2 unique x 2 unique = 4 combinations (duplicate ignored!)
  const firstGen = generateAttributeCombinations(attrs, [], "3");
  assert.equal(firstGen.length, 4);

  // User fills SKU, purchase price, selling price, and stock on first combo
  firstGen[0] = {
    ...firstGen[0],
    sku: "CUST-SKU-1",
    cost: "100",
    price: "250",
    stock: "12",
    minStock: "4",
  };

  // Remove duplicate test entry, rename attribute and value (stable IDs stay the same!)
  attrs[0] = { ...attrs[0], values: attrs[0].values.filter((v) => v.id !== "v_dup") };
  attrs = renameAttributeInDefs(attrs, "attr_1", "Primary Option");
  attrs = renameAttributeValueInDefs(attrs, "attr_1", "v_a1", "Val 1 Renamed");

  // Add a 3rd value to Option B and regenerate combinations
  attrs[1] = {
    ...attrs[1],
    values: [...attrs[1].values, { id: "v_b3", value: "Type Z" }],
  };
  const regen = generateAttributeCombinations(attrs, firstGen, "3");
  assert.equal(regen.length, 6);

  // Renamed combination MUST preserve its SKU, cost, selling price, stock, and low-stock limit!
  const preserved = regen.find(
    (r) => r.valueIds.includes("v_a1") && r.valueIds.includes("v_b1"),
  )!;
  assert.equal(preserved.variant, "Val 1 Renamed / Type X");
  assert.equal(preserved.sku, "CUST-SKU-1");
  assert.equal(preserved.cost, "100");
  assert.equal(preserved.price, "250");
  assert.equal(preserved.stock, "12");
  assert.equal(preserved.minStock, "4");
});

test("Variants: same-name unrelated products never merge, filtered totals stay accurate, archive preserves history, compact/Drive preserves metadata", async () => {
  let book = createBook({ name: "Universal Store", currency: "INR" });

  // Two UNRELATED products with the EXACT same name
  book = addOrUpdateProduct(book, {
    name: "Standard Item",
    sku: "STD-ONE",
    category: "Category A",
    unit: "pcs",
    costMinor: toMinor("50"),
    priceMinor: toMinor("100"),
    taxRate: 0,
    stock: 10,
    minStock: 2,
  });
  book = addOrUpdateProduct(book, {
    name: "Standard Item",
    sku: "STD-TWO",
    category: "Category B",
    unit: "pcs",
    costMinor: toMinor("80"),
    priceMinor: toMinor("200"),
    taxRate: 0,
    stock: 4,
    minStock: 2,
  });

  const unrelatedGroups = groupProductsByParent(book.products);
  assert.equal(unrelatedGroups.length, 2, "Unrelated same-name products must never merge");

  // One parent product with 3 linked variants using stable parentProductId & attributes
  const attrs = [
    {
      id: "attr_opt",
      name: "Option",
      values: [
        { id: "val_1", value: "One" },
        { id: "val_2", value: "Two" },
        { id: "val_3", value: "Three" },
      ],
    },
  ];
  book = addProductWithVariants(book, {
    parentProductId: "grp_demo_1",
    name: "Multi Item",
    category: "General",
    unit: "pcs",
    variantAttributes: attrs,
    variants: [
      { variant: "One", valueIds: ["val_1"], sku: "MI-1", costMinor: toMinor("100"), priceMinor: toMinor("200"), stock: 0, minStock: 2 },
      { variant: "Two", valueIds: ["val_2"], sku: "MI-2", costMinor: toMinor("120"), priceMinor: toMinor("240"), stock: 1, minStock: 2 },
      { variant: "Three", valueIds: ["val_3"], sku: "MI-3", costMinor: toMinor("150"), priceMinor: toMinor("300"), stock: 10, minStock: 2 },
    ],
  });

  // Filtered view showing ONLY out-of-stock must STILL report true parent totalStock (11, not 0!)
  const outOnly = filterProductsByStockAndQuery(book.products, "", "out_of_stock");
  const filteredGroups = groupProductsByParent(book.products, outOnly);
  assert.equal(filteredGroups.length, 1);
  assert.equal(filteredGroups[0].variants.length, 1);
  assert.equal(filteredGroups[0].totalVariantCount, 3);
  assert.equal(filteredGroups[0].totalStock, 11);
  assert.equal(filteredGroups[0].isFiltered, true);

  // Purchase +5 on variant "One" -> ONLY variant "One" rises to 5
  const v1 = book.products.find((p) => p.sku === "MI-1")!;
  const v2 = book.products.find((p) => p.sku === "MI-2")!;
  book = recordPurchase(book, {
    lines: [
      {
        productId: v1.id,
        productName: `${v1.name} · ${v1.variant}`,
        qty: 5,
        unitPriceMinor: v1.costMinor,
        unitCostMinor: v1.costMinor,
        discountMinor: 0,
        taxRate: 0,
      },
    ],
    account: "Cash",
    paidMinor: toMinor("500"),
  });
  assert.equal(book.products.find((p) => p.id === v1.id)!.stock, 5);
  assert.equal(book.products.find((p) => p.id === v2.id)!.stock, 1);

  // Sell 2 units of variant "One", then return 2 units
  book = recordSaleOrOrder(book, {
    date: "2026-12-29",
    type: "Sale",
    channel: "In store",
    customerName: "Buyer",
    lines: [
      {
        productId: v1.id,
        productName: `${v1.name} · ${v1.variant}`,
        qty: 2,
        unitPriceMinor: v1.priceMinor,
        unitCostMinor: v1.costMinor,
        discountMinor: 0,
        taxRate: 0,
      },
    ],
    account: "UPI",
    paidMinor: toMinor("400"),
  });
  assert.equal(book.products.find((p) => p.id === v1.id)!.stock, 3);

  const sale = book.transactions.find((t) => t.type === "Sale")!;
  assert.equal(isProductReferencedInHistory(book, v1.id), true);
  assert.equal(isProductReferencedInHistory(book, v2.id), false);

  // Archive variant v1 (referenced by historical sale) -> stays out of active catalog, history intact!
  book = returnSale(book, sale.id, { mode: "refund", account: "UPI" });
  assert.equal(book.products.find((p) => p.id === v1.id)!.stock, 5);
  book = archiveVariantSafely(book, v1.id);
  assert.equal(
    filterProductsByStockAndQuery(book.products, "", "all").some((p) => p.id === v1.id),
    false,
  );
  assert.equal(book.transactions.find((t) => t.id === sale.id)!.lines[0].productId, v1.id);

  // Google Drive / compact backup round-trip preserves all variant metadata
  const encoded = await encodeCompact([book]);
  const [decoded] = await decodeCompact(encoded);
  const decodedV1 = decoded.products.find((p) => p.sku === "MI-1")!;
  assert.equal(decodedV1.parentProductId, "grp_demo_1");
  assert.equal(decodedV1.archived, true);
  assert.deepEqual(decodedV1.variantValueIds, ["val_1"]);
  assert.equal(decodedV1.variantAttributes?.[0].name, "Option");
  assert.equal(decodedV1.variantAttributes?.[0].values.length, 3);
});
