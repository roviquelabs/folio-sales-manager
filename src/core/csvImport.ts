import { newId, toMinor } from "./money.ts";
import type { LedgerBook, Party, PartyKind, Product } from "./types.ts";

export type CsvImportKind = "products" | "variants" | "customers" | "suppliers";

export type CsvFieldDef = {
  key: string;
  label: string;
  required: boolean;
  aliases: string[];
};

export const CSV_FIELDS: Record<CsvImportKind, CsvFieldDef[]> = {
  products: [
    { key: "name", label: "Product name", required: true, aliases: ["name", "product", "item", "product_name"] },
    { key: "sku", label: "SKU", required: false, aliases: ["sku", "code", "item_code"] },
    { key: "category", label: "Category", required: false, aliases: ["category", "group", "type"] },
    { key: "price", label: "Selling price", required: true, aliases: ["price", "selling_price", "sale_price", "mrp"] },
    { key: "cost", label: "Purchase cost", required: false, aliases: ["cost", "purchase_price", "buy_price"] },
    { key: "stock", label: "Opening stock", required: false, aliases: ["stock", "qty", "quantity", "opening_stock"] },
    { key: "minStock", label: "Low-stock alert", required: false, aliases: ["min_stock", "low_stock", "reorder"] },
    { key: "unit", label: "Unit", required: false, aliases: ["unit", "uom"] },
  ],
  variants: [
    { key: "name", label: "Parent product name", required: true, aliases: ["name", "product", "parent", "product_name"] },
    { key: "variant", label: "Variant label", required: true, aliases: ["variant", "option", "size", "variant_name"] },
    { key: "sku", label: "SKU", required: false, aliases: ["sku", "code"] },
    { key: "price", label: "Selling price", required: true, aliases: ["price", "selling_price", "sale_price"] },
    { key: "cost", label: "Purchase cost", required: false, aliases: ["cost", "purchase_price"] },
    { key: "stock", label: "Opening stock", required: false, aliases: ["stock", "qty", "quantity", "opening_stock"] },
    { key: "minStock", label: "Low-stock alert", required: false, aliases: ["min_stock", "low_stock"] },
  ],
  customers: [
    { key: "name", label: "Customer name", required: true, aliases: ["name", "customer", "customer_name", "party"] },
    { key: "phone", label: "Phone", required: false, aliases: ["phone", "mobile", "contact", "tel"] },
    { key: "email", label: "Email", required: false, aliases: ["email", "mail"] },
    { key: "address", label: "Address", required: false, aliases: ["address", "city", "location"] },
  ],
  suppliers: [
    { key: "name", label: "Supplier name", required: true, aliases: ["name", "supplier", "vendor", "supplier_name"] },
    { key: "phone", label: "Phone", required: false, aliases: ["phone", "mobile", "contact"] },
    { key: "email", label: "Email", required: false, aliases: ["email", "mail"] },
    { key: "address", label: "Address", required: false, aliases: ["address", "city"] },
  ],
};

/**
 * RFC-4180 aware CSV parser (handles quoted values, escaped quotes, CRLF/LF).
 */
export function parseCsvText(text: string): { headers: string[]; rows: string[][] } {
  const clean = text.replace(/^\uFEFF/, "");
  const allRows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field.trim());
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && clean[i + 1] === "\n") i += 1;
      row.push(field.trim());
      field = "";
      if (row.some((cell) => cell.length > 0)) allRows.push(row);
      row = [];
    } else {
      field += ch;
    }
  }
  row.push(field.trim());
  if (row.some((cell) => cell.length > 0)) allRows.push(row);

  if (!allRows.length) return { headers: [], rows: [] };
  return { headers: allRows[0], rows: allRows.slice(1) };
}

export function autoMapCsvColumns(
  kind: CsvImportKind,
  headers: string[],
): Record<string, number> {
  const map: Record<string, number> = {};
  const normalized = headers.map((h) => h.trim().toLowerCase().replace(/\s+/g, "_"));
  for (const field of CSV_FIELDS[kind]) {
    const idx = normalized.findIndex((h) => field.aliases.includes(h));
    if (idx !== -1) map[field.key] = idx;
  }
  return map;
}

export type CsvValidatedRow = {
  rowIndex: number;
  values: Record<string, string>;
  status: "valid" | "duplicate" | "invalid";
  errors: string[];
  excluded: boolean;
};

export function validateCsvRows(
  kind: CsvImportKind,
  rows: string[][],
  columnMap: Record<string, number>,
  book: LedgerBook,
): CsvValidatedRow[] {
  const fields = CSV_FIELDS[kind];

  const existingSkus = new Set(
    book.products.map((p) => p.sku.trim().toLowerCase()).filter(Boolean),
  );
  const existingProductKeys = new Set(
    book.products.map((p) =>
      `${p.name.trim().toLowerCase()}::${(p.variant || "").trim().toLowerCase()}`,
    ),
  );
  const existingPartyKeys = new Set(
    book.parties.map((p) => `${p.name.trim().toLowerCase()}::${(p.phone || "").replace(/\D+/g, "")}`),
  );

  const seenSkus = new Set<string>();
  const seenKeys = new Set<string>();

  return rows.map((raw, rowIndex) => {
    const values: Record<string, string> = {};
    for (const f of fields) {
      const col = columnMap[f.key];
      values[f.key] = col !== undefined && col >= 0 ? String(raw[col] ?? "").trim() : "";
    }

    const errors: string[] = [];
    for (const f of fields) {
      if (f.required && !values[f.key]) {
        errors.push(`Missing ${f.label}`);
      }
    }

    if (kind === "products" || kind === "variants") {
      if (values.price) {
        const p = Number(values.price);
        if (!Number.isFinite(p) || p < 0) errors.push("Invalid selling price");
      }
      if (values.cost) {
        const c = Number(values.cost);
        if (!Number.isFinite(c) || c < 0) errors.push("Invalid purchase cost");
      }
      if (values.stock) {
        const s = Number(values.stock);
        if (!Number.isFinite(s)) errors.push("Invalid stock quantity");
      }
    }

    if (errors.length) {
      return { rowIndex, values, status: "invalid", errors, excluded: true };
    }

    let isDup = false;
    if (kind === "products" || kind === "variants") {
      const skuKey = values.sku.trim().toLowerCase();
      const nameKey = `${values.name.trim().toLowerCase()}::${(values.variant || "").trim().toLowerCase()}`;
      if (skuKey && (existingSkus.has(skuKey) || seenSkus.has(skuKey))) {
        errors.push(`Duplicate SKU "${values.sku}"`);
        isDup = true;
      } else if (existingProductKeys.has(nameKey) || seenKeys.has(nameKey)) {
        errors.push("Duplicate product/variant");
        isDup = true;
      }
      if (skuKey) seenSkus.add(skuKey);
      seenKeys.add(nameKey);
    } else {
      const key = `${values.name.trim().toLowerCase()}::${(values.phone || "").replace(/\D+/g, "")}`;
      if (existingPartyKeys.has(key) || seenKeys.has(key)) {
        errors.push(`Duplicate ${kind === "customers" ? "customer" : "supplier"}`);
        isDup = true;
      }
      seenKeys.add(key);
    }

    return {
      rowIndex,
      values,
      status: isDup ? "duplicate" : "valid",
      errors,
      excluded: isDup,
    };
  });
}

export type CsvImportSummary = {
  book: LedgerBook;
  imported: number;
  skipped: number;
  failed: number;
};

export function applyCsvImport(
  kind: CsvImportKind,
  validatedRows: CsvValidatedRow[],
  book: LedgerBook,
): CsvImportSummary {
  const now = new Date().toISOString();
  const defaultMin = book.profile.defaultLowStock ?? 2;
  let imported = 0;
  let skipped = 0;
  let failed = 0;

  const nextProducts = [...book.products];
  const nextParties = [...book.parties];

  // Reuse parentProductId for matching parent names when importing variants
  const parentIdByName = new Map<string, string>();
  for (const p of book.products) {
    if (p.parentProductId) {
      parentIdByName.set(p.name.trim().toLowerCase(), p.parentProductId);
    }
  }

  for (const row of validatedRows) {
    if (row.status === "invalid") {
      failed += 1;
      continue;
    }
    if (row.excluded || row.status === "duplicate") {
      skipped += 1;
      continue;
    }

    if (kind === "products" || kind === "variants") {
      const name = row.values.name.trim();
      const variant = kind === "variants" ? row.values.variant.trim() : undefined;
      const sku =
        row.values.sku.trim() ||
        `IMP-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
      const priceMinor = toMinor(Number(row.values.price || 0));
      const costMinor = toMinor(Number(row.values.cost || 0));
      const stock = row.values.stock ? Math.floor(Number(row.values.stock)) : 0;
      const minStock = row.values.minStock
        ? Math.max(0, Math.floor(Number(row.values.minStock)))
        : defaultMin;

      let parentProductId: string | undefined;
      if (kind === "variants") {
        const key = name.toLowerCase();
        parentProductId = parentIdByName.get(key) || newId("par");
        parentIdByName.set(key, parentProductId);
      }

      const prod: Product = {
        id: newId("prod"),
        parentProductId,
        name,
        variant,
        sku,
        category: row.values.category?.trim() || "General",
        unit: row.values.unit?.trim() || "pcs",
        costMinor,
        priceMinor,
        taxRate: 0,
        stock,
        openingStock: stock,
        minStock,
        trackStock: true,
        updatedAt: now,
      };
      nextProducts.push(prod);
      imported += 1;
    } else {
      const partyKind: PartyKind = kind === "customers" ? "Customer" : "Supplier";
      const party: Party = {
        id: newId("pty"),
        name: row.values.name.trim(),
        kind: partyKind,
        phone: row.values.phone?.trim() || undefined,
        email: row.values.email?.trim() || undefined,
        address: row.values.address?.trim() || undefined,
        updatedAt: now,
      };
      nextParties.push(party);
      imported += 1;
    }
  }

  if (!imported) {
    return { book, imported, skipped, failed };
  }

  return {
    book: {
      ...book,
      rev: book.rev + 1,
      updatedAt: now,
      products: nextProducts,
      parties: nextParties,
    },
    imported,
    skipped,
    failed,
  };
}
