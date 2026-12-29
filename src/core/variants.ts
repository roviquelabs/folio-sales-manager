import type { Product } from "./types.ts";

export type StockFilter = "all" | "in_stock" | "low_stock" | "out_of_stock";

export type ProductGroup = {
  key: string;
  parentName: string;
  category: string;
  variants: Product[];
  totalStock: number;
  lowStockCount: number;
  outOfStockCount: number;
  minPriceMinor: number;
  maxPriceMinor: number;
  hasMultipleVariants: boolean;
};

export function groupProductsByParent(products: Product[]): ProductGroup[] {
  const map = new Map<string, ProductGroup>();

  for (const p of products) {
    const key = p.name.trim().toLowerCase();
    const existing = map.get(key);
    const tracked = p.trackStock !== false;
    const isOut = tracked && p.stock <= 0;
    const isLow = tracked && p.stock > 0 && p.stock <= p.minStock;

    if (!existing) {
      map.set(key, {
        key,
        parentName: p.name.trim(),
        category: p.category,
        variants: [p],
        totalStock: tracked ? p.stock : 0,
        lowStockCount: isLow ? 1 : 0,
        outOfStockCount: isOut ? 1 : 0,
        minPriceMinor: p.priceMinor,
        maxPriceMinor: p.priceMinor,
        hasMultipleVariants: false,
      });
    } else {
      existing.variants.push(p);
      if (tracked) existing.totalStock = Number((existing.totalStock + p.stock).toFixed(3));
      if (isLow) existing.lowStockCount += 1;
      if (isOut) existing.outOfStockCount += 1;
      if (p.priceMinor < existing.minPriceMinor) existing.minPriceMinor = p.priceMinor;
      if (p.priceMinor > existing.maxPriceMinor) existing.maxPriceMinor = p.priceMinor;
      existing.hasMultipleVariants = existing.variants.length > 1;
    }
  }

  return [...map.values()];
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
    if (cat && p.category.trim().toLowerCase() !== cat) return false;
    if (!matchesStockFilter(p, stockFilter)) return false;
    if (!q) return true;
    return `${p.name} ${p.variant || ""} ${p.sku} ${p.category}`
      .toLowerCase()
      .includes(q);
  });
}
