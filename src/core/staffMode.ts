export const STAFF_MODE_STORAGE_KEY = "folioStaffMode";

export type StaffAction =
  | "delete-transaction"
  | "delete-product"
  | "delete-party"
  | "empty-trash"
  | "delete-trash-item"
  | "edit-business"
  | "google-sync"
  | "backup"
  | "restore"
  | "safety-copy"
  | "export"
  | "admin"
  | "record-sale"
  | "record-payment"
  | "view-stock"
  | "record-purchase";

const BLOCKED_ACTIONS = new Set<StaffAction>([
  "delete-transaction",
  "delete-product",
  "delete-party",
  "empty-trash",
  "delete-trash-item",
  "edit-business",
  "google-sync",
  "backup",
  "restore",
  "safety-copy",
  "export",
  "admin",
]);

export function isActionBlockedInStaffMode(
  staffMode: boolean,
  action: StaffAction,
): boolean {
  return Boolean(staffMode && BLOCKED_ACTIONS.has(action));
}

export function preserveProductCostInStaffMode(
  staffMode: boolean,
  existingCostMinor: number | undefined,
  submittedCostMinor: number,
): number {
  if (staffMode) {
    return existingCostMinor ?? 0;
  }
  return submittedCostMinor;
}

type MiniStorage = {
  getItem: (k: string) => string | null;
  setItem: (k: string, v: string) => void;
};

export function loadStaffMode(storage?: MiniStorage): boolean {
  try {
    const s = storage || (typeof localStorage !== "undefined" ? localStorage : undefined);
    return s?.getItem(STAFF_MODE_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export function persistStaffMode(enabled: boolean, storage?: MiniStorage): void {
  try {
    const s = storage || (typeof localStorage !== "undefined" ? localStorage : undefined);
    s?.setItem(STAFF_MODE_STORAGE_KEY, enabled ? "1" : "0");
  } catch {
    // ignore storage errors
  }
}
