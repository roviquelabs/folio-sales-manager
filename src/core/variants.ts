import type {
  LedgerBook,
  Product,
  VariantAttribute,
} from "./types.ts";

export type StockFilter = "all" | "in_stock" | "low_stock" | "out_of_stock";

export type VariantCombinationRow = {
  id: string;
  variant: string;
  valueIds: string[];
  sku: string;
  cost: string;
  price: string;
  stock: string;
  minStock: string;
};

export type ProductGroup = {
  key: string;
  parentProductId?: string;
  parentName: string;
  category: string;
  /** Filtered variants matching the active search/stock filter. */
  variants: Product[];
  /** Total number of active (non-archived) sibling variants under this parent. */
  totalVariantCount: number;
  /** True unfiltered total stock across ALL active sibling variants under this parent. */
  totalStock: number;
  lowStockCount: number;
  outOfStockCount: number;
  minPriceMinor: number;
  maxPriceMinor: number;
  hasMultipleVariants: boolean;
  isFiltered: boolean;
};

export function valueIdsSignature(valueIds?: string[]): string {
  if (!valueIds?.length) return "";
  return [...valueIds].filter(Boolean).sort().join("|");
}

/**
 * Generates Cartesian product of all non-empty user-defined attributes & values.
 * Deduplicates duplicate values (case-insensitive) and duplicate combinations.
 * Matches existing rows by stable valueIds signature (fallback: normalized label)
 * so regenerating combinations or renaming attributes/values PRESERVES SKU, price, and stock.
 */
export function generateAttributeCombinations(
  attributes: VariantAttribute[],
  existingRows: VariantCombinationRow[],
  defaultMinStockStr = "2",
  options?: {
    /** Defaults to "merge" so regenerating NEVER wipes previously generated or edited variants. */
    mode?: "merge" | "replace";
    /** Optional per-attribute subset of value IDs for scoped/selective combination generation. */
    selectedValueIds?: Record<string, string[]>;
  },
): VariantCombinationRow[] {
  const mode = options?.mode ?? "merge";
  const selectedByAttr = options?.selectedValueIds;

  const usableAttrs = attributes
    .map((attr) => {
      const subset = selectedByAttr?.[attr.id];
      const subsetSet = subset && subset.length > 0 ? new Set(subset) : null;
      const seen = new Set<string>();
      const cleanValues = attr.values.filter((v) => {
        if (subsetSet && !subsetSet.has(v.id)) return false;
        const trimmed = v.value.trim();
        if (!trimmed) return false;
        const lower = trimmed.toLowerCase();
        if (seen.has(lower)) return false;
        seen.add(lower);
        return true;
      });
      return {
        ...attr,
        name: attr.name.trim(),
        values: cleanValues.map((v) => ({ ...v, value: v.value.trim() })),
      };
    })
    .filter((attr) => attr.values.length > 0);

  if (!usableAttrs.length) return existingRows;

  // Cartesian product
  let combos: Array<Array<{ id: string; value: string }>> = [[]];
  for (const attr of usableAttrs) {
    const next: Array<Array<{ id: string; value: string }>> = [];
    for (const prefix of combos) {
      for (const val of attr.values) {
        next.push([...prefix, val]);
      }
    }
    combos = next;
  }

  const bySig = new Map<string, VariantCombinationRow>();
  const byLabel = new Map<string, VariantCombinationRow>();
  for (const row of existingRows) {
    const sig = valueIdsSignature(row.valueIds);
    if (sig) bySig.set(sig, row);
    const label = row.variant.trim().toLowerCase();
    if (label && !byLabel.has(label)) byLabel.set(label, row);
  }

  const isBlankRow = (r: VariantCombinationRow) =>
    !r.variant.trim() && !r.sku.trim() && !r.cost.trim() && !r.price.trim() && !r.stock.trim();

  // In merge mode, start from all existing non-blank rows so user-entered data is never wiped
  const out: VariantCombinationRow[] =
    mode === "merge" ? existingRows.filter((r) => !isBlankRow(r)).map((r) => ({ ...r })) : [];

  const outIndexBySig = new Map<string, number>();
  const outIndexByLabel = new Map<string, number>();
  for (let i = 0; i < out.length; i += 1) {
    const sig = valueIdsSignature(out[i].valueIds);
    if (sig) outIndexBySig.set(sig, i);
    const lbl = out[i].variant.trim().toLowerCase();
    if (lbl && !outIndexByLabel.has(lbl)) outIndexByLabel.set(lbl, i);
  }

  const seenSigs = new Set<string>();

  for (let i = 0; i < combos.length; i += 1) {
    const combo = combos[i];
    const valueIds = combo.map((c) => c.id);
    const sig = valueIdsSignature(valueIds);
    if (seenSigs.has(sig)) continue;
    seenSigs.add(sig);

    const label = combo.map((c) => c.value).join(" / ");
    const prev = bySig.get(sig) || byLabel.get(label.toLowerCase());
    const existingIdx = outIndexBySig.get(sig) ?? outIndexByLabel.get(label.toLowerCase());

    if (mode === "merge" && existingIdx !== undefined) {
      // Preserve price, cost, stock, sku, minStock; refresh label & valueIds in case renamed
      out[existingIdx] = {
        ...out[existingIdx],
        variant: label,
        valueIds,
      };
    } else if (prev) {
      out.push({
        ...prev,
        variant: label,
        valueIds,
      });
      const idx = out.length - 1;
      outIndexBySig.set(sig, idx);
      outIndexByLabel.set(label.toLowerCase(), idx);
    } else {
      out.push({
        id: `combo_${Date.now()}_${i}_${valueIds.join("_").slice(0, 20)}`,
        variant: label,
        valueIds,
        sku: "",
        cost: "",
        price: "",
        stock: "",
        minStock: defaultMinStockStr,
      });
      const idx = out.length - 1;
      outIndexBySig.set(sig, idx);
      outIndexByLabel.set(label.toLowerCase(), idx);
    }
  }

  return out;
}

export function renameAttributeInDefs(
  attributes: VariantAttribute[],
  attributeId: string,
  nextName: string,
): VariantAttribute[] {
  return attributes.map((a) =>
    a.id === attributeId ? { ...a, name: nextName } : a,
  );
}

export function renameAttributeValueInDefs(
  attributes: VariantAttribute[],
  attributeId: string,
  valueId: string,
  nextValue: string,
): VariantAttribute[] {
  return attributes.map((a) =>
    a.id === attributeId
      ? {
          ...a,
          values: a.values.map((v) =>
            v.id === valueId ? { ...v, value: nextValue } : v,
          ),
        }
      : a,
  );
}

/**
 * Groups products strictly by stable `parentProductId || id` so unrelated products
 * with identical names NEVER merge.
 * Computes `totalStock`, `lowStockCount`, `outOfStockCount`, and price range from the
 * FULL unfiltered sibling set (`allProducts`) so stock filters never show misleading totals.
 */
export function groupProductsByParent(
  allProducts: Product[],
  visibleProducts?: Product[],
): ProductGroup[] {
  const activeAll = allProducts.filter((p) => !p.archived);
  const orderedVisible = visibleProducts ?? activeAll;
  const visibleRank = new Map<string, number>();
  for (let i = 0; i < orderedVisible.length; i += 1) {
    visibleRank.set(orderedVisible[i].id, i);
  }

  const siblingsByKey = new Map<string, Product[]>();
  for (const p of activeAll) {
    const key = p.parentProductId || p.id;
    const list = siblingsByKey.get(key) || [];
    list.push(p);
    siblingsByKey.set(key, list);
  }

  // Order groups strictly by the first appearance of any visible member in orderedVisible,
  // preserving caller-supplied sort order (A-Z, Z-A, stock, value, date, etc.).
  const orderedKeys: string[] = [];
  const seenKeys = new Set<string>();
  for (const p of orderedVisible) {
    if (p.archived) continue;
    const key = p.parentProductId || p.id;
    if (!seenKeys.has(key) && siblingsByKey.has(key)) {
      seenKeys.add(key);
      orderedKeys.push(key);
    }
  }

  const groups: ProductGroup[] = [];
  for (const key of orderedKeys) {
    const allSiblings = siblingsByKey.get(key)!;
    const shown = allSiblings
      .filter((p) => visibleRank.has(p.id))
      .sort((a, b) => (visibleRank.get(a.id) ?? 0) - (visibleRank.get(b.id) ?? 0));
    if (!shown.length) continue;

    let totalStock = 0;
    let lowStockCount = 0;
    let outOfStockCount = 0;
    let minPriceMinor = allSiblings[0].priceMinor;
    let maxPriceMinor = allSiblings[0].priceMinor;

    for (const p of allSiblings) {
      const tracked = p.trackStock !== false;
      if (tracked) {
        totalStock = Number((totalStock + p.stock).toFixed(3));
        if (p.stock <= 0) outOfStockCount += 1;
        else if (p.stock <= p.minStock) lowStockCount += 1;
      }
      if (p.priceMinor < minPriceMinor) minPriceMinor = p.priceMinor;
      if (p.priceMinor > maxPriceMinor) maxPriceMinor = p.priceMinor;
    }

    groups.push({
      key,
      parentProductId: allSiblings[0].parentProductId,
      parentName: allSiblings[0].name.trim(),
      category: allSiblings[0].category,
      variants: shown,
      totalVariantCount: allSiblings.length,
      totalStock,
      lowStockCount,
      outOfStockCount,
      minPriceMinor,
      maxPriceMinor,
      hasMultipleVariants: allSiblings.length > 1,
      isFiltered: shown.length !== allSiblings.length,
    });
  }

  return groups;
}

export function isProductReferencedInHistory(book: LedgerBook, productId: string): boolean {
  return book.transactions.some((tx) =>
    tx.lines.some((l) => l.productId === productId),
  );
}

/**
 * Safely archives a variant referenced by historical transactions instead of deleting it,
 * preserving full historical invoice/sale integrity.
 */
export function archiveVariantSafely(book: LedgerBook, productId: string): LedgerBook {
  const now = new Date().toISOString();
  return {
    ...book,
    rev: book.rev + 1,
    updatedAt: now,
    products: book.products.map((p) =>
      p.id === productId ? { ...p, archived: true, updatedAt: now } : p,
    ),
  };
}

export function matchesStockFilter(product: Product, filter: StockFilter): boolean {
  if (filter === "all") return true;
  if (product.trackStock === false) return filter === "in_stock";
  if (filter === "out_of_stock") return product.stock <= 0;
  if (filter === "low_stock") return product.stock > 0 && product.stock <= product.minStock;
  return product.stock > product.minStock;
}

export function filterProductsByStockAndQuery(
  products: Product[],
  query: string,
  stockFilter: StockFilter,
  category = "",
): Product[] {
  const q = query.trim().toLowerCase();
  const cat = category.trim().toLowerCase();
  return products.filter((p) => {
    if (p.archived) return false;
    if (cat && p.category.trim().toLowerCase() !== cat) return false;
    if (!matchesStockFilter(p, stockFilter)) return false;
    if (!q) return true;
    return `${p.name} ${p.variant || ""} ${p.sku} ${p.category}`
      .toLowerCase()
      .includes(q);
  });
}

export type VariantDimensionOption = {
  id: string;
  value: string;
};

export type VariantDimension = {
  id: string;
  name: string;
  options: VariantDimensionOption[];
  /** True when derived from structured variantAttributes + variantValueIds. */
  structured: boolean;
  /** Positional index used when falling back to splitting `product.variant` by " / ". */
  segmentIndex: number;
};

function splitVariantSegments(label?: string): string[] {
  return String(label || "")
    .split("/")
    .map((s) => s.trim())
    .filter(Boolean);
}

function productMatchesSelection(
  product: Product,
  dimensions: VariantDimension[],
  selectedByAttrId: Record<string, string>,
  upToIndexExclusive: number,
): boolean {
  for (let i = 0; i < upToIndexExclusive; i += 1) {
    const dim = dimensions[i];
    const selectedId = selectedByAttrId[dim.id];
    if (!selectedId) return false;
    if (dim.structured) {
      if (!product.variantValueIds?.includes(selectedId)) return false;
    } else {
      const segs = splitVariantSegments(product.variant);
      const selectedOpt = dim.options.find((o) => o.id === selectedId);
      if (!selectedOpt) return false;
      if ((segs[dim.segmentIndex] || "").toLowerCase() !== selectedOpt.value.toLowerCase()) {
        return false;
      }
    }
  }
  return true;
}

function productOptionForDimension(
  product: Product,
  dim: VariantDimension,
): VariantDimensionOption | null {
  if (dim.structured) {
    const matched = dim.options.find((o) => product.variantValueIds?.includes(o.id));
    return matched || null;
  }
  const segs = splitVariantSegments(product.variant);
  const raw = segs[dim.segmentIndex];
  if (!raw) return null;
  return dim.options.find((o) => o.value.toLowerCase() === raw.toLowerCase()) || null;
}

/**
 * Dynamically extracts ordered attribute dimensions strictly from the actual
 * non-archived sibling variants of a parent product.
 * Works for 1, 2, 3, or N custom attributes with ZERO hardcoded names or categories.
 */
export function buildVariantDimensions(siblings: Product[]): VariantDimension[] {
  const active = siblings.filter((p) => !p.archived);
  if (active.length <= 1) return [];

  const defSource = active.find(
    (p) => Array.isArray(p.variantAttributes) && p.variantAttributes.length > 0,
  );
  if (defSource?.variantAttributes?.length) {
    const dims: VariantDimension[] = [];
    const usedIds = new Set<string>();
    for (const p of active) {
      for (const id of p.variantValueIds || []) usedIds.add(id);
    }

    defSource.variantAttributes.forEach((attr, idx) => {
      const options: VariantDimensionOption[] = [];
      const seenLabels = new Set<string>();
      for (const v of attr.values || []) {
        const label = v.value.trim();
        if (!label) continue;
        if (usedIds.size > 0 && !usedIds.has(v.id)) continue;
        const lower = label.toLowerCase();
        if (seenLabels.has(lower)) continue;
        seenLabels.add(lower);
        options.push({ id: v.id, value: label });
      }
      if (options.length > 0) {
        dims.push({
          id: attr.id,
          name: attr.name.trim() || `Option ${idx + 1}`,
          options,
          structured: true,
          segmentIndex: idx,
        });
      }
    });

    if (dims.length > 0) return dims;
  }

  // Fallback for legacy/manual sibling variants using " / "-separated variant labels
  const segLists = active.map((p) => splitVariantSegments(p.variant));
  const maxCols = Math.max(0, ...segLists.map((s) => s.length));
  if (maxCols === 0) return [];

  const dims: VariantDimension[] = [];
  for (let col = 0; col < maxCols; col += 1) {
    const seen = new Set<string>();
    const options: VariantDimensionOption[] = [];
    for (const segs of segLists) {
      const raw = segs[col];
      if (!raw) continue;
      const lower = raw.toLowerCase();
      if (seen.has(lower)) continue;
      seen.add(lower);
      options.push({ id: `seg_${col}_${lower}`, value: raw });
    }
    if (options.length > 0) {
      dims.push({
        id: `seg_${col}`,
        name: maxCols === 1 ? "Option" : `Option ${col + 1}`,
        options,
        structured: false,
        segmentIndex: col,
      });
    }
  }
  return dims;
}

/**
 * Returns ONLY valid option values for `attrIndex` that exist in actual sibling
 * variant records matching all prior attribute selections (0 .. attrIndex - 1).
 */
export function getValidOptionsForStep(
  siblings: Product[],
  dimensions: VariantDimension[],
  selectedByAttrId: Record<string, string>,
  attrIndex: number,
): VariantDimensionOption[] {
  const dim = dimensions[attrIndex];
  if (!dim) return [];
  const active = siblings.filter((p) => !p.archived);
  const matching = active.filter((p) =>
    productMatchesSelection(p, dimensions, selectedByAttrId, attrIndex),
  );
  const allowedIds = new Set<string>();
  for (const p of matching) {
    const opt = productOptionForDimension(p, dim);
    if (opt) allowedIds.add(opt.id);
  }
  return dim.options.filter((o) => allowedIds.has(o.id));
}

/**
 * Updates attribute at `attrIndex` and resets/revalidates all dependent selections
 * (`> attrIndex`), keeping a dependent selection only if it remains valid.
 */
export function selectAttributeValue(
  siblings: Product[],
  dimensions: VariantDimension[],
  current: Record<string, string>,
  attrIndex: number,
  valueId: string,
): Record<string, string> {
  const targetDim = dimensions[attrIndex];
  if (!targetDim) return current;
  const next: Record<string, string> = {};
  for (let i = 0; i < attrIndex; i += 1) {
    const id = dimensions[i].id;
    if (current[id]) next[id] = current[id];
  }
  next[targetDim.id] = valueId;

  for (let i = attrIndex + 1; i < dimensions.length; i += 1) {
    const depDim = dimensions[i];
    const prevVal = current[depDim.id];
    if (!prevVal) break;
    const validOptions = getValidOptionsForStep(siblings, dimensions, next, i);
    if (validOptions.some((o) => o.id === prevVal)) {
      next[depDim.id] = prevVal;
    } else {
      break;
    }
  }
  return next;
}

/**
 * Resolves the exact existing sibling variant once all dimensions are selected.
 * Never guesses or substitutes another variant when a combination is incomplete or invalid.
 */
export function resolveExactVariant(
  siblings: Product[],
  dimensions: VariantDimension[],
  selectedByAttrId: Record<string, string>,
): Product | null {
  if (!dimensions.length) return null;
  for (const dim of dimensions) {
    if (!selectedByAttrId[dim.id]) return null;
  }
  const active = siblings.filter((p) => !p.archived);
  return (
    active.find((p) =>
      productMatchesSelection(p, dimensions, selectedByAttrId, dimensions.length),
    ) || null
  );
}
