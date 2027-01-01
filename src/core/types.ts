export type Channel =
  | "In store"
  | "Instagram"
  | "WhatsApp"
  | "Ecommerce"
  | "Website"
  | "Other";

export const CHANNELS: Channel[] = [
  "In store",
  "Instagram",
  "WhatsApp",
  "Ecommerce",
  "Website",
  "Other",
];

/** Normalizes legacy marketplace values (Amazon/Meesho) to unified "Ecommerce". */
export function normalizeChannel(raw?: string | null): Channel {
  const v = (raw || "").trim().toLowerCase();
  if (
    v === "amazon" ||
    v === "meesho" ||
    v === "ecommerce" ||
    v === "e-commerce"
  ) {
    return "Ecommerce";
  }
  if (v === "in store" || v === "instore" || v === "store") return "In store";
  if (v === "instagram") return "Instagram";
  if (v === "whatsapp") return "WhatsApp";
  if (v === "website") return "Website";
  if (v === "other") return "Other";
  return "In store";
}

export type Wallet = "Cash" | "Bank" | "UPI" | "Wallet";
export const WALLETS: Wallet[] = ["Cash", "Bank", "UPI", "Wallet"];

export type BusinessProfile = {
  id: string;
  name: string;
  businessType: string;
  currency: string;
  taxEnabled: boolean;
  taxId?: string;
  defaultLowStock?: number;
  ownerName?: string;
  phone?: string;
  address?: string;
  instagram?: string;
  paymentDetails?: string;
  /** Optional customer invoice UPI payment details (separate from Dodo billing). */
  country?: string;
  upiId?: string;
  upiPayeeName?: string;
  upiQrEnabled?: boolean;
  showUpiId?: boolean;
  paymentInstructions?: string;
  /** Optional bank transfer details (supports domestic India & international transfers). */
  bankEnabled?: boolean;
  bankAccountHolder?: string;
  bankName?: string;
  bankAccountNumber?: string;
  bankAccountType?: string;
  bankIfsc?: string;
  bankBranch?: string;
  bankSwift?: string;
  bankIban?: string;
  bankRoutingCode?: string;
  bankAddress?: string;
  /** Optional business-branded thank-you message at the bottom of invoices. */
  thankYouEnabled?: boolean;
  thankYouMessage?: string;
  logoDataUrl?: string;
  signatureDataUrl?: string;
  updatedAt: string;
};

export type VariantAttributeValue = {
  id: string;
  value: string;
};

export type VariantAttribute = {
  id: string;
  name: string;
  values: VariantAttributeValue[];
};

export type Product = {
  id: string;
  /** Stable shared ID linking sibling variants; prevents merging unrelated same-name products. */
  parentProductId?: string;
  /** User-defined attribute definitions (stored on sibling variants for sync/backup safety). */
  variantAttributes?: VariantAttribute[];
  /** Stable value IDs forming this exact combination (preserves SKU/price/stock across renames). */
  variantValueIds?: string[];
  /** Soft-archived flag for variants referenced by historical transactions. */
  archived?: boolean;
  name: string;
  variant?: string;
  sku: string;
  category: string;
  unit: string;
  costMinor: number;
  priceMinor: number;
  taxRate: number;
  stock: number;
  openingStock?: number;
  minStock: number;
  trackStock?: boolean;
  updatedAt: string;
};

export type PartyKind =
  | "Customer"
  | "Supplier"
  | "Manufacturer"
  | "Wholesaler"
  | "Both";

export type Party = {
  id: string;
  customerCode?: string;
  name: string;
  kind: PartyKind;
  phone?: string;
  email?: string;
  address?: string;
  updatedAt: string;
};

export type OrderLine = {
  productId: string;
  productName: string;
  qty: number;
  unitPriceMinor: number;
  unitCostMinor: number;
  discountMinor: number;
  taxRate: number;
};

export type TxType = "Sale" | "Order" | "Purchase" | "Expense" | "Payment";
export type TxStatus = "Paid" | "Partial" | "Credit" | "Unbilled" | "Returned";

export type PaymentAllocation = {
  txId: string;
  amountMinor: number;
};

export type PaymentKind = "Payment" | "Refund" | "CreditApply" | "CreditRefund";

export type ReturnSettlement = {
  mode: "refund" | "credit";
  amountMinor: number;
  account?: Wallet;
  paymentTxId?: string;
  settledAt: string;
};

export type UnmatchedPayment = {
  paymentId: string;
  number: string;
  date: string;
  amountMinor: number;
  account: Wallet;
  partyId?: string;
  partyName?: string;
  note?: string;
  reason: string;
};

export type BalanceSnapshot = {
  walletBalances: Record<Wallet, number>;
  cashTotalMinor: number;
  receivableMinor: number;
  payableMinor: number;
};

export type BalanceDifference = {
  field: string;
  beforeMinor: number;
  afterMinor: number;
  reason: string;
};

export type CostFlag = {
  productId: string;
  productName: string;
  reason: string;
  txId?: string;
  txNumber?: string;
};

export type MigrationReport = {
  fromVersion: number;
  toVersion: number;
  migratedAt: string;
  before: BalanceSnapshot;
  after: BalanceSnapshot;
  differences: BalanceDifference[];
  unmatchedPayments: UnmatchedPayment[];
  migratedPaymentCount: number;
  migratedTrashPaymentCount: number;
  costFlags: CostFlag[];
};

export type Transaction = {
  id: string;
  number: string;
  date: string;
  type: TxType;
  status: TxStatus;
  channel?: Channel;
  orderRef?: string;
  partyId?: string;
  partyName?: string;
  partyPhone?: string;
  lines: OrderLine[];
  shippingChargedMinor: number;
  courierCostMinor: number;
  commissionMinor: number;
  packagingCostMinor: number;
  discountMinor: number;
  taxMinor: number;
  subtotalMinor: number;
  totalMinor: number;
  paidMinor: number;
  initialPaidMinor?: number;
  creditAppliedMinor?: number;
  paymentKind?: PaymentKind;
  allocations?: PaymentAllocation[];
  returnSettlement?: ReturnSettlement;
  cogsMinor: number;
  account: Wallet;
  category?: string;
  note?: string;
  refTxId?: string;
  createdAt: string;
  updatedAt: string;
};

export const TRASH_RETENTION_DAYS = 7;

export type TrashEntry =
  | {
      id: string;
      kind: "product";
      deletedAt: string;
      expiresAt: string;
      product: Product;
    }
  | {
      id: string;
      kind: "party";
      deletedAt: string;
      expiresAt: string;
      party: Party;
    }
  | {
      id: string;
      kind: "transaction";
      deletedAt: string;
      expiresAt: string;
      transaction: Transaction;
      relatedPayments?: Transaction[];
    };

export type SyncTombstone = {
  id: string;
  kind: "product" | "party" | "transaction";
  deletedAt: string;
};

export type SyncConflictKind =
  | "edit-conflict"
  | "duplicate-number"
  | "overpayment"
  | "credit-overdraft"
  | "restore-review"
  | "legacy-edit"
  | "legacy-delete";

export type SyncConflict = {
  id: string;
  kind: SyncConflictKind;
  entityType: "product" | "party" | "transaction";
  entityId: string;
  summary: string;
  localRecord?: unknown;
  remoteRecord?: unknown;
  createdAt: string;
};

export type StockAdjustment = {
  id: string;
  productId: string;
  delta: number;
  note?: string;
  createdAt: string;
};

export type DailyClosing = {
  id: string;
  date: string;
  expectedCashMinor: number;
  countedCashMinor: number;
  expectedUpiMinor: number;
  countedUpiMinor: number;
  note?: string;
  createdAt: string;
};

export type AccountTransfer = {
  id: string;
  reference: string;
  date: string;
  fromAccount: Wallet;
  toAccount: Wallet;
  amountMinor: number;
  note?: string;
  cancelled?: boolean;
  cancelledAt?: string;
  idempotencyKey?: string;
  createdAt: string;
  updatedAt: string;
};

export type PurchaseOrderStatus =
  | "Draft"
  | "Ordered"
  | "Partial"
  | "Received"
  | "Cancelled";

export type PurchaseOrderLine = {
  id: string;
  productId: string;
  productName: string;
  variant?: string;
  sku?: string;
  orderedQty: number;
  receivedQty: number;
  returnedQty: number;
  unitCostMinor: number;
};

export type PurchaseOrderDelivery = {
  id: string;
  date: string;
  reference: string;
  items: { lineId: string; productId: string; qty: number }[];
  note?: string;
  idempotencyKey?: string;
  createdAt: string;
};

export type PurchaseOrderReturn = {
  id: string;
  date: string;
  reference: string;
  items: { lineId: string; productId: string; qty: number; unitCostMinor: number }[];
  refundMinor: number;
  account?: Wallet;
  note?: string;
  createdAt: string;
};

export type PurchaseOrder = {
  id: string;
  number: string;
  date: string;
  expectedDate?: string;
  supplierId?: string;
  supplierName: string;
  status: PurchaseOrderStatus;
  lines: PurchaseOrderLine[];
  deliveries: PurchaseOrderDelivery[];
  returns: PurchaseOrderReturn[];
  paidMinor: number;
  note?: string;
  createdAt: string;
  updatedAt: string;
};

export type LegacySyncCursor = {
  fileId: string;
  rev: number;
  updatedAt: string;
  txIds: string[];
};

export const CURRENT_BOOK_VERSION = 2;

export type LedgerBook = {
  id: string;
  version: 1 | 2;
  rev: number;
  updatedAt: string;
  deviceId?: string;
  syncEpoch?: number;
  profile: BusinessProfile;
  products: Product[];
  parties: Party[];
  transactions: Transaction[];
  stockAdjustments?: StockAdjustment[];
  transfers?: AccountTransfer[];
  purchaseOrders?: PurchaseOrder[];
  trash?: TrashEntry[];
  tombstones?: SyncTombstone[];
  syncConflicts?: SyncConflict[];
  resolvedConflictIds?: string[];
  dailyClosings?: DailyClosing[];
  legacySyncCursor?: LegacySyncCursor;
  counters?: Record<string, number>;
  /** Salted hash of optional App Lock PIN synced across devices (never plaintext). */
  pinLock?: {
    length: 4 | 6;
    salt: string;
    hash: string;
    recoveryEmail?: string;
    recoveryHash?: string;
    updatedAt: string;
  } | null;
  pinLockUpdatedAt?: string;
  migrationReport?: MigrationReport;
  costFlags?: CostFlag[];
};
