import { useState } from "react";
import { ChevronDown, ChevronUp, Copy, Minus, Plus, Search, Trash2 } from "lucide-react";
import { HierarchicalVariantPicker } from "./HierarchicalVariantPicker.tsx";
import {
  estimateDataUrlKB,
  shrinkImageForStorage,
  type BrandImageKind,
} from "../core/imageShrink.ts";
import { formatMoney, todayISO, toMinor } from "../core/money.ts";
import {
  generateAttributeCombinations,
  renameAttributeInDefs,
  renameAttributeValueInDefs,
  type VariantCombinationRow,
} from "../core/variants.ts";
import { preserveProductCostInStaffMode } from "../core/staffMode.ts";
import { isValidUpiId } from "../core/upi.ts";
import {
  computeCustomerLedgers,
  computeLines,
  findCustomerMatches,
  findDuplicateCustomersByName,
  generateCustomerCode,
  generateSku,
  getPartyCustomerCode,
  isCustomerKind,
  isSupplierKind,
  productDisplayName,
} from "../core/ledger.ts";
import {
  CHANNELS,
  WALLETS,
  type Channel,
  type VariantAttribute,
  type LedgerBook,
  type OrderLine,
  type Party,
  type PartyKind,
  type Product,
  type Transaction,
  type Wallet,
} from "../core/types.ts";

const CURRENCY_OPTIONS: [string, string][] = [
  ["INR", "INR · Indian Rupee (₹)"],
  ["USD", "USD · US Dollar ($)"],
  ["AED", "AED · UAE Dirham"],
  ["SAR", "SAR · Saudi Riyal"],
  ["GBP", "GBP · British Pound (£)"],
  ["EUR", "EUR · Euro (€)"],
  ["CAD", "CAD · Canadian Dollar"],
  ["AUD", "AUD · Australian Dollar"],
  ["SGD", "SGD · Singapore Dollar"],
  ["QAR", "QAR · Qatari Riyal"],
  ["KWD", "KWD · Kuwaiti Dinar"],
  ["OMR", "OMR · Omani Rial"],
  ["BHD", "BHD · Bahraini Dinar"],
  ["MYR", "MYR · Malaysian Ringgit"],
  ["JPY", "JPY · Japanese Yen (¥)"],
];

export type ComposerMode =
  | "Sale"
  | "Order"
  | "Purchase"
  | "Expense"
  | "Product"
  | "Party"
  | "Supplier"
  | "Profile"
  | "NewBusiness";

function readImageFile(
  file: File | undefined,
  kind: BrandImageKind,
  onDone: (dataUrl: string) => void,
) {
  if (!file) return;
  void shrinkImageForStorage(file, kind).then((compactUrl) => {
    if (compactUrl) onDone(compactUrl);
  });
}

export function Composer({
  mode,
  book,
  editProduct,
  editParty,
  editTx,
  defaultPartyId,
  onSaveSale,
  onSavePurchase,
  onSaveExpense,
  onSaveProduct,
  onSaveProductVariants,
  onDeleteProduct,
  onAddVariant,
  onSaveParty,
  onDeleteParty,
  onSaveProfile,
  staffMode = false,
}: {
  mode: ComposerMode;
  staffMode?: boolean;
  book?: LedgerBook;
  editProduct?: Product;
  editParty?: Party;
  editTx?: Transaction;
  defaultPartyId?: string;
  onSaveSale: (input: {
    id?: string;
    date: string;
    type: "Sale" | "Order";
    channel: Channel;
    orderRef?: string;
    partyId?: string;
    customerName?: string;
    customerPhone?: string;
    customerCode?: string;
    createNewCustomer?: boolean;
    lines: OrderLine[];
    shippingChargedMinor: number;
    courierCostMinor: number;
    commissionMinor: number;
    packagingCostMinor: number;
    discountMinor: number;
    account: Wallet;
    paidMinor: number;
    note?: string;
    manualInvoiceNumber?: string;
    allowDuplicateNumber?: boolean;
    syncSequenceToManual?: boolean;
  }) => Promise<void>;
  onSavePurchase: (input: {
    id?: string;
    date: string;
    partyId?: string;
    supplierName?: string;
    supplierKind?: "Manufacturer" | "Wholesaler" | "Supplier";
    supplierPhone?: string;
    lines: OrderLine[];
    directAmountMinor?: number;
    directItemName?: string;
    directQty?: number;
    linkToStock?: boolean;
    minStock?: number;
    sellingPriceMinor?: number;
    discountMinor?: number;
    account: Wallet;
    paidMinor: number;
    note?: string;
  }) => Promise<void>;
  onSaveExpense: (input: {
    id?: string;
    date: string;
    category: string;
    amountMinor: number;
    account: Wallet;
    note?: string;
  }) => Promise<void>;
  onSaveProduct: (
    input: Omit<Product, "id" | "updatedAt"> & { id?: string },
  ) => Promise<Product | void>;
  onSaveProductVariants?: (input: {
    parentProductId?: string;
    name: string;
    category: string;
    unit: string;
    taxRate?: number;
    trackStock?: boolean;
    variantAttributes?: VariantAttribute[];
    variants: Array<{
      id?: string;
      variant: string;
      valueIds?: string[];
      sku?: string;
      costMinor: number;
      priceMinor: number;
      stock: number;
      minStock?: number;
    }>;
  }) => Promise<void>;
  onDeleteProduct?: (productId: string) => Promise<void>;
  onAddVariant?: (product: Product) => void;
  onSaveParty: (input: {
    id?: string;
    customerCode?: string;
    name: string;
    kind: PartyKind;
    phone?: string;
    email?: string;
    address?: string;
  }) => Promise<void>;
  onDeleteParty?: (partyId: string) => Promise<void>;
  onSaveProfile: (input: {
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
    upiId?: string;
    upiPayeeName?: string;
    upiQrEnabled?: boolean;
    showUpiId?: boolean;
    paymentInstructions?: string;
    logoDataUrl?: string;
    signatureDataUrl?: string;
  }) => Promise<void>;
}) {
  const ccy = book?.profile.currency || "INR";

  // Profile state
  const [bizName, setBizName] = useState(
    mode === "Profile" ? book?.profile.name || "" : "",
  );
  const [bizType, setBizType] = useState(
    mode === "Profile" ? book?.profile.businessType || "Retail & Online" : "Retail & Online",
  );
  const [currency, setCurrency] = useState(
    mode === "Profile" ? book?.profile.currency || "INR" : "INR",
  );
  const [customCurrency, setCustomCurrency] = useState(() => {
    const initial = mode === "Profile" ? book?.profile.currency || "INR" : "INR";
    return !CURRENCY_OPTIONS.some(([code]) => code === initial);
  });
  const [taxEnabled, setTaxEnabled] = useState(
    mode === "Profile" ? !!book?.profile.taxEnabled : false,
  );
  const [taxId, setTaxId] = useState(
    mode === "Profile" ? book?.profile.taxId || "" : "",
  );
  const [defaultLowStock, setDefaultLowStock] = useState(
    String(
      mode === "Profile" && book?.profile.defaultLowStock !== undefined
        ? book.profile.defaultLowStock
        : 2,
    ),
  );
  const [ownerName, setOwnerName] = useState(
    mode === "Profile" ? book?.profile.ownerName || "" : "",
  );
  const [bizPhone, setBizPhone] = useState(
    mode === "Profile" ? book?.profile.phone || "" : "",
  );
  const [bizAddress, setBizAddress] = useState(
    mode === "Profile" ? book?.profile.address || "" : "",
  );
  const [bizInstagram, setBizInstagram] = useState(
    mode === "Profile" ? book?.profile.instagram || "" : "",
  );
  const [paymentDetails, setPaymentDetails] = useState(
    mode === "Profile" ? book?.profile.paymentDetails || "" : "",
  );
  const [upiId, setUpiId] = useState(
    mode === "Profile" ? book?.profile.upiId || "" : "",
  );
  const [upiPayeeName, setUpiPayeeName] = useState(
    mode === "Profile" ? book?.profile.upiPayeeName || "" : "",
  );
  const [upiQrEnabled, setUpiQrEnabled] = useState(
    mode === "Profile" ? Boolean(book?.profile.upiQrEnabled) : false,
  );
  const [showUpiId, setShowUpiId] = useState(
    mode === "Profile" ? book?.profile.showUpiId !== false : true,
  );
  const [paymentInstructions, setPaymentInstructions] = useState(
    mode === "Profile" ? book?.profile.paymentInstructions || "" : "",
  );
  const [logoDataUrl, setLogoDataUrl] = useState(
    mode === "Profile" ? book?.profile.logoDataUrl || "" : "",
  );
  const [signatureDataUrl, setSignatureDataUrl] = useState(
    mode === "Profile" ? book?.profile.signatureDataUrl || "" : "",
  );

  // Product state
  const isEditingProduct = !!editProduct?.id;
  const [itemName, setItemName] = useState(editProduct?.name || "");
  const [variant, setVariant] = useState(editProduct?.variant || "");
  const [sku, setSku] = useState(() =>
    editProduct && !editProduct.id
      ? generateSku(editProduct.name, book?.products || [])
      : editProduct?.sku || "",
  );
  const [skuEdited, setSkuEdited] = useState(!!editProduct?.id && !!editProduct?.sku);
  const [itemCategory, setItemCategory] = useState(editProduct?.category || "General");
  const [unit, setUnit] = useState(editProduct?.unit || "pcs");
  const [cost, setCost] = useState(
    editProduct ? (editProduct.costMinor / 100).toFixed(2) : "",
  );
  const [price, setPrice] = useState(
    editProduct ? (editProduct.priceMinor / 100).toFixed(2) : "",
  );
  const [taxRate, setTaxRate] = useState(String(editProduct?.taxRate ?? 0));
  const [stock, setStock] = useState(() =>
    editProduct && editProduct.id && editProduct.trackStock !== false
      ? String(editProduct.stock)
      : "",
  );
  const [minStock, setMinStock] = useState(() =>
    editProduct && editProduct.id && editProduct.trackStock !== false
      ? String(editProduct.minStock)
      : "",
  );
  const [confirmRemove, setConfirmRemove] = useState(false);
  const defaultMinStockStr = String(book?.profile.defaultLowStock ?? 2);
  const [hasVariants, setHasVariants] = useState(false);
  const [variantAttrs, setVariantAttrs] = useState<VariantAttribute[]>([]);
  const [attrValueDraft, setAttrValueDraft] = useState<Record<string, string>>({});
  const [variantRows, setVariantRows] = useState<VariantCombinationRow[]>(() => [
    { id: "v1", variant: "", valueIds: [], sku: "", cost: "", price: "", stock: "", minStock: defaultMinStockStr },
    { id: "v2", variant: "", valueIds: [], sku: "", cost: "", price: "", stock: "", minStock: defaultMinStockStr },
  ]);

  // Party state
  const isEditingParty = !!editParty?.id;
  const isEditingTx = !!editTx?.id;
  const [partyName, setPartyName] = useState(editParty?.name || "");
  const [partyKind, setPartyKind] = useState<PartyKind>(
    editParty?.kind || (mode === "Supplier" ? "Wholesaler" : "Customer"),
  );
  const [partyCode, setPartyCode] = useState(
    editParty?.customerCode ||
      (editParty && isCustomerKind(editParty.kind)
        ? getPartyCustomerCode(editParty)
        : ""),
  );
  const [partyCodeTouched, setPartyCodeTouched] = useState(!!editParty?.customerCode);
  const [phone, setPhone] = useState(editParty?.phone || "");
  const [email, setEmail] = useState(editParty?.email || "");
  const [address, setAddress] = useState(editParty?.address || "");
  const [dupPartyPrompt, setDupPartyPrompt] = useState<{
    matches: Party[];
    suggestedCode: string;
    customName: string;
    customCode: string;
  } | null>(null);

  // Transaction shared state
  const [date, setDate] = useState(editTx?.date || todayISO());
  const [txKind, setTxKind] = useState<"Sale" | "Order">(
    editTx?.type === "Order" ? "Order" : mode === "Order" ? "Order" : "Sale",
  );
  const [channel, setChannel] = useState<Channel>(editTx?.channel || "In store");
  const [orderRef, setOrderRef] = useState(editTx?.orderRef || "");
  const initialParty =
    book?.parties.find((p) => p.id === (editTx?.partyId || defaultPartyId || "")) ||
    undefined;
  const [partyId, setPartyId] = useState(editTx?.partyId || defaultPartyId || "");
  const [supplierName, setSupplierName] = useState("");
  const [supplierKind, setSupplierKind] = useState<
    "Wholesaler" | "Manufacturer" | "Supplier"
  >("Wholesaler");
  const [supplierPhone, setSupplierPhone] = useState("");
  const [customerSearch, setCustomerSearch] = useState("");
  const [invoiceNumberInput, setInvoiceNumberInput] = useState(editTx?.number || "");
  const [invoiceNumberUnlocked, setInvoiceNumberUnlocked] = useState(false);
  const [allowDuplicateInvoice, setAllowDuplicateInvoice] = useState(false);
  const [syncSeqToManual, setSyncSeqToManual] = useState(false);
  const [customerMode, setCustomerMode] = useState<"existing" | "new">(() =>
    initialParty || (editTx && editTx.partyName && editTx.partyName !== "Walk-in")
      ? "existing"
      : book?.parties.some((p) => isCustomerKind(p.kind))
        ? "existing"
        : "new",
  );
  const [customerName, setCustomerName] = useState(
    initialParty?.name ||
      (editTx && editTx.partyName && editTx.partyName !== "Walk-in"
        ? editTx.partyName
        : ""),
  );
  const [customerPhone, setCustomerPhone] = useState(
    initialParty?.phone || editTx?.partyPhone || "",
  );
  const [dupSalePrompt, setDupSalePrompt] = useState<{
    matches: Party[];
    suggestedCode: string;
    newName: string;
    newCode: string;
  } | null>(null);
  const [purchaseProductPrompt, setPurchaseProductPrompt] = useState<{
    itemName: string;
    qty: number;
    amountMinor: number;
    paidMinor: number;
    minStock: string;
    sellingPrice: string;
  } | null>(null);
  const [account, setAccount] = useState<Wallet>(() => {
    if (editTx?.account) return editTx.account;
    try {
      const saved = localStorage.getItem("folioLastAccount") as Wallet | null;
      if (saved && WALLETS.includes(saved)) return saved;
    } catch {
      // ignore storage errors
    }
    return "Cash";
  });
  const [paymentMode, setPaymentMode] = useState<"Paid" | "Partial" | "Credit">(
    editTx
      ? editTx.status === "Credit" || editTx.paidMinor === 0
        ? "Credit"
        : editTx.paidMinor < editTx.totalMinor
          ? "Partial"
          : "Paid"
      : "Paid",
  );
  const [paidInput, setPaidInput] = useState(
    editTx ? (editTx.paidMinor / 100).toFixed(2) : "0",
  );
  const [shipping, setShipping] = useState(
    editTx?.shippingChargedMinor
      ? (editTx.shippingChargedMinor / 100).toFixed(2)
      : "0",
  );
  const [courier, setCourier] = useState(
    editTx?.courierCostMinor
      ? (editTx.courierCostMinor / 100).toFixed(2)
      : "0",
  );
  const [commission, setCommission] = useState(
    editTx?.commissionMinor
      ? (editTx.commissionMinor / 100).toFixed(2)
      : "0",
  );
  const [packing, setPacking] = useState(
    editTx?.packagingCostMinor
      ? (editTx.packagingCostMinor / 100).toFixed(2)
      : "0",
  );
  const [discount, setDiscount] = useState(
    editTx?.discountMinor ? (editTx.discountMinor / 100).toFixed(2) : "",
  );
  const [expCategory, setExpCategory] = useState(
    editTx?.type === "Expense" ? editTx.category || "General" : "Shipping",
  );
  const [expAmount, setExpAmount] = useState(
    editTx?.type === "Expense" ? (editTx.totalMinor / 100).toFixed(2) : "",
  );
  const [note, setNote] = useState(editTx?.note || "");
  const [lines, setLines] = useState<OrderLine[]>(
    editTx ? editTx.lines.map((l) => ({ ...l })) : [],
  );
  const [search, setSearch] = useState("");
  const [showShipping, setShowShipping] = useState(() =>
    Boolean(
      editTx?.shippingChargedMinor ||
        editTx?.courierCostMinor ||
        editTx?.commissionMinor ||
        editTx?.packagingCostMinor ||
        editTx?.discountMinor,
    ),
  );

  // Quick inline product popup inside Sale / Order
  const [quickProdOpen, setQuickProdOpen] = useState(false);
  const [quickProdName, setQuickProdName] = useState("");
  const [quickProdVariant, setQuickProdVariant] = useState("");
  const [quickProdCost, setQuickProdCost] = useState("");
  const [quickProdPrice, setQuickProdPrice] = useState("");
  const [quickProdStock, setQuickProdStock] = useState("");
  const [quickProdErr, setQuickProdErr] = useState("");
  const [quickProdBusy, setQuickProdBusy] = useState(false);

  // Quick inline raw-material / item creator inside Purchase
  const [showQuickItem, setShowQuickItem] = useState(false);
  const [quickName, setQuickName] = useState("");
  const [quickUnit, setQuickUnit] = useState("pcs");
  const [quickCost, setQuickCost] = useState("");
  const [quickSell, setQuickSell] = useState("");
  const [purchaseAmount, setPurchaseAmount] = useState(
    editTx?.type === "Purchase" && editTx.lines.length === 0
      ? (editTx.subtotalMinor / 100).toFixed(2)
      : "",
  );
  const [purchaseItemDesc, setPurchaseItemDesc] = useState("");
  const [purchaseQty, setPurchaseQty] = useState("1");
  const [amountDrafts, setAmountDrafts] = useState<Record<string, string>>({});

  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const customerLedgers =
    (mode === "Sale" || mode === "Order") && book
      ? computeCustomerLedgers(book)
      : [];
  const selectedCustomer =
    (mode === "Sale" || mode === "Order") && book && partyId
      ? book.parties.find((p) => p.id === partyId)
      : undefined;
  const selectedCustomerLedger = selectedCustomer
    ? customerLedgers.find((l) => l.key === selectedCustomer.id)
    : undefined;
  const customerQueryText = (customerSearch || customerName || customerPhone).trim();
  const matchedCustomers =
    (mode === "Sale" || mode === "Order") && book && !selectedCustomer && customerQueryText
      ? findCustomerMatches(book, customerQueryText).slice(0, 5)
      : [];

  function selectCustomerAccount(p: Party) {
    setPartyId(p.id);
    setCustomerName(p.name);
    setCustomerPhone(p.phone || "");
    setCustomerSearch("");
    setDupSalePrompt(null);
  }

  const products = book?.products || [];
  const soldQtyByProd = new Map<string, number>();
  for (const t of book?.transactions || []) {
    if (t.type !== "Sale" || t.status === "Returned") continue;
    for (const l of t.lines) {
      soldQtyByProd.set(l.productId, (soldQtyByProd.get(l.productId) || 0) + l.qty);
    }
  }
  const filteredProducts = products
    .filter((p) =>
      `${p.name} ${p.variant || ""} ${p.sku} ${p.category}`
        .toLowerCase()
        .includes(search.toLowerCase()),
    )
    .sort((a, b) => {
      if (search.trim()) return 0;
      const diff = (soldQtyByProd.get(b.id) || 0) - (soldQtyByProd.get(a.id) || 0);
      return diff !== 0 ? diff : a.name.localeCompare(b.name);
    });

  const recentCustomers = (() => {
    const seen = new Set<string>();
    const out: Party[] = [];
    for (const t of book?.transactions || []) {
      if (t.type !== "Sale" || !t.partyId || seen.has(t.partyId)) continue;
      const party = (book?.parties || []).find((p) => p.id === t.partyId);
      if (party) {
        seen.add(party.id);
        out.push(party);
      }
      if (out.length >= 4) break;
    }
    return out;
  })();

  function addLine(p: Product) {
    const idx = lines.findIndex((l) => l.productId === p.id);
    if (idx >= 0) {
      setLines(
        lines.map((l, i) => (i === idx ? { ...l, qty: l.qty + 1 } : l)),
      );
      return;
    }
    setLines([
      ...lines,
      {
        productId: p.id,
        productName: productDisplayName(p),
        qty: 1,
        unitPriceMinor: mode === "Purchase" ? p.costMinor : p.priceMinor,
        unitCostMinor: p.costMinor,
        discountMinor: 0,
        taxRate: p.taxRate,
      },
    ]);
  }

  let liveTotalMinor = 0;
  let liveProfitMinor = 0;
  if ((mode === "Sale" || mode === "Order" || mode === "Purchase") && book) {
    try {
      const { subtotalMinor, taxMinor, cogsMinor } = computeLines(
        lines,
        book.profile.taxEnabled,
      );
      const baseSubtotal =
        mode === "Purchase" && lines.length === 0
          ? toMinor(purchaseAmount || "0")
          : subtotalMinor;
      const ship = mode === "Purchase" ? 0 : toMinor(shipping || "0");
      const disc = toMinor(discount || "0");
      liveTotalMinor = Math.max(0, baseSubtotal + taxMinor + ship - disc);
      const costs =
        mode === "Purchase"
          ? 0
          : toMinor(courier || "0") + toMinor(commission || "0") + toMinor(packing || "0");
      liveProfitMinor = baseSubtotal + ship - disc - cogsMinor - costs;
    } catch {
      liveTotalMinor = 0;
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      if (mode === "Profile" || mode === "NewBusiness") {
        await onSaveProfile({
          name: bizName,
          businessType: bizType,
          currency,
          taxEnabled,
          taxId,
          defaultLowStock: Math.max(0, Math.floor(Number(defaultLowStock) || 0)),
          ownerName: ownerName.trim() || undefined,
          phone: bizPhone.trim() || undefined,
          address: bizAddress.trim() || undefined,
          instagram: bizInstagram.trim() || undefined,
          paymentDetails: paymentDetails.trim() || undefined,
          upiId: upiId.trim() || undefined,
          upiPayeeName: upiPayeeName.trim() || undefined,
          upiQrEnabled,
          showUpiId,
          paymentInstructions: paymentInstructions.trim() || undefined,
          logoDataUrl: logoDataUrl || undefined,
          signatureDataUrl: signatureDataUrl || undefined,
        });
      } else if (mode === "Product") {
        if (!isEditingProduct && hasVariants && onSaveProductVariants) {
          const cleanName = itemName.trim();
          if (!cleanName) {
            setErr("Product name is required");
            setBusy(false);
            return;
          }
          const filledRows = variantRows.filter(
            (r) =>
              r.variant.trim() ||
              r.sku.trim() ||
              r.price.trim() ||
              r.cost.trim() ||
              r.stock.trim(),
          );
          if (!filledRows.length) {
            setErr("Add at least one variant");
            setBusy(false);
            return;
          }
          const seenSkus = new Set<string>();
          const prepared: Array<{
            variant: string;
            valueIds?: string[];
            sku?: string;
            costMinor: number;
            priceMinor: number;
            stock: number;
            minStock?: number;
          }> = [];
          for (let i = 0; i < filledRows.length; i += 1) {
            const r = filledRows[i];
            const cleanVar = r.variant.trim();
            if (!cleanVar) {
              setErr(`Enter a variant name for row ${i + 1}`);
              setBusy(false);
              return;
            }
            const cleanSku = r.sku.trim().toUpperCase();
            if (cleanSku) {
              if (seenSkus.has(cleanSku)) {
                setErr(`Duplicate SKU "${cleanSku}". Each variant needs a unique SKU.`);
                setBusy(false);
                return;
              }
              seenSkus.add(cleanSku);
            }
            prepared.push({
              variant: cleanVar,
              valueIds: r.valueIds?.length ? r.valueIds : undefined,
              sku: cleanSku || undefined,
              costMinor: staffMode ? 0 : toMinor(r.cost || "0"),
              priceMinor: toMinor(r.price || "0"),
              stock: Number(r.stock) || 0,
              minStock:
                r.minStock.trim() !== ""
                  ? Math.max(0, Number(r.minStock) || 0)
                  : undefined,
            });
          }
          await onSaveProductVariants({
            name: cleanName,
            category: itemCategory.trim() || "General",
            unit: unit.trim() || "pcs",
            taxRate: Number(taxRate) || 0,
            trackStock: true,
            variantAttributes: variantAttrs.filter((a) => a.name.trim() || a.values.length > 0),
            variants: prepared,
          });
          return;
        }
        const hasStock = stock.trim() !== "";
        await onSaveProduct({
          id: editProduct?.id || undefined,
          name: itemName,
          variant,
          sku,
          category: itemCategory,
          unit: unit.trim() || "pcs",
          costMinor: preserveProductCostInStaffMode(
            staffMode,
            editProduct?.costMinor,
            toMinor(cost || "0"),
          ),
          priceMinor: toMinor(price || "0"),
          taxRate: Number(taxRate) || 0,
          stock: hasStock ? Number(stock) || 0 : 0,
          minStock: minStock.trim() !== "" ? Number(minStock) || 0 : 0,
          trackStock: hasStock,
        });
      } else if (mode === "Party" || mode === "Supplier") {
        if (
          !isEditingParty &&
          isCustomerKind(partyKind) &&
          book &&
          !dupPartyPrompt
        ) {
          const matches = findDuplicateCustomersByName(book, partyName);
          if (matches.length > 0) {
            const suggestedCode = generateCustomerCode(partyName, book.parties);
            setDupPartyPrompt({
              matches,
              suggestedCode,
              customName: `${partyName.trim()} (${matches.length + 1})`,
              customCode: suggestedCode,
            });
            setBusy(false);
            return;
          }
        }
        await onSaveParty({
          id: editParty?.id || undefined,
          customerCode: isCustomerKind(partyKind)
            ? (partyCode || generateCustomerCode(partyName, book?.parties || [], editParty?.id)).trim()
            : undefined,
          name: partyName,
          kind: partyKind,
          phone,
          email,
          address,
        });
      } else if (mode === "Expense") {
        await onSaveExpense({
          id: editTx?.id || undefined,
          date,
          category: expCategory,
          amountMinor: toMinor(expAmount),
          account,
          note,
        });
      } else if (mode === "Purchase") {
        const paidMinor =
          paymentMode === "Paid"
            ? liveTotalMinor
            : paymentMode === "Credit"
              ? 0
              : toMinor(paidInput || "0");
        const cleanDesc = purchaseItemDesc.trim();
        const directAmountMinor =
          lines.length === 0 ? toMinor(purchaseAmount || "0") : undefined;
        const directQty =
          lines.length === 0 ? Number(purchaseQty) || 1 : undefined;
        const matchesExistingProduct =
          Boolean(cleanDesc && book) &&
          book!.products.some(
            (p) => productDisplayName(p).toLowerCase() === cleanDesc.toLowerCase(),
          );
        if (
          !editTx &&
          lines.length === 0 &&
          cleanDesc &&
          (directAmountMinor || 0) > 0 &&
          !matchesExistingProduct
        ) {
          setPurchaseProductPrompt({
            itemName: cleanDesc,
            qty: directQty || 1,
            amountMinor: directAmountMinor || 0,
            paidMinor,
            minStock: String(book?.profile.defaultLowStock ?? 2),
            sellingPrice: "",
          });
          setBusy(false);
          return;
        }
        await onSavePurchase({
          id: editTx?.id || undefined,
          date,
          partyId: partyId || undefined,
          supplierName: !partyId ? supplierName.trim() || undefined : undefined,
          supplierKind: !partyId ? supplierKind : undefined,
          supplierPhone: !partyId ? supplierPhone.trim() || undefined : undefined,
          lines,
          directAmountMinor,
          directItemName: lines.length === 0 ? cleanDesc || undefined : undefined,
          directQty,
          linkToStock: true,
          discountMinor: toMinor(discount || "0"),
          account,
          paidMinor,
          note,
        });
      } else {
        const cleanCustName = customerName.trim();
        if (!partyId && !cleanCustName) {
          setErr("Customer name is required");
          setBusy(false);
          return;
        }
        if (!partyId && cleanCustName && book) {
          const dupes = findDuplicateCustomersByName(book, cleanCustName);
          if (dupes.length > 0) {
            const suggestedCode = generateCustomerCode(cleanCustName, book.parties);
            setDupSalePrompt({
              matches: dupes,
              suggestedCode,
              newName: cleanCustName,
              newCode: suggestedCode,
            });
            setBusy(false);
            return;
          }
        }
        const paidMinor =
          txKind === "Order" || paymentMode === "Credit"
            ? 0
            : paymentMode === "Paid"
              ? liveTotalMinor
              : toMinor(paidInput || "0");
        const manualNumTrimmed = invoiceNumberInput.trim();
        const manualChanged =
          Boolean(editTx) &&
          invoiceNumberUnlocked &&
          manualNumTrimmed !== (editTx?.number || "");
        if (editTx && invoiceNumberUnlocked && !manualNumTrimmed) {
          setErr("Invoice number cannot be empty");
          setBusy(false);
          return;
        }
        await onSaveSale({
          id: editTx?.id || undefined,
          date,
          type: txKind,
          channel,
          orderRef,
          partyId: partyId || undefined,
          customerName: cleanCustName || undefined,
          customerPhone: customerPhone.trim() || undefined,
          lines,
          manualInvoiceNumber: manualChanged ? manualNumTrimmed : undefined,
          allowDuplicateNumber: manualChanged ? allowDuplicateInvoice : undefined,
          syncSequenceToManual: manualChanged ? syncSeqToManual : undefined,
          shippingChargedMinor: toMinor(shipping || "0"),
          courierCostMinor: toMinor(courier || "0"),
          commissionMinor: toMinor(commission || "0"),
          packagingCostMinor: toMinor(packing || "0"),
          discountMinor: toMinor(discount || "0"),
          account,
          paidMinor,
          note,
        });
      }
    } catch (error) {
      setErr((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="composer-form" onSubmit={handleSubmit}>
      <div className="composer-scroll-body">
      {(mode === "Profile" || mode === "NewBusiness") && (
        <div className="form-grid">
          <label className="field full">
            Business name
            <input
              required
              value={bizName}
              onChange={(e) => setBizName(e.target.value)}
              placeholder="e.g. Acme Studio or Your Brand"
            />
          </label>
          <label className="field">
            Business type
            <select value={bizType} onChange={(e) => setBizType(e.target.value)}>
              <option>Retail &amp; Online</option>
              <option>Retail &amp; Wholesale</option>
              <option>Apparel &amp; Fashion</option>
              <option>Food &amp; Grocery</option>
              <option>Electronics &amp; Gadgets</option>
              <option>Handmade &amp; D2C</option>
              <option>Wholesale &amp; Distribution</option>
              <option>Pharmacy &amp; Wellness</option>
              <option>Services</option>
              <option>Other</option>
            </select>
          </label>
          <label className="field">
            Currency
            <select
              value={customCurrency ? "__CUSTOM__" : currency}
              onChange={(e) => {
                if (e.target.value === "__CUSTOM__") {
                  setCustomCurrency(true);
                } else {
                  setCustomCurrency(false);
                  setCurrency(e.target.value);
                }
              }}
            >
              {CURRENCY_OPTIONS.map(([code, label]) => (
                <option key={code} value={code}>
                  {label}
                </option>
              ))}
              <option value="__CUSTOM__">Other currency code…</option>
            </select>
          </label>
          {customCurrency && (
            <label className="field">
              Custom ISO currency code
              <input
                required
                value={currency}
                onChange={(e) => setCurrency(e.target.value.toUpperCase())}
                placeholder="e.g. CHF, BDT, PKR"
                maxLength={3}
                pattern="[A-Z]{3}"
              />
            </label>
          )}
          <label className="field">
            Tax / GST registered
            <select
              value={taxEnabled ? "Yes" : "No"}
              onChange={(e) => setTaxEnabled(e.target.value === "Yes")}
            >
              <option value="No">No</option>
              <option value="Yes">Yes</option>
            </select>
          </label>
          {taxEnabled && (
            <label className="field">
              GSTIN / Tax ID
              <input value={taxId} onChange={(e) => setTaxId(e.target.value)} />
            </label>
          )}
          <label className="field">
            Alert when stock reaches?
            <input
              type="number"
              min="0"
              step="1"
              value={defaultLowStock}
              onChange={(e) => setDefaultLowStock(e.target.value)}
            />
          </label>
          {mode === "Profile" ? (
            <>
              <label className="field">
                Authorized signatory name (optional)
                <input
                  value={ownerName}
                  onChange={(e) => setOwnerName(e.target.value)}
                  placeholder="e.g. Business Owner"
                />
              </label>
              <label className="field">
                Business phone
                <input
                  value={bizPhone}
                  onChange={(e) => setBizPhone(e.target.value)}
                  placeholder="e.g. +91 98765 43210"
                />
              </label>
              <label className="field">
                Instagram / Website
                <input
                  value={bizInstagram}
                  onChange={(e) => setBizInstagram(e.target.value)}
                  placeholder="e.g. @yourbrand"
                />
              </label>
              <label className="field full">
                Business address
                <input
                  value={bizAddress}
                  onChange={(e) => setBizAddress(e.target.value)}
                  placeholder="Address shown on PDF invoices"
                />
              </label>
              <label className="field full">
                Payment details / terms
                <input
                  value={paymentDetails}
                  onChange={(e) => setPaymentDetails(e.target.value)}
                  placeholder="Bank details or payment terms"
                />
              </label>
              <div
                className="field full stack"
                style={{
                  gap: 10,
                  padding: "12px 14px",
                  borderRadius: 12,
                  border: "1px solid var(--line-strong)",
                  background: "var(--subtle)",
                }}
              >
                <div className="between" style={{ flexWrap: "wrap", gap: 8 }}>
                  <strong style={{ fontSize: 13.5 }}>UPI Invoice QR (Customer Payments)</strong>
                  <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12.5, cursor: "pointer" }}>
                    <input
                      type="checkbox"
                      checked={upiQrEnabled}
                      onChange={(e) => setUpiQrEnabled(e.target.checked)}
                    />
                    Show QR on unpaid invoices
                  </label>
                </div>
                <div className="grid-2" style={{ gap: 10 }}>
                  <label className="field">
                    UPI ID
                    <input
                      value={upiId}
                      onChange={(e) => setUpiId(e.target.value)}
                      placeholder="name@bank"
                    />
                    {upiId.trim() && !isValidUpiId(upiId) && (
                      <small style={{ color: "var(--red)" }}>Enter a valid UPI ID (e.g. name@bank)</small>
                    )}
                  </label>
                  <label className="field">
                    Payee name
                    <input
                      value={upiPayeeName}
                      onChange={(e) => setUpiPayeeName(e.target.value)}
                      placeholder={bizName || "Business name"}
                    />
                  </label>
                </div>
                <label className="field">
                  Payment instructions (optional)
                  <input
                    value={paymentInstructions}
                    onChange={(e) => setPaymentInstructions(e.target.value)}
                    placeholder="Scan to pay exact balance due via any UPI app"
                  />
                </label>
                <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12.5, cursor: "pointer" }}>
                  <input
                    type="checkbox"
                    checked={showUpiId}
                    onChange={(e) => setShowUpiId(e.target.checked)}
                  />
                  Show UPI ID below QR code on invoices
                </label>
              </div>
              <div className="field">
                <span>Business logo (optional · PNG/JPEG)</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg"
                  onChange={(e) => readImageFile(e.target.files?.[0], "logo", setLogoDataUrl)}
                />
                {logoDataUrl ? (
                  <div className="between" style={{ gap: 8, marginTop: 4 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <img
                        src={logoDataUrl}
                        alt="Business logo preview"
                        style={{ maxHeight: 34, maxWidth: 110, objectFit: "contain", borderRadius: 6 }}
                      />
                      <small className="muted" style={{ fontSize: 11 }}>
                        {estimateDataUrlKB(logoDataUrl)} KB
                      </small>
                    </div>
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      onClick={() => setLogoDataUrl("")}
                    >
                      Remove
                    </button>
                  </div>
                ) : (
                  <small className="muted" style={{ fontSize: 11.5 }}>
                    No logo uploaded — your business name will appear on invoices.
                  </small>
                )}
              </div>
              <div className="field">
                <span>Authority signature (optional · PNG/JPEG)</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg"
                  onChange={(e) =>
                    readImageFile(e.target.files?.[0], "signature", setSignatureDataUrl)
                  }
                />
                {signatureDataUrl ? (
                  <div className="between" style={{ gap: 8, marginTop: 4 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <img
                        src={signatureDataUrl}
                        alt="Authority signature preview"
                        style={{ maxHeight: 32, maxWidth: 110, objectFit: "contain", borderRadius: 6 }}
                      />
                      <small className="muted" style={{ fontSize: 11 }}>
                        {estimateDataUrlKB(signatureDataUrl)} KB
                      </small>
                    </div>
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      onClick={() => setSignatureDataUrl("")}
                    >
                      Remove
                    </button>
                  </div>
                ) : (
                  <small className="muted" style={{ fontSize: 11.5 }}>
                    No signature uploaded — signatory area stays cleanly blank.
                  </small>
                )}
              </div>
            </>
          ) : (
            <details
              className="full"
              style={{
                border: "1px solid var(--line)",
                borderRadius: 14,
                padding: "10px 14px",
                background: "var(--subtle)",
              }}
            >
              <summary style={{ fontSize: 13, fontWeight: 600, cursor: "pointer" }}>
                Invoice Logo, Signature &amp; Contact Details (optional)
              </summary>
              <div className="form-grid" style={{ marginTop: 12 }}>
                <div className="field">
                  <span>Business logo (optional)</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg"
                    onChange={(e) => readImageFile(e.target.files?.[0], "logo", setLogoDataUrl)}
                  />
                  <small className="muted" style={{ fontSize: 11.5 }}>
                    {logoDataUrl
                      ? `Logo optimized (${estimateDataUrlKB(logoDataUrl)} KB)`
                      : "If empty, invoices show your business name."}
                  </small>
                </div>
                <div className="field">
                  <span>Authority signature (optional)</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg"
                    onChange={(e) =>
                      readImageFile(e.target.files?.[0], "signature", setSignatureDataUrl)
                    }
                  />
                  <small className="muted" style={{ fontSize: 11.5 }}>
                    {signatureDataUrl
                      ? `Signature optimized (${estimateDataUrlKB(signatureDataUrl)} KB)`
                      : "If empty, authority signature stays blank."}
                  </small>
                </div>
                <label className="field">
                  Authorized signatory name
                  <input
                    value={ownerName}
                    onChange={(e) => setOwnerName(e.target.value)}
                    placeholder="e.g. Business Owner"
                  />
                </label>
                <label className="field">
                  Business phone
                  <input
                    value={bizPhone}
                    onChange={(e) => setBizPhone(e.target.value)}
                    placeholder="e.g. +91 98765 43210"
                  />
                </label>
                <label className="field full">
                  Business address
                  <input
                    value={bizAddress}
                    onChange={(e) => setBizAddress(e.target.value)}
                    placeholder="Shown on PDF invoices"
                  />
                </label>
              </div>
            </details>
          )}
        </div>
      )}

      {mode === "Product" && (
        <div className="stack" style={{ gap: 12 }}>
          <div className="form-grid">
            <label className="field full">
              Product name
              <input
                required
                value={itemName}
                onChange={(e) => {
                  const nextName = e.target.value;
                  setItemName(nextName);
                  if (!skuEdited && !hasVariants) {
                    setSku(
                      generateSku(
                        nextName,
                        book?.products || [],
                        editProduct?.id,
                        variant,
                      ),
                    );
                  }
                }}
                placeholder="Enter product name"
              />
            </label>
          </div>

          {isEditingProduct && editProduct && onAddVariant && (
            <div className="between" style={{ gap: 8, padding: "8px 12px", borderRadius: 12, border: "1px solid var(--line)" }}>
              <div>
                <strong style={{ fontSize: 13.5 }}>Variants</strong>
                <div className="muted" style={{ fontSize: 12 }}>
                  Add another option (SKU, price, stock) under {editProduct.name}.
                </div>
              </div>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => onAddVariant(editProduct)}
              >
                <Plus size={14} />
                Add variant
              </button>
            </div>
          )}
          {!isEditingProduct && onSaveProductVariants && (
            <div
              className="between"
              style={{
                padding: "10px 12px",
                borderRadius: 12,
                border: "1px solid var(--line)",
                background: "var(--bg)",
                gap: 10,
                flexWrap: "wrap",
              }}
            >
              <div>
                <strong style={{ fontSize: 13.5 }}>Does this product have variants?</strong>
                <div className="muted" style={{ fontSize: 12 }}>
                  Track each option with its own price, stock, and SKU.
                </div>
              </div>
              <div className="strip" style={{ gap: 6 }}>
                <button
                  type="button"
                  className={`btn btn-sm ${!hasVariants ? "btn-primary" : ""}`}
                  aria-pressed={!hasVariants}
                  onClick={() => setHasVariants(false)}
                >
                  No
                </button>
                <button
                  type="button"
                  className={`btn btn-sm ${hasVariants ? "btn-primary" : ""}`}
                  aria-pressed={hasVariants}
                  onClick={() => setHasVariants(true)}
                >
                  Yes
                </button>
              </div>
            </div>
          )}

          {hasVariants && !isEditingProduct && onSaveProductVariants ? (
            <div className="stack" style={{ gap: 10 }}>
              <div className="form-grid">
                <label className="field">
                  Category
                  <input
                    value={itemCategory}
                    onChange={(e) => setItemCategory(e.target.value)}
                  />
                </label>
                <label className="field">
                  Unit
                  <input value={unit} onChange={(e) => setUnit(e.target.value)} />
                </label>
                <label className="field">
                  Tax %
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    value={taxRate}
                    onChange={(e) => setTaxRate(e.target.value)}
                  />
                </label>
              </div>

              <div
                className="stack"
                style={{
                  padding: 12,
                  borderRadius: 12,
                  border: "1px solid var(--line)",
                  background: "var(--bg)",
                  gap: 10,
                }}
              >
                <div className="between" style={{ gap: 8, flexWrap: "wrap" }}>
                  <div>
                    <strong style={{ fontSize: 13 }}>Attributes &amp; values</strong>
                    <div className="muted" style={{ fontSize: 11.5 }}>
                      An attribute is a property that makes each option different (for example: option type, pack, or grade).
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() =>
                      setVariantAttrs((prev) => [
                        ...prev,
                        { id: `attr_${Date.now()}_${prev.length}`, name: "", values: [] },
                      ])
                    }
                  >
                    <Plus size={13} />
                    Add attribute
                  </button>
                </div>

                {variantAttrs.map((attr) => {
                  const draft = attrValueDraft[attr.id] || "";
                  const addVal = () => {
                    const clean = draft.trim();
                    if (!clean) return;
                    if (attr.values.some((v) => v.value.trim().toLowerCase() === clean.toLowerCase())) {
                      setAttrValueDraft((prev) => ({ ...prev, [attr.id]: "" }));
                      return;
                    }
                    const nextVal = { id: `val_${Date.now()}_${attr.values.length}`, value: clean };
                    setVariantAttrs((prev) =>
                      prev.map((a) =>
                        a.id === attr.id ? { ...a, values: [...a.values, nextVal] } : a,
                      ),
                    );
                    setAttrValueDraft((prev) => ({ ...prev, [attr.id]: "" }));
                  };

                  return (
                    <div
                      key={attr.id}
                      className="stack"
                      style={{
                        padding: 10,
                        borderRadius: 10,
                        border: "1px solid var(--line)",
                        background: "var(--card)",
                        gap: 8,
                      }}
                    >
                      <div className="between" style={{ gap: 6 }}>
                        <input
                          aria-label="Attribute name"
                          placeholder="Enter attribute name"
                          value={attr.name}
                          onChange={(e) =>
                            setVariantAttrs((prev) =>
                              renameAttributeInDefs(prev, attr.id, e.target.value),
                            )
                          }
                          style={{ flex: 1 }}
                        />
                        <button
                          type="button"
                          className="btn btn-icon btn-ghost"
                          aria-label="Remove attribute"
                          title="Remove attribute"
                          onClick={() =>
                            setVariantAttrs((prev) => prev.filter((a) => a.id !== attr.id))
                          }
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>

                      {attr.values.length > 0 && (
                        <div className="strip" style={{ gap: 6, flexWrap: "wrap" }}>
                          {attr.values.map((v) => (
                            <span
                              key={v.id}
                              className="badge"
                              style={{ display: "inline-flex", alignItems: "center", gap: 4, padding: "2px 6px" }}
                            >
                              <input
                                aria-label={`Value ${v.value}`}
                                value={v.value}
                                onChange={(e) => {
                                  const nextText = e.target.value;
                                  setVariantAttrs((prev) =>
                                    renameAttributeValueInDefs(prev, attr.id, v.id, nextText),
                                  );
                                }}
                                style={{
                                  border: 0,
                                  background: "transparent",
                                  color: "inherit",
                                  padding: 0,
                                  minHeight: 20,
                                  width: Math.max(40, v.value.length * 8),
                                  fontSize: 12,
                                }}
                              />
                              <button
                                type="button"
                                aria-label={`Remove value ${v.value}`}
                                onClick={() =>
                                  setVariantAttrs((prev) =>
                                    prev.map((a) =>
                                      a.id === attr.id
                                        ? { ...a, values: a.values.filter((x) => x.id !== v.id) }
                                        : a,
                                    ),
                                  )
                                }
                                style={{
                                  border: 0,
                                  background: "transparent",
                                  color: "inherit",
                                  cursor: "pointer",
                                  padding: 0,
                                  fontSize: 12,
                                  lineHeight: 1,
                                }}
                              >
                                ×
                              </button>
                            </span>
                          ))}
                        </div>
                      )}

                      <div className="strip" style={{ gap: 6 }}>
                        <input
                          aria-label="Add attribute value"
                          placeholder="Enter value"
                          value={draft}
                          onChange={(e) =>
                            setAttrValueDraft((prev) => ({ ...prev, [attr.id]: e.target.value }))
                          }
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              addVal();
                            }
                          }}
                          style={{ flex: 1 }}
                        />
                        <button type="button" className="btn btn-sm" onClick={addVal}>
                          Add value
                        </button>
                      </div>
                    </div>
                  );
                })}

                {variantAttrs.some((a) => a.values.length > 0) && (
                  <div className="stack" style={{ gap: 6 }}>
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      onClick={() => {
                        const generated = generateAttributeCombinations(
                          variantAttrs,
                          variantRows,
                          defaultMinStockStr,
                          { mode: "merge" },
                        );
                        if (generated.length > 0) {
                          setVariantRows(generated);
                        }
                      }}
                    >
                      Generate &amp; merge combinations
                    </button>
                    <small className="muted" style={{ fontSize: 11.5 }}>
                      Appends new combinations and preserves existing prices, stock, and SKUs.
                    </small>
                  </div>
                )}
              </div>

              <div className="between" style={{ gap: 8, flexWrap: "wrap" }}>
                <strong style={{ fontSize: 13.5 }}>
                  Variants ({variantRows.length}) · Total stock:{" "}
                  {Number(
                    variantRows
                      .reduce((sum, r) => sum + (Number(r.stock) || 0), 0)
                      .toFixed(3),
                  )}{" "}
                  {unit || "pcs"}
                </strong>
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  onClick={() =>
                    setVariantRows((prev) => [
                      ...prev,
                      {
                        id: `v_${Date.now()}_${prev.length}`,
                        variant: "",
                        valueIds: [],
                        sku: "",
                        cost: "",
                        price: "",
                        stock: "",
                        minStock: defaultMinStockStr,
                      },
                    ])
                  }
                >
                  <Plus size={14} />
                  Add variant
                </button>
              </div>

              <div className="stack" style={{ gap: 8 }}>
                {variantRows.map((row, idx) => (
                  <div
                    key={row.id}
                    className="stack"
                    style={{
                      padding: 12,
                      borderRadius: 12,
                      border: "1px solid var(--line)",
                      background: "var(--bg)",
                      gap: 8,
                    }}
                  >
                    <div className="between" style={{ gap: 6 }}>
                      <strong style={{ fontSize: 12.5 }}>Variant #{idx + 1}</strong>
                      <div className="strip" style={{ gap: 4 }}>
                        <button
                          type="button"
                          className="btn btn-sm btn-ghost"
                          aria-label={`Duplicate variant ${idx + 1}`}
                          title="Duplicate variant"
                          onClick={() =>
                            setVariantRows((prev) => {
                              const next = [...prev];
                              next.splice(idx + 1, 0, {
                                ...row,
                                id: `v_${Date.now()}_${prev.length}`,
                                sku: "",
                              });
                              return next;
                            })
                          }
                        >
                          <Copy size={13} />
                          Duplicate
                        </button>
                        {variantRows.length > 1 && (
                          <button
                            type="button"
                            className="btn btn-icon btn-ghost"
                            aria-label={`Remove variant ${idx + 1}`}
                            title="Remove variant"
                            onClick={() =>
                              setVariantRows((prev) => prev.filter((r) => r.id !== row.id))
                            }
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="form-grid" style={{ gap: 8 }}>
                      <label className="field">
                        Variant name
                        <input
                          required
                          placeholder="Enter variant name"
                          value={row.variant}
                          onChange={(e) => {
                            const val = e.target.value;
                            setVariantRows((prev) =>
                              prev.map((r) => (r.id === row.id ? { ...r, variant: val } : r)),
                            );
                          }}
                        />
                      </label>
                      <label className="field">
                        SKU (optional)
                        <input
                          placeholder="Enter SKU (optional)"
                          value={row.sku}
                          onChange={(e) => {
                            const val = e.target.value.toUpperCase();
                            setVariantRows((prev) =>
                              prev.map((r) => (r.id === row.id ? { ...r, sku: val } : r)),
                            );
                          }}
                        />
                      </label>
                      {!staffMode && (
                        <label className="field">
                          Purchase price ({ccy})
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            placeholder="Enter purchase price"
                            value={row.cost}
                            onChange={(e) => {
                              const val = e.target.value;
                              setVariantRows((prev) =>
                                prev.map((r) => (r.id === row.id ? { ...r, cost: val } : r)),
                              );
                            }}
                          />
                        </label>
                      )}
                      <label className="field">
                        Selling price ({ccy})
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          placeholder="Enter selling price"
                          value={row.price}
                          onChange={(e) => {
                            const val = e.target.value;
                            setVariantRows((prev) =>
                              prev.map((r) => (r.id === row.id ? { ...r, price: val } : r)),
                            );
                          }}
                        />
                      </label>
                      <label className="field">
                        Initial stock
                        <input
                          type="number"
                          step="0.001"
                          min="0"
                          placeholder="Enter quantity"
                          value={row.stock}
                          onChange={(e) => {
                            const val = e.target.value;
                            setVariantRows((prev) =>
                              prev.map((r) => (r.id === row.id ? { ...r, stock: val } : r)),
                            );
                          }}
                        />
                      </label>
                      <label className="field">
                        Low stock alert
                        <input
                          type="number"
                          step="1"
                          min="0"
                          placeholder={defaultMinStockStr}
                          value={row.minStock}
                          onChange={(e) => {
                            const val = e.target.value;
                            setVariantRows((prev) =>
                              prev.map((r) => (r.id === row.id ? { ...r, minStock: val } : r)),
                            );
                          }}
                        />
                      </label>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="form-grid">
              <label className="field">
                Variant (optional)
                <input
                  value={variant}
                  onChange={(e) => {
                    const nextVar = e.target.value;
                    setVariant(nextVar);
                    if (!skuEdited) {
                      setSku(
                        generateSku(
                          itemName,
                          book?.products || [],
                          editProduct?.id,
                          nextVar,
                        ),
                      );
                    }
                  }}
                  placeholder="Enter variant name"
                />
              </label>
              {!staffMode && (
                <label className="field">
                  Purchase cost ({ccy})
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    placeholder="0.00"
                    value={cost}
                    onChange={(e) => setCost(e.target.value)}
                  />
                </label>
              )}
              <label className="field">
                Selling price ({ccy})
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder="0.00"
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                />
              </label>
              <label className="field">
                Current stock (optional)
                <input
                  type="number"
                  step="0.001"
                  min="0"
                  placeholder="Leave blank if untracked"
                  value={stock}
                  onChange={(e) => setStock(e.target.value)}
                />
              </label>
              <label className="field">
                Low stock alert (optional)
                <input
                  type="number"
                  step="0.001"
                  min="0"
                  placeholder="Optional"
                  value={minStock}
                  onChange={(e) => setMinStock(e.target.value)}
                />
              </label>
              <label className="field">
                SKU
                <input
                  value={sku}
                  placeholder="Auto from name"
                  onChange={(e) => {
                    setSkuEdited(true);
                    setSku(e.target.value.toUpperCase());
                  }}
                  onBlur={() => {
                    if (!sku.trim() && itemName.trim()) {
                      setSkuEdited(false);
                      setSku(
                        generateSku(
                          itemName,
                          book?.products || [],
                          editProduct?.id,
                          variant,
                        ),
                      );
                    }
                  }}
                />
              </label>
              <label className="field">
                Unit
                <input value={unit} onChange={(e) => setUnit(e.target.value)} />
              </label>
              <label className="field">
                Category
                <input
                  value={itemCategory}
                  onChange={(e) => setItemCategory(e.target.value)}
                />
              </label>
              <label className="field">
                Tax %
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  value={taxRate}
                  onChange={(e) => setTaxRate(e.target.value)}
                />
              </label>
            </div>
          )}
        </div>
      )}

      {(mode === "Party" || mode === "Supplier") && (
        <div className="stack" style={{ gap: 12 }}>
          <div className="form-grid">
            <label className="field full">
              {mode === "Supplier" ? "Manufacturer / Wholesaler name" : "Name"}
              <input
                required
                value={partyName}
                onChange={(e) => {
                  const val = e.target.value;
                  setPartyName(val);
                  setDupPartyPrompt(null);
                  if (!isEditingParty && !partyCodeTouched && isCustomerKind(partyKind) && book) {
                    setPartyCode(val.trim() ? generateCustomerCode(val, book.parties) : "");
                  }
                }}
                placeholder={
                  mode === "Supplier"
                    ? "e.g. ABC Packaging / Global Supplies"
                    : undefined
                }
              />
            </label>
            <label className="field">
              Account type
              <select
                value={partyKind}
                onChange={(e) => {
                  const nextKind = e.target.value as PartyKind;
                  setPartyKind(nextKind);
                  setDupPartyPrompt(null);
                  if (isCustomerKind(nextKind) && !partyCode && partyName.trim() && book) {
                    setPartyCode(generateCustomerCode(partyName, book.parties, editParty?.id));
                  }
                }}
              >
                <option value="Wholesaler">Wholesaler</option>
                <option value="Manufacturer">Manufacturer</option>
                <option value="Supplier">Supplier</option>
                <option value="Customer">Customer</option>
                <option value="Both">Both</option>
              </select>
            </label>
            {isCustomerKind(partyKind) && (
              <label className="field">
                Customer ID (unique)
                <input
                  value={partyCode}
                  onChange={(e) => {
                    setPartyCodeTouched(true);
                    setPartyCode(e.target.value.toUpperCase());
                  }}
                  placeholder="Auto (e.g. CUST-AAR-01)"
                />
              </label>
            )}
            <label className="field">
              Phone
              <input value={phone} onChange={(e) => setPhone(e.target.value)} />
            </label>
            <label className="field">
              Email
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </label>
            <label className="field full">
              Address
              <input
                value={address}
                onChange={(e) => setAddress(e.target.value)}
              />
            </label>
          </div>

          {dupPartyPrompt && (
            <div
              className="surface stack"
              role="region"
              aria-label="Duplicate customer name confirmation"
              style={{
                padding: 14,
                borderRadius: 16,
                background: "var(--amber-soft)",
                border: "1px solid var(--line-strong)",
                gap: 10,
              }}
            >
              <strong style={{ fontSize: 13.5 }}>
                Customer "{partyName.trim()}" already exists (
                {dupPartyPrompt.matches.map((m) => getPartyCustomerCode(m)).join(", ")})
              </strong>
              <small className="muted">
                Choose a distinct display name or keep the new unique ID below to create a separate customer account:
              </small>
              <div className="form-grid">
                <label className="field">
                  New account name
                  <input
                    value={dupPartyPrompt.customName}
                    onChange={(e) =>
                      setDupPartyPrompt((d) =>
                        d ? { ...d, customName: e.target.value } : d,
                      )
                    }
                  />
                </label>
                <label className="field">
                  New unique Customer ID
                  <input
                    value={dupPartyPrompt.customCode}
                    onChange={(e) =>
                      setDupPartyPrompt((d) =>
                        d
                          ? { ...d, customCode: e.target.value.toUpperCase() }
                          : d,
                      )
                    }
                  />
                </label>
              </div>
              <div className="strip">
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    setErr("");
                    try {
                      await onSaveParty({
                        name: dupPartyPrompt.customName.trim() || partyName.trim(),
                        customerCode:
                          dupPartyPrompt.customCode.trim() || dupPartyPrompt.suggestedCode,
                        kind: partyKind,
                        phone,
                        email,
                        address,
                      });
                    } catch (ex) {
                      setErr((ex as Error).message);
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  Create with {dupPartyPrompt.customCode || dupPartyPrompt.suggestedCode}
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  onClick={() => setDupPartyPrompt(null)}
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {mode === "Expense" && (
        <div className="form-grid">
          <label className="field">
            Date
            <input
              type="date"
              required
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </label>
          <label className="field">
            Category
            <input
              required
              value={expCategory}
              onChange={(e) => setExpCategory(e.target.value)}
              placeholder="Ads, Packaging, Rent..."
            />
          </label>
          <label className="field">
            Amount ({ccy})
            <input
              type="number"
              step="0.01"
              min="0.01"
              required
              value={expAmount}
              onChange={(e) => setExpAmount(e.target.value)}
            />
          </label>
          <label className="field">
            Paid from
            <select
              value={account}
              onChange={(e) => setAccount(e.target.value as Wallet)}
            >
              {WALLETS.map((w) => (
                <option key={w}>{w}</option>
              ))}
            </select>
          </label>
          <label className="field full">
            Notes
            <input value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
        </div>
      )}

      {(mode === "Sale" || mode === "Order" || mode === "Purchase") && book && (
        <div className={mode === "Sale" || mode === "Order" ? "sale-workspace" : "stack"}>
          <div className={mode === "Sale" || mode === "Order" ? "sale-ws-left stack" : "stack"}>
          <div className="form-grid">
            <label className="field">
              Date
              <input
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </label>
            {mode !== "Purchase" ? (
              <label className="field">
                Record type
                <select
                  value={txKind}
                  onChange={(e) => setTxKind(e.target.value as "Sale" | "Order")}
                >
                  <option value="Sale">Sale (Invoice)</option>
                  <option value="Order">Unbilled Order</option>
                </select>
              </label>
            ) : (
              <label className="field">
                Manufacturer / Wholesaler
                <select
                  value={partyId}
                  onChange={(e) => setPartyId(e.target.value)}
                >
                  <option value="">+ New / Walk-in supplier</option>
                  {book.parties
                    .filter((p) => isSupplierKind(p.kind))
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.kind})
                      </option>
                    ))}
                </select>
              </label>
            )}

            {mode === "Purchase" && !partyId && (
              <>
                <label className="field">
                  Supplier name (creates account)
                  <input
                    list="folio-suppliers"
                    value={supplierName}
                    onChange={(e) => setSupplierName(e.target.value)}
                    placeholder="e.g. Royal Bottles / Wholesale"
                  />
                  <datalist id="folio-suppliers">
                    {book.parties
                      .filter((p) => isSupplierKind(p.kind))
                      .map((p) => (
                        <option key={p.id} value={p.name} />
                      ))}
                  </datalist>
                </label>
                <label className="field">
                  Supplier type
                  <select
                    value={supplierKind}
                    onChange={(e) =>
                      setSupplierKind(
                        e.target.value as
                          | "Wholesaler"
                          | "Manufacturer"
                          | "Supplier",
                      )
                    }
                  >
                    <option value="Wholesaler">Wholesaler</option>
                    <option value="Manufacturer">Manufacturer</option>
                    <option value="Supplier">Supplier</option>
                  </select>
                </label>
                <label className="field">
                  Supplier phone (optional)
                  <input
                    type="tel"
                    value={supplierPhone}
                    onChange={(e) => setSupplierPhone(e.target.value)}
                    placeholder="Optional"
                  />
                </label>
              </>
            )}

            {mode !== "Purchase" && (
              <>
                {isEditingTx && editTx && (
                  <div
                    className="surface stack full"
                    style={{
                      padding: "10px 12px",
                      borderRadius: 12,
                      background: "var(--subtle)",
                      gap: 8,
                    }}
                  >
                    <div className="between" style={{ gap: 8, flexWrap: "wrap" }}>
                      <div style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
                        <small className="muted" style={{ fontSize: 11.5 }}>
                          Invoice number
                        </small>
                        {!invoiceNumberUnlocked ? (
                          <strong
                            style={{
                              fontSize: 13.5,
                              fontVariantNumeric: "tabular-nums",
                            }}
                          >
                            {invoiceNumberInput || editTx.number}
                          </strong>
                        ) : null}
                      </div>
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        onClick={() => {
                          if (invoiceNumberUnlocked && !invoiceNumberInput.trim()) {
                            setInvoiceNumberInput(editTx.number);
                          }
                          setInvoiceNumberUnlocked((v) => !v);
                          setAllowDuplicateInvoice(false);
                        }}
                      >
                        {invoiceNumberUnlocked ? "Lock" : "Edit"}
                      </button>
                    </div>
                    {invoiceNumberUnlocked && (() => {
                      const trimmed = invoiceNumberInput.trim();
                      const isEmpty = !trimmed;
                      const isDup =
                        !isEmpty &&
                        book.transactions.some(
                          (t) =>
                            t.id !== editTx.id &&
                            (t.type === "Sale" || t.type === "Order") &&
                            t.number?.trim().toUpperCase() === trimmed.toUpperCase(),
                        );
                      const numMatch = /^([A-Z]+(?:-[A-Z0-9]+)?)-(\d+)$/i.exec(trimmed);
                      const currentSeq = numMatch
                        ? book.counters?.[numMatch[1].toUpperCase()] || 0
                        : 0;
                      const isHigherSeq = Boolean(numMatch && Number(numMatch[2]) > currentSeq);
                      return (
                        <div className="stack" style={{ gap: 6 }}>
                          <input
                            aria-label="Manual invoice number"
                            value={invoiceNumberInput}
                            onChange={(e) => {
                              setInvoiceNumberInput(e.target.value);
                              setAllowDuplicateInvoice(false);
                            }}
                            placeholder={editTx.number}
                          />
                          {isEmpty && (
                            <small style={{ color: "var(--red)", fontSize: 12 }}>
                              Invoice number cannot be empty.
                            </small>
                          )}
                          {isDup && (
                            <div className="stack" style={{ gap: 4 }}>
                              <small style={{ color: "var(--amber)", fontSize: 12, fontWeight: 600 }}>
                                Duplicate: another record already uses &ldquo;{trimmed}&rdquo;.
                              </small>
                              <label
                                style={{
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: 8,
                                  fontSize: 12,
                                  cursor: "pointer",
                                }}
                              >
                                <input
                                  type="checkbox"
                                  checked={allowDuplicateInvoice}
                                  onChange={(e) => setAllowDuplicateInvoice(e.target.checked)}
                                />
                                Save anyway (allow duplicate number)
                              </label>
                            </div>
                          )}
                          {isHigherSeq && (
                            <label
                              style={{
                                display: "inline-flex",
                                alignItems: "center",
                                gap: 8,
                                fontSize: 12,
                                cursor: "pointer",
                              }}
                            >
                              <input
                                type="checkbox"
                                checked={syncSeqToManual}
                                onChange={(e) => setSyncSeqToManual(e.target.checked)}
                              />
                              Advance next auto-sequence to {trimmed}
                            </label>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                )}
                <label className="field">
                  Sales channel
                  <select
                    value={channel}
                    onChange={(e) => setChannel(e.target.value as Channel)}
                  >
                    {CHANNELS.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  Order reference
                  <input
                    value={orderRef}
                    onChange={(e) => setOrderRef(e.target.value)}
                    placeholder="e.g. IG-2041"
                  />
                </label>

                {!selectedCustomer && (
                  <div
                    className="customer-mode-toggle full"
                    role="tablist"
                    aria-label="Customer selection mode"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={customerMode === "existing"}
                      className={`customer-mode-tab${customerMode === "existing" ? " active" : ""}`}
                      onClick={() => {
                        setCustomerMode("existing");
                        setDupSalePrompt(null);
                      }}
                    >
                      <Search size={14} aria-hidden="true" />
                      <span>Existing Customer</span>
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={customerMode === "new"}
                      className={`customer-mode-tab${customerMode === "new" ? " active" : ""}`}
                      onClick={() => {
                        setCustomerMode("new");
                        setDupSalePrompt(null);
                      }}
                    >
                      <Plus size={14} aria-hidden="true" />
                      <span>New Customer</span>
                    </button>
                  </div>
                )}

                {selectedCustomer ? (
                  <div
                    className="surface between full"
                    style={{
                      padding: "10px 14px",
                      borderRadius: 14,
                      background: "var(--subtle)",
                      gap: 10,
                      flexWrap: "wrap",
                    }}
                  >
                    <span style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                        <strong style={{ fontSize: 13.5 }}>{selectedCustomer.name}</strong>
                        <span className="badge accent">
                          {getPartyCustomerCode(selectedCustomer)}
                        </span>
                        {selectedCustomerLedger && selectedCustomerLedger.balanceDueMinor > 0 ? (
                          <span className="badge warn">
                            {formatMoney(selectedCustomerLedger.balanceDueMinor, ccy)} due
                          </span>
                        ) : selectedCustomerLedger && selectedCustomerLedger.totalBilledMinor > 0 ? (
                          <span className="badge good">Paid</span>
                        ) : null}
                      </span>
                      {selectedCustomer.phone && (
                        <small className="muted">{selectedCustomer.phone}</small>
                      )}
                    </span>
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      onClick={() => {
                        setPartyId("");
                        setCustomerMode("existing");
                        setDupSalePrompt(null);
                      }}
                    >
                      Change
                    </button>
                  </div>
                ) : (
                  <>
                    {customerMode === "existing" ? (
                      <>
                        <div className="item-search-row full">
                          <input
                            type="search"
                            aria-label="Search customer"
                            value={customerSearch}
                            onChange={(e) => {
                              setCustomerSearch(e.target.value);
                              setDupSalePrompt(null);
                            }}
                            placeholder="Search customer (name, phone, or ID)…"
                          />
                          <button
                            type="button"
                            className="quick-add-prod-btn quick-add-with-label"
                            aria-label="Add new customer"
                            onClick={() => {
                              if (customerSearch.trim()) {
                                setCustomerName(customerSearch.trim());
                              }
                              setCustomerMode("new");
                              setDupSalePrompt(null);
                            }}
                          >
                            <Plus size={16} strokeWidth={2.4} />
                            <span className="quick-add-btn-label">Add</span>
                          </button>
                        </div>

                        {recentCustomers.length > 0 && (
                          <div className="stack full" style={{ gap: 6, minWidth: 0 }}>
                            <small className="muted" style={{ fontSize: 11.5 }}>
                              Recent customers
                            </small>
                            <div className="recent-chips-scroll" data-no-page-swipe="true">
                              {recentCustomers.map((rc) => (
                                <button
                                  key={rc.id}
                                  type="button"
                                  className="btn btn-sm"
                                  style={{ minHeight: 38, flex: "0 0 auto", whiteSpace: "nowrap" }}
                                  onClick={() => selectCustomerAccount(rc)}
                                >
                                  {rc.name}
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                      </>
                    ) : (
                      <div className="customer-new-grid full">
                        <label className="field">
                          Customer name
                          <input
                            required={!selectedCustomer}
                            value={customerName}
                            onChange={(e) => {
                              setCustomerName(e.target.value);
                              setDupSalePrompt(null);
                            }}
                            placeholder="Enter customer name"
                            autoFocus
                          />
                        </label>
                        <label className="field">
                          Customer phone (optional)
                          <input
                            type="tel"
                            value={customerPhone}
                            onChange={(e) => {
                              setCustomerPhone(e.target.value);
                              setDupSalePrompt(null);
                            }}
                            placeholder="WhatsApp number (e.g. 9876543210)"
                          />
                        </label>
                      </div>
                    )}

                    {matchedCustomers.length > 0 && !dupSalePrompt && (
                      <div
                        className="surface stack full"
                        style={{ padding: 10, borderRadius: 14, gap: 6, background: "var(--subtle)" }}
                      >
                        <small className="muted" style={{ fontSize: 11.5 }}>
                          Existing customer accounts — tap to add sale to their account:
                        </small>
                        <div className="row-list" style={{ gap: 6 }}>
                          {matchedCustomers.map((m) => {
                            const led = customerLedgers.find((l) => l.key === m.id);
                            return (
                              <button
                                key={m.id}
                                type="button"
                                className="row-item"
                                style={{ padding: "8px 12px" }}
                                onClick={() => selectCustomerAccount(m)}
                              >
                                <span style={{ flex: 1, textAlign: "left" }}>
                                  <strong style={{ fontSize: 13 }}>{m.name}</strong>
                                  <div className="muted" style={{ fontSize: 11.5 }}>
                                    {getPartyCustomerCode(m)}
                                    {m.phone ? ` · ${m.phone}` : ""}
                                  </div>
                                </span>
                                {led && led.balanceDueMinor > 0 ? (
                                  <span className="badge warn">
                                    {formatMoney(led.balanceDueMinor, ccy)} due
                                  </span>
                                ) : led && led.totalBilledMinor > 0 ? (
                                  <span className="badge good">Paid</span>
                                ) : (
                                  <span className="badge accent">Select</span>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {dupSalePrompt && (
                      <div
                        className="surface stack full"
                        role="region"
                        aria-label="Choose existing or new customer account"
                        style={{
                          padding: 14,
                          borderRadius: 16,
                          background: "var(--amber-soft)",
                          border: "1px solid var(--line-strong)",
                          gap: 10,
                        }}
                      >
                        <strong style={{ fontSize: 13.5 }}>
                          Customer "{customerName.trim()}" already exists
                        </strong>
                        <small className="muted">
                          Add this {txKind.toLowerCase()} to an existing account or create a new customer with a new ID:
                        </small>
                        <div className="row-list" style={{ gap: 6 }}>
                          {dupSalePrompt.matches.map((m) => {
                            const code = getPartyCustomerCode(m);
                            const led = customerLedgers.find((l) => l.key === m.id);
                            return (
                              <button
                                key={m.id}
                                type="button"
                                className="row-item"
                                style={{ padding: "8px 12px" }}
                                disabled={busy}
                                onClick={async () => {
                                  setBusy(true);
                                  setErr("");
                                  try {
                                    const paidMinor =
                                      txKind === "Order" || paymentMode === "Credit"
                                        ? 0
                                        : paymentMode === "Paid"
                                          ? liveTotalMinor
                                          : toMinor(paidInput || "0");
                                    await onSaveSale({
                                      id: editTx?.id || undefined,
                                      date,
                                      type: txKind,
                                      channel,
                                      orderRef,
                                      partyId: m.id,
                                      customerName: m.name,
                                      customerPhone: customerPhone.trim() || m.phone || undefined,
                                      lines,
                                      shippingChargedMinor: toMinor(shipping || "0"),
                                      courierCostMinor: toMinor(courier || "0"),
                                      commissionMinor: toMinor(commission || "0"),
                                      packagingCostMinor: toMinor(packing || "0"),
                                      discountMinor: toMinor(discount || "0"),
                                      account,
                                      paidMinor,
                                      note,
                                    });
                                  } catch (ex) {
                                    setErr((ex as Error).message);
                                  } finally {
                                    setBusy(false);
                                  }
                                }}
                              >
                                <span style={{ flex: 1, textAlign: "left" }}>
                                  <strong style={{ fontSize: 13 }}>
                                    Use {m.name} ({code})
                                  </strong>
                                  <div className="muted" style={{ fontSize: 11.5 }}>
                                    {m.phone || "No phone"}
                                    {led && led.balanceDueMinor > 0
                                      ? ` · ${formatMoney(led.balanceDueMinor, ccy)} due`
                                      : led && led.totalBilledMinor > 0
                                        ? " · Paid"
                                        : ""}
                                  </div>
                                </span>
                                <span className="badge accent">Add here</span>
                              </button>
                            );
                          })}
                        </div>

                        <div
                          className="stack"
                          style={{
                            gap: 8,
                            paddingTop: 8,
                            borderTop: "1px solid var(--line)",
                          }}
                        >
                          <small className="muted" style={{ fontWeight: 600 }}>
                            Or create a separate customer account:
                          </small>
                          <div className="form-grid">
                            <label className="field">
                              New customer name
                              <input
                                value={dupSalePrompt.newName}
                                onChange={(e) =>
                                  setDupSalePrompt((d) =>
                                    d ? { ...d, newName: e.target.value } : d,
                                  )
                                }
                              />
                            </label>
                            <label className="field">
                              New unique ID
                              <input
                                value={dupSalePrompt.newCode}
                                onChange={(e) =>
                                  setDupSalePrompt((d) =>
                                    d
                                      ? { ...d, newCode: e.target.value.toUpperCase() }
                                      : d,
                                  )
                                }
                              />
                            </label>
                          </div>
                          <div className="strip">
                            <button
                              type="button"
                              className="btn btn-sm btn-primary"
                              disabled={busy}
                              onClick={async () => {
                                setBusy(true);
                                setErr("");
                                try {
                                  const paidMinor =
                                    txKind === "Order" || paymentMode === "Credit"
                                      ? 0
                                      : paymentMode === "Paid"
                                        ? liveTotalMinor
                                        : toMinor(paidInput || "0");
                                  await onSaveSale({
                                    id: editTx?.id || undefined,
                                    date,
                                    type: txKind,
                                    channel,
                                    orderRef,
                                    customerName:
                                      dupSalePrompt.newName.trim() || customerName.trim(),
                                    customerPhone: customerPhone.trim() || undefined,
                                    customerCode:
                                      dupSalePrompt.newCode.trim() || dupSalePrompt.suggestedCode,
                                    createNewCustomer: true,
                                    lines,
                                    shippingChargedMinor: toMinor(shipping || "0"),
                                    courierCostMinor: toMinor(courier || "0"),
                                    commissionMinor: toMinor(commission || "0"),
                                    packagingCostMinor: toMinor(packing || "0"),
                                    discountMinor: toMinor(discount || "0"),
                                    account,
                                    paidMinor,
                                    note,
                                  });
                                } catch (ex) {
                                  setErr((ex as Error).message);
                                } finally {
                                  setBusy(false);
                                }
                              }}
                            >
                              Create new ({dupSalePrompt.newCode || dupSalePrompt.suggestedCode})
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm btn-ghost"
                              onClick={() => setDupSalePrompt(null)}
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </>
                )}
              </>
            )}
          </div>

          {mode === "Purchase" && lines.length === 0 && (
            <div
              className="surface stack"
              style={{ padding: 14, borderRadius: 16, gap: 10 }}
            >
              <strong style={{ fontSize: 13 }}>
                Direct purchase amount (or pick items below)
              </strong>
              <div className="form-grid">
                <label className="field">
                  Purchase amount ({ccy})
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="0.00"
                    value={purchaseAmount}
                    onChange={(e) => setPurchaseAmount(e.target.value)}
                  />
                </label>
                <label className="field">
                  Qty (if adding to Stock)
                  <input
                    type="number"
                    min="0.001"
                    step="any"
                    value={purchaseQty}
                    onChange={(e) => setPurchaseQty(e.target.value)}
                  />
                </label>
                <label className="field full">
                  Item / Raw material name (optional, auto-adds to Stock)
                  <input
                    value={purchaseItemDesc}
                    onChange={(e) => setPurchaseItemDesc(e.target.value)}
                    placeholder="e.g. Packing Box, Raw Material"
                  />
                </label>
              </div>
            </div>
          )}

          {/* Product Picker */}
          <div className="stack" style={{ gap: 8 }}>
            <div className="between" style={{ gap: 8, flexWrap: "wrap" }}>
              <span style={{ fontSize: 12, fontWeight: 500, color: "var(--ink-2)" }}>
                {mode === "Purchase"
                  ? "Select items or raw materials (auto-links to Stock)"
                  : "Add items"}
              </span>
              {mode === "Purchase" && (
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  onClick={() => setShowQuickItem((v) => !v)}
                >
                  <Plus size={13} />
                  {showQuickItem ? "Close quick item" : "New raw material / item"}
                </button>
              )}
            </div>

            {mode === "Purchase" && showQuickItem && (
              <div
                className="surface stack"
                style={{ padding: 12, borderRadius: 14, background: "var(--subtle)" }}
              >
                <div className="form-grid">
                  <label className="field">
                    Item / Raw material name
                    <input
                      value={quickName}
                      onChange={(e) => setQuickName(e.target.value)}
                      placeholder="e.g. 50ml Glass Bottle"
                    />
                  </label>
                  <label className="field">
                    Unit
                    <input
                      value={quickUnit}
                      onChange={(e) => setQuickUnit(e.target.value)}
                      placeholder="pcs, ml, kg"
                    />
                  </label>
                  <label className="field">
                    Purchase rate ({ccy})
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={quickCost}
                      onChange={(e) => setQuickCost(e.target.value)}
                      placeholder="0.00"
                    />
                  </label>
                  <label className="field">
                    Selling price (optional)
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={quickSell}
                      onChange={(e) => setQuickSell(e.target.value)}
                      placeholder="0.00"
                    />
                  </label>
                </div>
                <div className="strip">
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={async () => {
                      if (!quickName.trim()) {
                        setErr("Enter item name first");
                        return;
                      }
                      setErr("");
                      const created = await onSaveProduct({
                        name: quickName.trim(),
                        sku: "",
                        category: "Raw Material",
                        unit: quickUnit.trim() || "pcs",
                        costMinor: toMinor(quickCost || "0"),
                        priceMinor: toMinor(quickSell || "0"),
                        taxRate: 0,
                        stock: 0,
                        minStock: 0,
                        trackStock: true,
                      });
                      if (created) {
                        addLine(created);
                      }
                      setQuickName("");
                      setQuickCost("");
                      setQuickSell("");
                      setShowQuickItem(false);
                    }}
                  >
                    Add to Stock &amp; Bill
                  </button>
                </div>
              </div>
            )}

            <div className="item-search-row">
              <input
                placeholder="Search products or type new product name…"
                aria-label="Add items"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              {mode !== "Purchase" && (
                <button
                  type="button"
                  className="quick-add-prod-btn quick-add-with-label"
                  aria-label="Add new product"
                  title="Add new product"
                  onClick={() => {
                    setQuickProdName(search.trim());
                    setQuickProdVariant("");
                    setQuickProdCost("");
                    setQuickProdPrice("");
                    setQuickProdStock("");
                    setQuickProdErr("");
                    setQuickProdOpen(true);
                  }}
                >
                  <Plus size={16} strokeWidth={2.4} />
                  <span className="quick-add-btn-label">Add product</span>
                </button>
              )}
            </div>
            {mode !== "Purchase" &&
              search.trim().length > 0 &&
              !filteredProducts.some(
                (p) =>
                  p.name.toLowerCase() === search.trim().toLowerCase() ||
                  productDisplayName(p).toLowerCase() ===
                    search.trim().toLowerCase(),
              ) && (
                <button
                  type="button"
                  className="inline-create-prod-row"
                  onClick={() => {
                    setQuickProdName(search.trim());
                    setQuickProdVariant("");
                    setQuickProdCost("");
                    setQuickProdPrice("");
                    setQuickProdStock("");
                    setQuickProdErr("");
                    setQuickProdOpen(true);
                  }}
                >
                  <Plus size={15} style={{ flexShrink: 0 }} />
                  <span>Create &ldquo;{search.trim()}&rdquo; as new product</span>
                </button>
              )}
            <HierarchicalVariantPicker
              allProducts={products}
              filteredProducts={filteredProducts}
              currency={book.profile.currency}
              isPurchase={mode === "Purchase"}
              onAddVariant={addLine}
              extraActions={
                mode === "Purchase" && !filteredProducts.length ? (
                  <span className="muted">
                    Use &quot;New raw material / item&quot; above or direct amount.
                  </span>
                ) : undefined
              }
            />

            {quickProdOpen && mode !== "Purchase" && (
              <div
                className="tour-backdrop"
                style={{ zIndex: 90 }}
                onMouseDown={(e) => {
                  if (e.target === e.currentTarget) setQuickProdOpen(false);
                }}
              >
                <div
                  className="tour-card"
                  role="dialog"
                  aria-modal="true"
                  aria-label="Quick add product"
                  style={{ maxWidth: 440 }}
                >
                  <div className="between">
                    <div>
                      <h3 style={{ margin: 0, fontSize: 17 }}>New product</h3>
                      <small className="muted">
                        Saved to Stock and added straight to this {txKind.toLowerCase()}
                      </small>
                    </div>
                  </div>
                  <div className="form-grid">
                    <label className="field full">
                      Product name
                      <input
                        value={quickProdName}
                        onChange={(e) => setQuickProdName(e.target.value)}
                        placeholder="e.g. Classic Item"
                        autoFocus
                      />
                    </label>
                    <label className="field">
                      Variant (optional)
                      <input
                        value={quickProdVariant}
                        onChange={(e) => setQuickProdVariant(e.target.value)}
                        placeholder="Enter variant name"
                      />
                    </label>
                    <label className="field">
                      Current stock (optional)
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={quickProdStock}
                        onChange={(e) => setQuickProdStock(e.target.value)}
                        placeholder="Leave blank if untracked"
                      />
                    </label>
                    <label className="field">
                      Purchase cost ({ccy})
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={quickProdCost}
                        onChange={(e) => setQuickProdCost(e.target.value)}
                        placeholder="0.00"
                      />
                    </label>
                    <label className="field">
                      Selling price ({ccy})
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={quickProdPrice}
                        onChange={(e) => setQuickProdPrice(e.target.value)}
                        placeholder="0.00"
                      />
                    </label>
                  </div>
                  {quickProdErr && (
                    <p className="alert-banner" style={{ margin: 0 }}>
                      {quickProdErr}
                    </p>
                  )}
                  <div className="between" style={{ gap: 8 }}>
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      onClick={() => setQuickProdOpen(false)}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      disabled={quickProdBusy}
                      onClick={async () => {
                        if (!quickProdName.trim()) {
                          setQuickProdErr("Enter a product name");
                          return;
                        }
                        if (!quickProdPrice.trim() || toMinor(quickProdPrice) <= 0) {
                          setQuickProdErr("Enter selling price");
                          return;
                        }
                        setQuickProdBusy(true);
                        setQuickProdErr("");
                        try {
                          const hasStock = quickProdStock.trim() !== "";
                          const created = await onSaveProduct({
                            name: quickProdName.trim(),
                            variant: quickProdVariant.trim() || undefined,
                            sku: "",
                            category: "General",
                            unit: "pcs",
                            costMinor: toMinor(quickProdCost || "0"),
                            priceMinor: toMinor(quickProdPrice),
                            taxRate: 0,
                            stock: hasStock ? Number(quickProdStock) || 0 : 0,
                            minStock: 0,
                            trackStock: hasStock,
                          });
                          if (created) addLine(created);
                          setSearch("");
                          setQuickProdOpen(false);
                        } catch (ex) {
                          setQuickProdErr((ex as Error).message);
                        } finally {
                          setQuickProdBusy(false);
                        }
                      }}
                    >
                      {quickProdBusy ? "Saving…" : "Save & add to sale"}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
          </div>

          <div className={mode === "Sale" || mode === "Order" ? "sale-ws-right stack" : "stack"}>
          {(mode === "Sale" || mode === "Order") && (
            <div className="between" style={{ gap: 8 }}>
              <strong style={{ fontSize: 13.5 }}>
                Cart · {lines.length} {lines.length === 1 ? "item" : "items"}
              </strong>
              <span className="badge accent" style={{ fontSize: 11, fontVariantNumeric: "tabular-nums" }}>
                {formatMoney(liveTotalMinor, ccy)}
              </span>
            </div>
          )}
          <div className={mode === "Sale" || mode === "Order" ? "sale-ws-cart-items stack" : "stack"}>
          {(mode === "Sale" || mode === "Order") && lines.length === 0 && (
            <div
              className="surface"
              style={{
                padding: "16px 14px",
                borderRadius: 14,
                borderStyle: "dashed",
                textAlign: "center",
              }}
            >
              <p className="muted" style={{ margin: 0, fontSize: 13 }}>
                Search and select products on the left to add them to this sale.
              </p>
            </div>
          )}

          {lines.map((l, i) => {
            const lineTotalMinor = Math.max(
              0,
              Math.round(l.qty * l.unitPriceMinor) - l.discountMinor,
            );
            const stepQty = (delta: number) => {
              const next = Math.max(1, Number((l.qty + delta).toFixed(3)));
              setLines(
                lines.map((x, j) => (j === i ? { ...x, qty: next } : x)),
              );
            };
            return (
              <div className="line-card" key={l.productId}>
                <div className="between">
                  <strong style={{ fontSize: 13.5 }}>{l.productName}</strong>
                  <div className="strip">
                    <strong style={{ fontSize: 13.5 }}>
                      {formatMoney(lineTotalMinor, ccy)}
                    </strong>
                    <button
                      type="button"
                      className="btn btn-icon btn-ghost"
                      aria-label="Remove item"
                      onClick={() => setLines(lines.filter((_, j) => j !== i))}
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>

                <div className="line-controls">
                  <div className="field">
                    <span>Qty</span>
                    <div className="qty-stepper">
                      <button
                        type="button"
                        aria-label={`Decrease ${l.productName} quantity`}
                        disabled={l.qty <= 1}
                        onClick={() => stepQty(-1)}
                      >
                        <Minus size={15} />
                      </button>
                      <input
                        type="number"
                        aria-label={`${l.productName} quantity`}
                        inputMode="decimal"
                        min="0.001"
                        step="any"
                        value={l.qty || ""}
                        onChange={(e) =>
                          setLines(
                            lines.map((x, j) =>
                              j === i
                                ? { ...x, qty: Number(e.target.value) || 0 }
                                : x,
                            ),
                          )
                        }
                      />
                      <button
                        type="button"
                        aria-label={`Increase ${l.productName} quantity`}
                        onClick={() => stepQty(1)}
                      >
                        <Plus size={15} />
                      </button>
                    </div>
                  </div>

                  <label className="field">
                    {mode === "Purchase" ? `Rate (${ccy})` : `Price (${ccy})`}
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      placeholder="0.00"
                      value={l.unitPriceMinor ? String(l.unitPriceMinor / 100) : ""}
                      onChange={(e) =>
                        setLines(
                          lines.map((x, j) =>
                            j === i
                              ? { ...x, unitPriceMinor: toMinor(e.target.value) }
                              : x,
                          ),
                        )
                      }
                    />
                  </label>
                  {mode === "Purchase" && (
                    <label className="field">
                      Amount ({ccy})
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        placeholder="0.00"
                        aria-label={`${l.productName} amount`}
                        value={
                          amountDrafts[l.productId] ??
                          (l.qty * l.unitPriceMinor
                            ? String(Math.round(l.qty * l.unitPriceMinor) / 100)
                            : "")
                        }
                        onFocus={(e) =>
                          setAmountDrafts((d) => ({
                            ...d,
                            [l.productId]: e.target.value,
                          }))
                        }
                        onBlur={() =>
                          setAmountDrafts((d) => {
                            const next = { ...d };
                            delete next[l.productId];
                            return next;
                          })
                        }
                        onChange={(e) => {
                          const raw = e.target.value;
                          setAmountDrafts((d) => ({ ...d, [l.productId]: raw }));
                          const totalM = toMinor(raw || "0");
                          const qty = Math.max(0.001, l.qty || 1);
                          setLines(
                            lines.map((x, j) =>
                              j === i
                                ? { ...x, unitPriceMinor: Math.round(totalM / qty) }
                                : x,
                            ),
                          );
                        }}
                      />
                    </label>
                  )}
                  <label className="field">
                    Discount (optional)
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      placeholder="0.00"
                      aria-label={`${l.productName} discount`}
                      value={l.discountMinor ? String(l.discountMinor / 100) : ""}
                      onChange={(e) =>
                        setLines(
                          lines.map((x, j) =>
                            j === i
                              ? {
                                  ...x,
                                  discountMinor: toMinor(e.target.value || "0"),
                                }
                              : x,
                          ),
                        )
                      }
                    />
                  </label>
                </div>
              </div>
            );
          })}
          </div>

          {mode !== "Purchase" && (
            <div
              className="surface stack"
              style={{ padding: 0, borderRadius: 16, gap: 0, overflow: "hidden" }}
            >
              <button
                type="button"
                className="between"
                aria-expanded={showShipping}
                onClick={() => setShowShipping((v) => !v)}
                style={{
                  width: "100%",
                  border: 0,
                  background: "transparent",
                  color: "inherit",
                  padding: "12px 14px",
                  textAlign: "left",
                  cursor: "pointer",
                  gap: 10,
                }}
              >
                <span style={{ display: "inline-flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <Plus size={15} style={{ color: "var(--accent)" }} />
                  <strong style={{ fontSize: 13 }}>Shipping &amp; Other cost</strong>
                  <small className="muted" style={{ fontSize: 11.5 }}>
                    {(() => {
                      const extra =
                        toMinor(shipping || "0") +
                        toMinor(courier || "0") +
                        toMinor(commission || "0") +
                        toMinor(packing || "0") +
                        toMinor(discount || "0");
                      return extra > 0 ? "Added" : "Optional";
                    })()}
                  </small>
                </span>
                {showShipping ? (
                  <ChevronUp size={16} style={{ color: "var(--ink-3)" }} />
                ) : (
                  <ChevronDown size={16} style={{ color: "var(--ink-3)" }} />
                )}
              </button>

              {showShipping && (
                <div
                  className="form-grid"
                  style={{
                    padding: "4px 14px 14px",
                    borderTop: "1px solid var(--line)",
                  }}
                >
                  <label className="field">
                    Shipping charged buyer
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={shipping}
                      onChange={(e) => setShipping(e.target.value)}
                    />
                  </label>
                  <label className="field">
                    Courier paid
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={courier}
                      onChange={(e) => setCourier(e.target.value)}
                    />
                  </label>
                  <label className="field">
                    Platform commission
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={commission}
                      onChange={(e) => setCommission(e.target.value)}
                    />
                  </label>
                  <label className="field">
                    Packaging cost
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={packing}
                      onChange={(e) => setPacking(e.target.value)}
                    />
                  </label>
                  <label className="field full">
                    Discount (optional)
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      placeholder="0.00"
                      value={discount}
                      onChange={(e) => setDiscount(e.target.value)}
                    />
                  </label>
                </div>
              )}
            </div>
          )}

          {(mode === "Purchase" || txKind === "Sale") && (
            <div className="form-grid">
              {mode === "Purchase" && (
                <label className="field">
                  Discount (optional)
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="0.00"
                    value={discount}
                    onChange={(e) => setDiscount(e.target.value)}
                  />
                </label>
              )}
              <label className="field">
                Account
                <select
                  value={account}
                  onChange={(e) => {
                    const next = e.target.value as Wallet;
                    setAccount(next);
                    try {
                      localStorage.setItem("folioLastAccount", next);
                    } catch {
                      // ignore
                    }
                  }}
                >
                  {WALLETS.map((w) => (
                    <option key={w}>{w}</option>
                  ))}
                </select>
              </label>
              <label className="field">
                Payment
                <select
                  value={paymentMode}
                  onChange={(e) =>
                    setPaymentMode(
                      e.target.value as "Paid" | "Partial" | "Credit",
                    )
                  }
                >
                  <option>Paid</option>
                  <option>Partial</option>
                  <option>Credit</option>
                </select>
              </label>
              {paymentMode === "Partial" && (
                <label className="field">
                  Paid now
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={paidInput}
                    onChange={(e) => setPaidInput(e.target.value)}
                  />
                </label>
              )}
            </div>
          )}

          <label className="field">
            Notes
            <input value={note} onChange={(e) => setNote(e.target.value)} />
          </label>

          <div
            className="between"
            style={{
              padding: "12px 14px",
              borderRadius: 14,
              background: "var(--bg)",
              border: "1px solid var(--line)",
            }}
          >
            {mode !== "Purchase" ? (
              <span className="muted">
                Est. profit{" "}
                <strong
                  style={{
                    color:
                      liveProfitMinor >= 0 ? "var(--green)" : "var(--red)",
                  }}
                >
                  {formatMoney(liveProfitMinor, ccy)}
                </strong>
              </span>
            ) : (
              <span className="muted">Purchase total</span>
            )}
            <strong style={{ fontSize: 17 }}>
              {formatMoney(liveTotalMinor, ccy)}
            </strong>
          </div>
          </div>
        </div>
      )}

      {err && (
        <p className="alert-banner" role="alert" style={{ margin: 0 }}>
          {err}
        </p>
      )}
      </div>

      <div className="composer-sticky-footer">
        <div>
          {((mode === "Product" && isEditingProduct && onDeleteProduct) ||
            ((mode === "Party" || mode === "Supplier") &&
              isEditingParty &&
              onDeleteParty)) &&
            (confirmRemove ? (
              <div className="strip">
                <button
                  type="button"
                  className="btn btn-sm btn-danger"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      if (mode === "Product" && editProduct && onDeleteProduct) {
                        await onDeleteProduct(editProduct.id);
                      } else if (editParty && onDeleteParty) {
                        await onDeleteParty(editParty.id);
                      }
                    } catch (err) {
                      setErr((err as Error).message);
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  Confirm move to Trash
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  onClick={() => setConfirmRemove(false)}
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="btn btn-sm btn-danger"
                onClick={() => setConfirmRemove(true)}
              >
                {mode === "Product" ? "Remove product" : "Remove account"}
              </button>
            ))}
        </div>
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {mode === "NewBusiness" || (mode === "Profile" && !book)
            ? "Create business"
            : mode === "Profile"
              ? "Save settings"
              : mode === "Product"
                ? isEditingProduct
                  ? "Update product"
                  : "Save product"
                : mode === "Party" || mode === "Supplier"
                  ? isEditingParty
                    ? "Update account"
                    : "Save account"
                  : mode === "Expense"
                    ? isEditingTx
                      ? "Update expense"
                      : "Save expense"
                    : mode === "Purchase"
                      ? isEditingTx
                        ? "Update purchase"
                        : "Save purchase"
                      : txKind === "Order"
                        ? isEditingTx
                          ? "Update order"
                          : "Save order"
                        : isEditingTx
                          ? "Update sale"
                          : "Save sale"}
        </button>
      </div>

      {purchaseProductPrompt && (
        <div
          className="tour-backdrop"
          style={{ zIndex: 120 }}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !busy) {
              setPurchaseProductPrompt(null);
            }
          }}
        >
          <section
            className="tour-card"
            role="dialog"
            aria-modal="true"
            aria-label="Add purchased item to Products"
            style={{ maxWidth: 400 }}
          >
            <div className="stack" style={{ gap: 6 }}>
              <h3 style={{ margin: 0, fontSize: 17 }}>
                Add &ldquo;{purchaseProductPrompt.itemName}&rdquo; to Products?
              </h3>
              <p className="muted" style={{ margin: 0, fontSize: 13.5, lineHeight: 1.45 }}>
                Choose <strong>Yes</strong> to track stock automatically ({purchaseProductPrompt.qty} pcs) and get low-stock alerts, or <strong>No</strong> to keep it only as a purchase / raw material.
              </p>
            </div>

            {!staffMode && (
              <div className="form-grid" style={{ gap: 10 }}>
                <label className="field">
                  Alert when stock reaches
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={purchaseProductPrompt.minStock}
                    onChange={(e) =>
                      setPurchaseProductPrompt((prev) =>
                        prev ? { ...prev, minStock: e.target.value } : prev,
                      )
                    }
                  />
                </label>
                <label className="field">
                  Selling price (optional)
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="0.00"
                    value={purchaseProductPrompt.sellingPrice}
                    onChange={(e) =>
                      setPurchaseProductPrompt((prev) =>
                        prev ? { ...prev, sellingPrice: e.target.value } : prev,
                      )
                    }
                  />
                </label>
              </div>
            )}

            <div className="between" style={{ gap: 8, flexWrap: "wrap" }}>
              <button
                type="button"
                className="btn"
                disabled={busy}
                onClick={async () => {
                  const pending = purchaseProductPrompt;
                  setPurchaseProductPrompt(null);
                  setBusy(true);
                  try {
                    await onSavePurchase({
                      date,
                      partyId: partyId || undefined,
                      supplierName: !partyId ? supplierName.trim() || undefined : undefined,
                      supplierKind: !partyId ? supplierKind : undefined,
                      supplierPhone: !partyId ? supplierPhone.trim() || undefined : undefined,
                      lines: [],
                      directAmountMinor: pending.amountMinor,
                      directItemName: pending.itemName,
                      directQty: pending.qty,
                      linkToStock: false,
                      discountMinor: toMinor(discount || "0"),
                      account,
                      paidMinor: pending.paidMinor,
                      note,
                    });
                  } catch (err) {
                    setErr((err as Error).message);
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                No, purchase only
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy}
                onClick={async () => {
                  const pending = purchaseProductPrompt;
                  setPurchaseProductPrompt(null);
                  setBusy(true);
                  try {
                    await onSavePurchase({
                      date,
                      partyId: partyId || undefined,
                      supplierName: !partyId ? supplierName.trim() || undefined : undefined,
                      supplierKind: !partyId ? supplierKind : undefined,
                      supplierPhone: !partyId ? supplierPhone.trim() || undefined : undefined,
                      lines: [],
                      directAmountMinor: pending.amountMinor,
                      directItemName: pending.itemName,
                      directQty: pending.qty,
                      linkToStock: true,
                      minStock: Number(pending.minStock) || 0,
                      sellingPriceMinor: pending.sellingPrice
                        ? toMinor(pending.sellingPrice)
                        : 0,
                      discountMinor: toMinor(discount || "0"),
                      account,
                      paidMinor: pending.paidMinor,
                      note,
                    });
                  } catch (err) {
                    setErr((err as Error).message);
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                Yes, add to Products
              </button>
            </div>
          </section>
        </div>
      )}
    </form>
  );
}
