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
): VariantCombinationRow[] {
  const usableAttrs = attributes
    .map((attr) => {
      const seen = new Set<string>();
      const cleanValues = attr.values.filter((v) => {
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

  const seenSigs = new Set<string>();
  const out: VariantCombinationRow[] = [];

  for (let i = 0; i < combos.length; i += 1) {
    const combo = combos[i];
    const valueIds = combo.map((c) => c.id);
    const sig = valueIdsSignature(valueIds);
    if (seenSigs.has(sig)) continue;
    seenSigs.add(sig);

    const label = combo.map((c) => c.value).join(" / ");
    const prev = bySig.get(sig) || byLabel.get(label.toLowerCase());

    if (prev) {
      out.push({
        ...prev,
        variant: label,
        valueIds,
      });
    } else {
      out.push({
        id: `combo_${i}_${valueIds.join("_").slice(0, 24)}`,
        variant: label,
        valueIds,
        sku: "",
        cost: "",
        price: "",
        stock: "",
        minStock: defaultMinStockStr,
      });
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
  const visibleSet = new Set((visibleProducts ?? activeAll).map((p) => p.id));

  const siblingsByKey = new Map<string, Product[]>();
  for (const p of activeAll) {
    const key = p.parentProductId || p.id;
    const list = siblingsByKey.get(key) || [];
    list.push(p);
    siblingsByKey.set(key, list);
  }

  const groups: ProductGroup[] = [];
  for (const [key, allSiblings] of siblingsByKey.entries()) {
    const shown = allSiblings.filter((p) => visibleSet.has(p.id));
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
