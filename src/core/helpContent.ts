import type { LedgerBook } from "./types.ts";
import { isCustomerKind } from "./ledger.ts";

export const SETUP_CHECKLIST_DISMISSED_KEY = "folioSetupChecklistDismissed";

export interface ChecklistStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function getChecklistStorage(custom?: ChecklistStorageLike): ChecklistStorageLike | null {
  if (custom) return custom;
  try {
    if (typeof localStorage !== "undefined") return localStorage;
  } catch {
    return null;
  }
  return null;
}

export function isSetupChecklistDismissed(storage?: ChecklistStorageLike): boolean {
  const store = getChecklistStorage(storage);
  if (!store) return false;
  try {
    return store.getItem(SETUP_CHECKLIST_DISMISSED_KEY) === "1";
  } catch {
    return false;
  }
}

export function setSetupChecklistDismissed(
  dismissed: boolean,
  storage?: ChecklistStorageLike,
): void {
  const store = getChecklistStorage(storage);
  if (!store) return;
  try {
    if (dismissed) store.setItem(SETUP_CHECKLIST_DISMISSED_KEY, "1");
    else store.removeItem(SETUP_CHECKLIST_DISMISSED_KEY);
  } catch {
    // ignore storage errors
  }
}

export type SetupStep = {
  id: string;
  label: string;
  done: boolean;
  action: "business" | "product" | "customer" | "purchase" | "sale" | "backup";
};

/**
 * Computes real setup checklist progress from actual business records.
 * Never marks a task complete merely because a screen was opened.
 */
export function computeSetupChecklist(
  book: LedgerBook,
  hasDriveSession: boolean,
): SetupStep[] {
  const hasName = Boolean(book.profile.name?.trim());
  const hasProduct = book.products.some((p) => !p.archived);
  const hasCustomer = book.parties.some((p) => isCustomerKind(p.kind));
  const hasPurchase = book.transactions.some((t) => t.type === "Purchase");
  const hasSale = book.transactions.some(
    (t) => (t.type === "Sale" || t.type === "Order") && t.status !== "Returned",
  );

  return [
    { id: "business", label: "Set up business details", done: hasName, action: "business" },
    { id: "product", label: "Add your first product", done: hasProduct, action: "product" },
    { id: "customer", label: "Add a customer", done: hasCustomer, action: "customer" },
    { id: "purchase", label: "Record a purchase", done: hasPurchase, action: "purchase" },
    { id: "sale", label: "Record your first sale", done: hasSale, action: "sale" },
    { id: "backup", label: "Connect Google Drive backup", done: hasDriveSession, action: "backup" },
  ];
}

export type HelpArticle = {
  id: string;
  category: string;
  title: string;
  body: string;
};

export const GLOSSARY_TERMS: Record<string, string> = {
  attribute:
    "Define what makes your product variants different. Add your own attributes and values.",
  sku: "A unique code used to identify a specific product or variant.",
  outstandingBalance: "The amount a customer or supplier still needs to pay.",
  grossProfit: "Sales revenue minus the cost of products sold.",
  netProfit: "Gross profit minus operating expenses and order costs.",
};

export const HELP_ARTICLES: HelpArticle[] = [
  {
    id: "getting-started",
    category: "Getting Started",
    title: "Setting up your business in 2 minutes",
    body: "Enter your business name, currency, and default low-stock alert in Settings. Add your first product, record a purchase or opening stock, and start creating sales.",
  },
  {
    id: "variants",
    category: "Products & Variants",
    title: "Using custom attributes and variants",
    body: "Toggle 'This product has variants' when creating a product. Define your own attributes (for example Size, Material, or Pack) and values to generate combinations with independent SKU, price, and stock.",
  },
  {
    id: "sales-picker",
    category: "Sales & Invoices",
    title: "Adding variant products in New Sale",
    body: "Parent products appear once. Tap a parent product, choose its configured options step by step, verify the SKU and stock, and tap Add to Sale.",
  },
  {
    id: "credit-reminders",
    category: "Customers & Payments",
    title: "Sending WhatsApp payment reminders",
    body: "Open any unpaid or partially paid sale, or Home → Due settlements, and tap Send reminder. Review or edit the message, enter a phone number if missing, and send via WhatsApp.",
  },
  {
    id: "drive-sync",
    category: "Backup & Sync",
    title: "How Google Drive sync works",
    body: "Connect Google once in Settings. Folio stores compressed backups inside the 'Folio Sales Manager Backup' folder in your own Drive and syncs automatically when you save, reopen, or reconnect.",
  },
  {
    id: "account-billing",
    category: "Subscription & Account",
    title: "Managing plans, Restore Purchase & Delete Account",
    body: "New accounts get a 7-day free trial before choosing Monthly (₹249/mo) or Yearly (₹1,999/yr) via Dodo Payments. Use Settings → Subscription & Plan to switch, cancel, or restore. Deleting your Folio account never deletes your Google Drive backups.",
  },
];
