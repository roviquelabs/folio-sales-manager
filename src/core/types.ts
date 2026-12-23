export type Channel =
  | "In store"
  | "Instagram"
  | "WhatsApp"
  | "Amazon"
  | "Meesho"
  | "Website"
  | "Other";

export const CHANNELS: Channel[] = [
  "In store",
  "Instagram",
  "WhatsApp",
  "Amazon",
  "Meesho",
  "Website",
  "Other",
];

export type Wallet = "Cash" | "Bank" | "UPI" | "Wallet";
export const WALLETS: Wallet[] = ["Cash", "Bank", "UPI", "Wallet"];

export type BusinessProfile = {
  id: string;
  name: string;
  businessType: string;
  currency: string;
  taxEnabled: boolean;
  taxId?: string;
  ownerName?: string;
  phone?: string;
  address?: string;
  instagram?: string;
  paymentDetails?: string;
  logoDataUrl?: string;
  signatureDataUrl?: string;
  updatedAt: string;
};

export type Product = {
  id: string;
  name: string;
  variant?: string;
  sku: string;
  category: string;
  unit: string;
  costMinor: number;
  priceMinor: number;
  taxRate: number;
  stock: number;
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

export type LedgerBook = {
  id: string;
  version: 1;
  rev: number;
  updatedAt: string;
  profile: BusinessProfile;
  products: Product[];
  parties: Party[];
  transactions: Transaction[];
  trash?: TrashEntry[];
};
