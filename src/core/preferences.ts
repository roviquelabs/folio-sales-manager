export type ViewMode = "list" | "grid" | "table";

export type SortKey =
  | "products.sort"
  | "inventory.sort"
  | "customers.sort"
  | "suppliers.sort"
  | "sales.sort"
  | "purchases.sort"
  | "expenses.sort"
  | "transfers.sort"
  | "stockMovements.sort"
  | "reports.sort";

export type ViewPrefKey =
  | "products.view"
  | "inventory.view"
  | "customers.view"
  | "suppliers.view"
  | "sales.view"
  | "purchases.view"
  | "expenses.view"
  | "stockMovements.view";

export type SortOptionId =
  | "newest"
  | "oldest"
  | "name_asc"
  | "name_desc"
  | "updated"
  | "amount_desc"
  | "amount_asc"
  | "stock_desc"
  | "stock_asc"
  | "value_desc"
  | "value_asc"
  | "category_asc"
  | "category_desc"
  | "spent_desc"
  | "due_desc"
  | "change_desc"
  | "change_asc";

export type SortOptionDef = {
  id: SortOptionId;
  label: string;
};

export const SORT_OPTIONS_BY_KEY: Record<SortKey, SortOptionDef[]> = {
  "products.sort": [
    { id: "newest", label: "Newly added" },
    { id: "oldest", label: "Oldest first" },
    { id: "name_asc", label: "Name A–Z" },
    { id: "name_desc", label: "Name Z–A" },
    { id: "updated", label: "Recently updated" },
    { id: "stock_desc", label: "Highest stock" },
    { id: "stock_asc", label: "Lowest stock" },
    { id: "value_desc", label: "Highest value" },
    { id: "value_asc", label: "Lowest value" },
  ],
  "inventory.sort": [
    { id: "name_asc", label: "Product name A–Z" },
    { id: "name_desc", label: "Product name Z–A" },
    { id: "stock_desc", label: "Highest stock" },
    { id: "stock_asc", label: "Lowest stock" },
    { id: "value_desc", label: "Highest value" },
    { id: "value_asc", label: "Lowest value" },
    { id: "newest", label: "Recently added" },
    { id: "updated", label: "Recently updated" },
  ],
  "customers.sort": [
    { id: "newest", label: "Newly added" },
    { id: "oldest", label: "Oldest first" },
    { id: "name_asc", label: "Name A–Z" },
    { id: "name_desc", label: "Name Z–A" },
    { id: "updated", label: "Recently updated" },
    { id: "spent_desc", label: "Highest spent" },
    { id: "due_desc", label: "Highest due" },
  ],
  "suppliers.sort": [
    { id: "newest", label: "Newly added" },
    { id: "oldest", label: "Oldest first" },
    { id: "name_asc", label: "Name A–Z" },
    { id: "name_desc", label: "Name Z–A" },
    { id: "updated", label: "Recently updated" },
    { id: "due_desc", label: "Highest due" },
    { id: "amount_desc", label: "Highest purchased" },
  ],
  "sales.sort": [
    { id: "newest", label: "Newest first" },
    { id: "oldest", label: "Oldest first" },
    { id: "amount_desc", label: "Highest amount" },
    { id: "amount_asc", label: "Lowest amount" },
    { id: "updated", label: "Recently updated" },
  ],
  "purchases.sort": [
    { id: "newest", label: "Newest first" },
    { id: "oldest", label: "Oldest first" },
    { id: "amount_desc", label: "Highest amount" },
    { id: "amount_asc", label: "Lowest amount" },
    { id: "updated", label: "Recently updated" },
  ],
  "expenses.sort": [
    { id: "newest", label: "Newest first" },
    { id: "oldest", label: "Oldest first" },
    { id: "amount_desc", label: "Highest amount" },
    { id: "amount_asc", label: "Lowest amount" },
    { id: "category_asc", label: "Category A–Z" },
    { id: "category_desc", label: "Category Z–A" },
  ],
  "transfers.sort": [
    { id: "newest", label: "Newest first" },
    { id: "oldest", label: "Oldest first" },
    { id: "amount_desc", label: "Highest amount" },
    { id: "amount_asc", label: "Lowest amount" },
  ],
  "stockMovements.sort": [
    { id: "newest", label: "Newest first" },
    { id: "oldest", label: "Oldest first" },
    { id: "name_asc", label: "Product name A–Z" },
    { id: "name_desc", label: "Product name Z–A" },
    { id: "change_desc", label: "Largest change" },
    { id: "change_asc", label: "Smallest change" },
  ],
  "reports.sort": [
    { id: "newest", label: "Date descending" },
    { id: "oldest", label: "Date ascending" },
    { id: "amount_desc", label: "Highest value" },
    { id: "amount_asc", label: "Lowest value" },
    { id: "name_asc", label: "Name A–Z" },
    { id: "name_desc", label: "Name Z–A" },
  ],
};

export const DEFAULT_SORT_BY_KEY: Record<SortKey, SortOptionId> = {
  "products.sort": "newest",
  "inventory.sort": "name_asc",
  "customers.sort": "newest",
  "suppliers.sort": "newest",
  "sales.sort": "newest",
  "purchases.sort": "newest",
  "expenses.sort": "newest",
  "transfers.sort": "newest",
  "stockMovements.sort": "newest",
  "reports.sort": "newest",
};

const STORAGE_PREFIX = "folio.pref.";

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function getStorage(custom?: KeyValueStorage): KeyValueStorage | null {
  if (custom) return custom;
  try {
    if (typeof localStorage !== "undefined") return localStorage;
  } catch {
    return null;
  }
  return null;
}

export function loadSortPref(
  key: SortKey,
  storage?: KeyValueStorage,
): SortOptionId {
  const allowed = SORT_OPTIONS_BY_KEY[key];
  const store = getStorage(storage);
  if (!store) return DEFAULT_SORT_BY_KEY[key];
  try {
    const raw = store.getItem(STORAGE_PREFIX + key);
    if (raw && allowed.some((o) => o.id === raw)) {
      return raw as SortOptionId;
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_SORT_BY_KEY[key];
}

export function saveSortPref(
  key: SortKey,
  value: SortOptionId,
  storage?: KeyValueStorage,
): void {
  const store = getStorage(storage);
  if (!store) return;
  try {
    store.setItem(STORAGE_PREFIX + key, value);
  } catch {
    // ignore storage errors
  }
}

export function loadViewPref(
  key: ViewPrefKey,
  fallback: ViewMode = "list",
  allowed: ViewMode[] = ["list", "grid", "table"],
  storage?: KeyValueStorage,
): ViewMode {
  const store = getStorage(storage);
  if (!store) return fallback;
  try {
    const raw = store.getItem(STORAGE_PREFIX + key);
    if (raw && allowed.includes(raw as ViewMode)) return raw as ViewMode;
  } catch {
    // ignore storage errors
  }
  return fallback;
}

export function saveViewPref(
  key: ViewPrefKey,
  value: ViewMode,
  storage?: KeyValueStorage,
): void {
  const store = getStorage(storage);
  if (!store) return;
  try {
    store.setItem(STORAGE_PREFIX + key, value);
  } catch {
    // ignore storage errors
  }
}

const collator = new Intl.Collator(undefined, {
  sensitivity: "base",
  numeric: true,
});

export function compareText(a?: string | null, b?: string | null): number {
  const sa = String(a ?? "").trim();
  const sb = String(b ?? "").trim();
  if (!sa && !sb) return 0;
  if (!sa) return 1;
  if (!sb) return -1;
  return collator.compare(sa, sb);
}

export function compareNumber(
  a?: number | null,
  b?: number | null,
  desc = false,
): number {
  const va = typeof a === "number" && Number.isFinite(a) ? a : null;
  const vb = typeof b === "number" && Number.isFinite(b) ? b : null;
  if (va === null && vb === null) return 0;
  if (va === null) return 1;
  if (vb === null) return -1;
  return desc ? vb - va : va - vb;
}

export function compareDate(
  a?: string | null,
  b?: string | null,
  desc = true,
): number {
  const sa = String(a ?? "").trim();
  const sb = String(b ?? "").trim();
  if (!sa && !sb) return 0;
  if (!sa) return 1;
  if (!sb) return -1;
  const ta = Date.parse(sa);
  const tb = Date.parse(sb);
  if (Number.isFinite(ta) && Number.isFinite(tb)) {
    return desc ? tb - ta : ta - tb;
  }
  return desc ? sb.localeCompare(sa) : sa.localeCompare(sb);
}

/**
 * Stable, non-mutating sort helper that preserves original order on ties
 * and guarantees input arrays are never mutated.
 */
export function stableSort<T>(
  items: readonly T[],
  compare: (a: T, b: T) => number,
): T[] {
  return items
    .map((item, index) => ({ item, index }))
    .sort((a, b) => {
      const d = compare(a.item, b.item);
      return d !== 0 ? d : a.index - b.index;
    })
    .map((entry) => entry.item);
}
