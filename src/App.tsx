import {
  lazy,
  Suspense,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";
import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  ChevronRight,
  ChevronUp,
  Home,
  Info,
  LayoutGrid,
  LifeBuoy,
  LogOut,
  Moon,
  Package,
  Plus,
  Search,
  Settings,
  Shield,
  ShoppingBag,
  Sparkles,
  Sun,
  Trash2,
  Wallet as WalletIcon,
  X,
} from "lucide-react";
import {
  detectLowStockAlerts,
  formatLowStockSummary,
  type LowStockAlertItem,
} from "./core/lowStockAlerts.ts";
import {
  activeTrashItems,
  addOrUpdateProduct,
  addProductWithVariants,
  addParty,
  applyCustomerCredit,
  computeSummary,
  createBook,
  deleteParty,
  deleteProduct,
  deleteTransaction,
  emptyTrash,
  permanentlyDeleteTrash,
  purgeExpiredTrash,
  recordExpense,
  recordPurchase,
  recordSaleOrOrder,
  refundCustomerCredit,
  restoreFromTrash,
  returnSale,
  settleCustomerAccount,
  settleSupplierAccount,
  settleTransaction,
  updateExpense,
  updateParty,
  updatePurchase,
  updateSaleOrOrder,
} from "./core/ledger.ts";
import {
  isSetupChecklistDismissed,
  setSetupChecklistDismissed,
} from "./core/helpContent.ts";
import {
  popNavRoute,
  pushNavRoute,
  type NavRoute,
} from "./core/navHistory.ts";
import {
  PRIMARY_MOBILE_TABS,
  resolveSwipeDirection,
  shouldIgnoreSwipeTarget,
  stepPrimaryTab,
  type PrimaryMobileTab,
} from "./core/swipeNav.ts";
import { formatMoney, todayISO } from "./core/money.ts";
import { getOrCreateDeviceCode, resolveSyncConflict } from "./core/sync.ts";
import { resolveDockTabFromPoint } from "./core/receivables.ts";
import { isActionBlockedInStaffMode, loadStaffMode, persistStaffMode } from "./core/staffMode.ts";
import { archiveVariantSafely, isProductReferencedInHistory } from "./core/variants.ts";
import type { LedgerBook, Party, Product, Transaction } from "./core/types.ts";
import {
  getSavedLang,
  I18nContext,
  isRtlLang,
  translate,
  type LangCode,
  type TranslationKey,
} from "./core/i18n.ts";
import { loadPinRecord, persistPinRecord, type PinRecord } from "./core/pin.ts";
import {
  cancelActiveSubscription,
  deleteAccountOnServer,
  evaluateSubscription,
  loadOrStartSubscription,
  loadPendingDodoOrder,
  restorePurchase,
  syncAccountEntitlementDetailed,
  verifyDodoPaymentReturn,
  type PaidPlanId,
  type SubscriptionRecord,
} from "./core/subscription.ts";
import { encodeCompact } from "./storage/compact.ts";
import {
  listLocalBooks,
  saveAllLocalBooks,
  saveLocalBook,
} from "./storage/idb.ts";
import {
  checkDriveBackupExists,
  googleConfigured,
  restoreGoogleSessionWithRetry,
  signInWithGoogle,
  signOutGoogleServer,
  silentRefreshGoogleToken,
  syncAllFromDrive,
  syncBookNow,
  type DriveSession,
} from "./storage/drive.ts";
import { APP_NAME, DEFAULT_STORES } from "./core/appMeta.ts";
import {
  AppLoader,
  BrandWordmark,
  Sheet,
  SyncBadge,
  ToastStack,
  type ToastItem,
  type ToastKind,
} from "./components/UI.tsx";
import type { ComposerMode } from "./components/Composer.tsx";
import {
  checkForUpdates,
  detectInstallTarget,
  type InstallTarget,
  type UpdateCheckResult,
} from "./core/updates.ts";

const Composer = lazy(() =>
  import("./components/Composer.tsx").then((m) => ({ default: m.Composer })),
);
const TxDetail = lazy(() =>
  import("./components/TxDetail.tsx").then((m) => ({ default: m.TxDetail })),
);
const TrashSheet = lazy(() =>
  import("./components/TrashSheet.tsx").then((m) => ({ default: m.TrashSheet })),
);
const FeatureTourModal = lazy(() =>
  import("./components/FeatureTourModal.tsx").then((m) => ({
    default: m.FeatureTourModal,
  })),
);
const InstallPromptModal = lazy(() =>
  import("./components/InstallPromptModal.tsx").then((m) => ({
    default: m.InstallPromptModal,
  })),
);
const WelcomePage = lazy(() =>
  import("./pages/WelcomePage.tsx").then((m) => ({ default: m.WelcomePage })),
);
const SupportPage = lazy(() =>
  import("./pages/SupportPage.tsx").then((m) => ({ default: m.SupportPage })),
);
const AboutPage = lazy(() =>
  import("./pages/AboutPage.tsx").then((m) => ({ default: m.AboutPage })),
);
const PinLockScreen = lazy(() =>
  import("./components/PinLockScreen.tsx").then((m) => ({
    default: m.PinLockScreen,
  })),
);
const PaywallLockScreen = lazy(() =>
  import("./components/PaywallLockScreen.tsx").then((m) => ({
    default: m.PaywallLockScreen,
  })),
);
const SubscriptionModal = lazy(() =>
  import("./components/SubscriptionModal.tsx").then((m) => ({
    default: m.SubscriptionModal,
  })),
);
const AdminPortalPage = lazy(() =>
  import("./pages/AdminPortalPage.tsx").then((m) => ({
    default: m.AdminPortalPage,
  })),
);
const LegalPage = lazy(() =>
  import("./pages/LegalPage.tsx").then((m) => ({
    default: m.LegalPage,
  })),
);
const PurchasesPage = lazy(() =>
  import("./pages/PurchasesPage.tsx").then((m) => ({
    default: m.PurchasesPage,
  })),
);
const ReceivablesPage = lazy(() =>
  import("./pages/ReceivablesPage.tsx").then((m) => ({
    default: m.ReceivablesPage,
  })),
);
const HomePage = lazy(() =>
  import("./pages/WorkspacePages.tsx").then((m) => ({ default: m.HomePage })),
);
const SalesPage = lazy(() =>
  import("./pages/WorkspacePages.tsx").then((m) => ({ default: m.SalesPage })),
);
const StockPage = lazy(() =>
  import("./pages/WorkspacePages.tsx").then((m) => ({ default: m.StockPage })),
);
const MoneyPage = lazy(() =>
  import("./pages/WorkspacePages.tsx").then((m) => ({ default: m.MoneyPage })),
);
const SettingsPage = lazy(() =>
  import("./pages/WorkspacePages.tsx").then((m) => ({
    default: m.SettingsPage,
  })),
);

function PageSkeleton() {
  return (
    <div className="stack" style={{ gap: 16 }} aria-busy="true">
      <div className="surface" style={{ padding: "8px 0" }}>
        <AppLoader compact label="Loading view…" />
      </div>
      <div className="split-2">
        <div className="skeleton-card" style={{ height: 120 }} />
        <div className="skeleton-card" style={{ height: 120 }} />
      </div>
    </div>
  );
}

const TABS = [
  "Home",
  "Sales",
  "Purchases",
  "Stock",
  "Money",
  "Settings",
  "Support",
  "About",
] as const;
type Tab = (typeof TABS)[number];

const MOBILE_PRIMARY_TABS: readonly Tab[] = [
  "Home",
  "Sales",
  "Purchases",
  "Stock",
];
const MORE_TABS: readonly Tab[] = ["Money", "Settings", "Support", "About"];

const PERIODS = ["All time", "Today", "This week", "This month"] as const;
type Period = (typeof PERIODS)[number];

function periodBounds(period: Period): [string, string] {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  const d = now.getDate();
  if (period === "Today") {
    const t = todayISO(now);
    return [t, t];
  }
  if (period === "This week") {
    const start = new Date(y, m, d - ((now.getDay() + 6) % 7));
    return [todayISO(start), todayISO(now)];
  }
  if (period === "This month") {
    return [todayISO(new Date(y, m, 1)), todayISO(now)];
  }
  return ["0000", "9999"];
}

function TabIcon({ tab }: { tab: Tab }) {
  switch (tab) {
    case "Home":
      return <Home size={18} />;
    case "Sales":
      return <ShoppingBag size={18} />;
    case "Purchases":
      return <Building2 size={18} />;
    case "Stock":
      return <Package size={18} />;
    case "Money":
      return <WalletIcon size={18} />;
    case "Settings":
      return <Settings size={18} />;
    case "Support":
      return <LifeBuoy size={18} />;
    case "About":
      return <Info size={18} />;
  }
}

export function App() {
  const [session, setSession] = useState<DriveSession>();
  const [lastEmail, setLastEmail] = useState(
    () => localStorage.getItem("ledgerlyEmail") || "",
  );
  const [books, setBooks] = useState<LedgerBook[]>();
  const [loadErr, setLoadErr] = useState("");
  const [checklistDismissed, setChecklistDismissed] = useState(() =>
    isSetupChecklistDismissed(),
  );
  const [checklistShowWhenComplete, setChecklistShowWhenComplete] = useState(false);
  const [navHistory, setNavHistory] = useState<NavRoute[]>([]);
  const [fabOpen, setFabOpen] = useState(false);
  const seenLowStockRef = useRef<Set<string>>(new Set());
  const [lowStockAlert, setLowStockAlert] = useState<LowStockAlertItem[] | null>(null);
  const swipeStartRef = useRef<{ x: number; y: number; at: number } | null>(null);
  const [activeId, setActiveId] = useState(
    () => localStorage.getItem("ledgerlyBookId") || "",
  );
  const [tab, setTab] = useState<Tab>("Home");
  const [period, setPeriod] = useState<Period>("All time");
  const [query, setQuery] = useState("");
  const [dark, setDark] = useState(() => localStorage.theme === "dark");
  const [composer, setComposer] = useState<ComposerMode | null>(null);
  const [editingProduct, setEditingProduct] = useState<Product | undefined>();
  const [editingParty, setEditingParty] = useState<Party | undefined>();
  const [editingTx, setEditingTx] = useState<Transaction | undefined>();
  const [supplierPartyId, setSupplierPartyId] = useState<string | undefined>();
  const [selectedTx, setSelectedTx] = useState<Transaction | null>(null);
  const [showTrash, setShowTrash] = useState(false);
  const [showConflicts, setShowConflicts] = useState(false);
  const [staffMode, setStaffMode] = useState(() => loadStaffMode());

  function blockIfStaff(action: Parameters<typeof isActionBlockedInStaffMode>[1]): boolean {
    if (!isActionBlockedInStaffMode(staffMode, action)) return false;
    setToast("Locked in Staff mode. Ask the owner to unlock.");
    return true;
  }
  const [showMore, setShowMore] = useState(false);
  const [showReceivables, setShowReceivables] = useState(false);
  const [dockDragging, setDockDragging] = useState(false);
  const [dockHoverTab, setDockHoverTab] = useState<Tab | "More" | null>(null);
  const dockRef = useRef<HTMLElement | null>(null);
  const dockHoldTimerRef = useRef<number | null>(null);
  const dockDragActiveRef = useRef(false);
  const dockSuppressClickRef = useRef(false);
  const [showPlans, setShowPlans] = useState(false);
  const [showAdmin, setShowAdmin] = useState(() => {
    if (typeof window === "undefined") return false;
    return (
      /^\/admin\/?$/i.test(window.location.pathname) ||
      new URLSearchParams(window.location.search).get("admin") === "1"
    );
  });
  const [legalDoc, setLegalDoc] = useState<"privacy" | "terms" | null>(() => {
    if (typeof window === "undefined") return null;
    const p = window.location.pathname.toLowerCase();
    if (/^\/privacy(\.html)?\/?$/.test(p)) return "privacy";
    if (/^\/terms(\.html)?\/?$/.test(p)) return "terms";
    return null;
  });
  const [showTour, setShowTour] = useState(
    () => !localStorage.getItem("folioTourSeen"),
  );
  const autoInstallTarget = useMemo(() => detectInstallTarget(), []);
  const [installDismissed, setInstallDismissed] = useState(
    () => !!localStorage.getItem("folioInstallPromptDismissed"),
  );
  const [manualInstallTarget, setManualInstallTarget] =
    useState<InstallTarget>(null);
  const [pinRecord, setPinRecord] = useState<PinRecord | null>(() =>
    loadPinRecord(localStorage.getItem("ledgerlyEmail") || undefined),
  );
  const [pinUnlocked, setPinUnlocked] = useState(false);
  const [subRecord, setSubRecord] = useState<SubscriptionRecord>(() =>
    loadOrStartSubscription(localStorage.getItem("ledgerlyEmail") || undefined),
  );
  const [entitlementState, setEntitlementState] = useState<
    "idle" | "checking" | "verified" | "error"
  >("idle");
  const [entitlementError, setEntitlementError] = useState("");
  const [lang, setLangState] = useState<LangCode>(() => getSavedLang());
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toastSeqRef = useRef(0);
  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);
  const setToast = useCallback((message: string) => {
    const clean = message.trim();
    if (!clean) {
      setToasts([]);
      return;
    }
    const lower = clean.toLowerCase();
    const kind: ToastKind =
      /fail|error|could not|unable|blocked|expired|revoked/.test(lower)
        ? "error"
        : /locked|offline|paused|warning|skip/.test(lower)
          ? "warning"
          : /saved|restored|activated|deleted|synced|updated|copied|done/.test(lower)
            ? "success"
            : "info";
    const duration = kind === "error" ? 4500 : kind === "warning" ? 3600 : 2800;
    const id = ++toastSeqRef.current;
    setToasts((prev) => {
      if (prev.some((t) => t.message === clean)) return prev;
      return [...prev.slice(-3), { id, message: clean, kind }];
    });
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, duration);
  }, []);

  const toggleTheme = useCallback(
    (event?: React.MouseEvent<HTMLButtonElement>) => {
      const next = !dark;
      const reduced =
        typeof window !== "undefined" &&
        window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      const doc = document as Document & {
        startViewTransition?: (cb: () => void) => { ready: Promise<void> };
      };
      if (reduced || !doc.startViewTransition || !event) {
        setDark(next);
        return;
      }
      const x = event.clientX || window.innerWidth - 40;
      const y = event.clientY || 28;
      const endRadius = Math.hypot(
        Math.max(x, window.innerWidth - x),
        Math.max(y, window.innerHeight - y),
      );
      document.documentElement.style.setProperty("--theme-wipe-x", `${x}px`);
      document.documentElement.style.setProperty("--theme-wipe-y", `${y}px`);
      document.documentElement.style.setProperty("--theme-wipe-r", `${Math.ceil(endRadius)}px`);
      doc.startViewTransition(() => {
        setDark(next);
      });
    },
    [dark],
  );
  const [connecting, setConnecting] = useState(false);
  const [autoReconnecting, setAutoReconnecting] = useState(false);
  const [signedOut, setSignedOut] = useState(false);
  const [updateResult, setUpdateResult] = useState<UpdateCheckResult | null>(
    null,
  );
  const [checkingUpdates, setCheckingUpdates] = useState(false);
  const [swUpdateReg, setSwUpdateReg] =
    useState<ServiceWorkerRegistration | null>(null);
  const [dismissedVersion, setDismissedVersion] = useState(
    () => localStorage.getItem("ledgerlyDismissedVersion") || "",
  );

  const [syncState, setSyncState] = useState<
    "synced" | "saving" | "warn" | "error" | "offline"
  >("offline");
  const [syncLabel, setSyncLabel] = useState("On device");
  const [lastSyncedAt, setLastSyncedAt] = useState("");

  const fileIdsRef = useRef<Record<string, string>>({});
  const inFlightRef = useRef(false);
  const autoReconnectRef = useRef(false);
  const queuedBookRef = useRef<LedgerBook | null>(null);
  const debouncedPushRef = useRef<number | null>(null);
  const pendingOfflineSyncRef = useRef(
    typeof localStorage !== "undefined" &&
      localStorage.getItem("folioPendingDriveSync") === "1",
  );
  const lastPullAtRef = useRef(0);
  const syncErrorRef = useRef("");
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const [searchLimit, setSearchLimit] = useState(40);
  const [isPending, startTransition] = useTransition();
  const deferredQuery = useDeferredValue(query);
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== "undefined" ? navigator.onLine : true,
  );

  const activeEmail = session?.user.email || lastEmail || undefined;

  const setLang = useCallback((next: LangCode) => {
    setLangState(next);
    localStorage.setItem("folioLang", next);
  }, []);

  const i18nValue = useMemo(
    () => ({
      lang,
      setLang,
      t: (key: TranslationKey) => translate(lang, key),
    }),
    [lang, setLang],
  );

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = isRtlLang(lang) ? "rtl" : "ltr";
  }, [lang]);

  useEffect(() => {
    setPinRecord(loadPinRecord(activeEmail));
    const currentSub = loadOrStartSubscription(activeEmail);
    setSubRecord(currentSub);

    const params = new URLSearchParams(window.location.search);
    const dodoPaymentId = params.get("payment_id");
    const dodoPlanParam = params.get("dodo_plan");
    const dodoEmail = params.get("dodo_email") || undefined;
    const pending = loadPendingDodoOrder();
    const paymentToCheck = dodoPaymentId || pending?.paymentId;
    const planToCheck =
      dodoPlanParam === "1m" || dodoPlanParam === "1y"
        ? (dodoPlanParam as PaidPlanId)
        : pending?.plan;

    if (paymentToCheck && planToCheck) {
      void verifyDodoPaymentReturn({
        paymentId: paymentToCheck,
        plan: planToCheck,
        record: currentSub,
        email: activeEmail || dodoEmail || pending?.email,
      })
        .then((activated) => {
          if (activated) {
            setSubRecord(activated);
            setShowPlans(false);
            setToast("Subscription activated via Dodo Payments");
            if (dodoPaymentId) {
              const clean = new URL(window.location.href);
              clean.searchParams.delete("payment_id");
              clean.searchParams.delete("status");
              clean.searchParams.delete("dodo_plan");
              clean.searchParams.delete("dodo_email");
              window.history.replaceState({}, "", clean.toString());
            }
          }
        })
        .catch(() => {});
    }
  }, [activeEmail]);

  const runEntitlementSync = useCallback(async () => {
    if (!activeEmail || !session?.token) return;
    setEntitlementState("checking");
    setEntitlementError("");
    const currentSub = loadOrStartSubscription(activeEmail);
    const res = await syncAccountEntitlementDetailed({
      email: activeEmail,
      googleToken: session.token,
      name: session.user.name,
      record: currentSub,
      onRefreshToken: async () => {
        const refreshed = await silentRefreshGoogleToken(activeEmail);
        if (refreshed) {
          setSession((prev) => (prev ? { ...prev, token: refreshed } : prev));
        }
        return refreshed;
      },
    });
    if (res.ok) {
      setSubRecord(res.record);
      setEntitlementState("verified");
      setEntitlementError("");
    } else {
      setEntitlementState("error");
      setEntitlementError(res.error);
    }
  }, [activeEmail, session?.token, session?.user.name]);

  useEffect(() => {
    if (!activeEmail || !session?.token) return;
    void runEntitlementSync();
  }, [activeEmail, session?.token, runEntitlementSync]);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
    localStorage.theme = dark ? "dark" : "light";
  }, [dark]);

  useEffect(() => {
    let mounted = true;
    listLocalBooks(activeEmail)
      .then((list) => {
        if (!mounted) return;
        setBooks(list);
        if (list.length && !list.some((b) => b.id === activeId)) {
          setActiveId(list[0].id);
          localStorage.setItem("ledgerlyBookId", list[0].id);
        }
      })
      .catch((e) => {
        if (mounted) setLoadErr((e as Error).message || "Could not open local storage");
      });
    return () => {
      mounted = false;
    };
  }, [activeEmail]);

  async function runUpdateCheck(manual = false) {
    setCheckingUpdates(true);
    try {
      const res = await checkForUpdates();
      setUpdateResult(res);
      if (manual) {
        if (res.status === "update-available") {
          setToast(`Update v${res.latestVersion} available`);
        } else if (res.status === "up-to-date") {
          setToast("You are on the latest version");
        } else if (res.status === "offline") {
          setToast("Offline — update check skipped");
        }
      }
    } finally {
      setCheckingUpdates(false);
    }
  }

  function applySwUpdate() {
    if (swUpdateReg?.waiting) {
      swUpdateReg.waiting.postMessage({ type: "SKIP_WAITING" });
    }
    location.reload();
  }

  useEffect(() => {
    void runUpdateCheck(false);
    const onSwUpdate = (e: Event) => {
      const reg = (e as CustomEvent<ServiceWorkerRegistration>).detail;
      setSwUpdateReg(reg || null);
    };
    const onOnline = () => {
      setIsOnline(true);
      void runUpdateCheck(false);
      setToast("Back online");
    };
    const onOffline = () => {
      setIsOnline(false);
      setToast("Offline mode active — data saves locally");
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.altKey && e.key.toLowerCase() === "n") {
        e.preventDefault();
        setEditingProduct(undefined);
        setComposer("Sale");
      }
    };
    window.addEventListener("ledgerly-sw-update", onSwUpdate);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    window.addEventListener("keydown", onKeyDown);
    const timer = setInterval(() => void runUpdateCheck(false), 6 * 60 * 60 * 1000);

    // Idle-prefetch lazy tabs & modals so tab switches feel instant
    const idleTimer = setTimeout(() => {
      void import("./pages/WorkspacePages.tsx");
      void import("./pages/PurchasesPage.tsx");
      void import("./pages/SupportPage.tsx");
      void import("./pages/AboutPage.tsx");
      void import("./components/Composer.tsx");
      void import("./components/TxDetail.tsx");
    }, 1200);

    return () => {
      window.removeEventListener("ledgerly-sw-update", onSwUpdate);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("keydown", onKeyDown);
      clearInterval(timer);
      clearTimeout(idleTimer);
    };
  }, []);

  const book = useMemo(
    () => books?.find((b) => b.id === activeId) || books?.[0],
    [books, activeId],
  );

  // Keep local App Lock PIN mirrored with the Drive-synced hashed pinLock in the active book
  useEffect(() => {
    if (!book?.pinLockUpdatedAt) return;
    const remoteTs = Date.parse(book.pinLockUpdatedAt);
    const localTs = pinRecord?.updatedAt ? Date.parse(pinRecord.updatedAt) : 0;
    if (!Number.isFinite(remoteTs) || remoteTs <= localTs) return;
    const nextPin = book.pinLock || null;
    persistPinRecord(nextPin, activeEmail);
    setPinRecord(nextPin);
    if (nextPin && (!pinRecord || nextPin.hash !== pinRecord.hash)) {
      setPinUnlocked(false);
    }
  }, [book?.pinLock, book?.pinLockUpdatedAt, activeEmail, pinRecord]);

  const [fromDate, toDate] = useMemo(() => periodBounds(period), [period]);
  const summary = useMemo(
    () => (book ? computeSummary(book, fromDate, toDate) : null),
    [book, fromDate, toDate],
  );
  const trashCount = useMemo(
    () => (book ? activeTrashItems(book).length : 0),
    [book],
  );
  const subStatus = useMemo(() => evaluateSubscription(subRecord), [subRecord]);

  const exportAllEmergencyBackup = useCallback(async () => {
    if (!books?.length) return;
    const bytes = await encodeCompact(books, "");
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const blob = new Blob([copy], { type: "application/gzip" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `Folio-Backup-${todayISO()}.lgz`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }, [books]);

  const searching = !!deferredQuery.trim();
  const filteredSearch = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    if (!q || !book) return [];
    const partyById = new Map(book.parties.map((p) => [p.id, p]));
    return book.transactions.filter((t) => {
      const party = t.partyId ? partyById.get(t.partyId) : undefined;
      return `${t.number} ${t.partyName || ""} ${t.partyPhone || ""} ${party?.customerCode || ""} ${party?.phone || ""} ${t.channel || ""} ${t.orderRef || ""} ${t.category || ""} ${t.note || ""}`
        .toLowerCase()
        .includes(q);
    });
  }, [book, deferredQuery]);

  const currentRoute: NavRoute = showMore ? "More" : tab;

  const switchTab = useCallback((nextTab: Tab) => {
    setNavHistory((prev) => pushNavRoute(prev, currentRoute, nextTab));
    setQuery("");
    setSearchLimit(40);
    setShowMore(false);
    setShowReceivables(false);
    startTransition(() => setTab(nextTab));
  }, [currentRoute]);

  const openMorePage = useCallback(() => {
    setNavHistory((prev) => pushNavRoute(prev, currentRoute, "More"));
    setShowReceivables(false);
    setShowMore(true);
  }, [currentRoute]);

  const goBack = useCallback(() => {
    if (showReceivables) {
      setShowReceivables(false);
      return;
    }
    const { previous, stack } = popNavRoute(navHistory);
    setNavHistory(stack);
    if (previous === "More") {
      setShowMore(true);
    } else {
      setShowMore(false);
      startTransition(() => setTab(previous));
    }
  }, [navHistory, showReceivables]);

  const openComposer = useCallback(
    (mode: ComposerMode, defaultSupplierId?: string) => {
      setEditingProduct(undefined);
      setEditingParty(undefined);
      setEditingTx(undefined);
      setSupplierPartyId(defaultSupplierId);
      setComposer(mode);
    },
    [],
  );

  async function pullAll(s: DriveSession, emailScope: string, silent = false) {
    if (inFlightRef.current) return;
    if (!navigator.onLine) {
      setSyncState("warn");
      setSyncLabel("Offline · pending");
      return;
    }
    inFlightRef.current = true;
    if (!silent) {
      setSyncState("saving");
      setSyncLabel("Syncing Drive…");
    }
    try {
      const local = await listLocalBooks(emailScope);
      let activeToken = s.token;
      let synced;
      try {
        synced = await syncAllFromDrive(activeToken, local);
      } catch (err) {
        const msg = (err as Error).message.toLowerCase();
        if (msg.includes("expired")) {
          const refreshed = await silentRefreshGoogleToken(s.user.email);
          if (refreshed) {
            activeToken = refreshed;
            setSession({ ...s, token: refreshed });
            synced = await syncAllFromDrive(activeToken, local);
          } else {
            throw err;
          }
        } else {
          throw err;
        }
      }
      fileIdsRef.current = synced.fileIds;
      if (synced.books.length) {
        await saveAllLocalBooks(synced.books, emailScope);
      }
      setBooks(synced.books);
      if (synced.books.length) {
        setActiveId((prev) => {
          const next = synced.books.some((b) => b.id === prev)
            ? prev
            : synced.books[0].id;
          localStorage.setItem("ledgerlyBookId", next);
          return next;
        });
      }
      syncErrorRef.current = "";
      lastPullAtRef.current = Date.now();
      try {
        if (typeof BroadcastChannel !== "undefined") {
          const ch = new BroadcastChannel("folio-drive-sync");
          ch.postMessage({ type: "synced", at: lastPullAtRef.current, email: emailScope });
          ch.close();
        }
      } catch {
        // BroadcastChannel optional
      }
      setSyncState("synced");
      setSyncLabel("Synced · Drive");
      setLastSyncedAt(new Date().toLocaleTimeString());
    } catch (e) {
      const rawMsg = (e as Error).message || "Drive sync failed";
      syncErrorRef.current = rawMsg;
      if (rawMsg.toLowerCase().includes("expired")) {
        setSession(undefined);
        setSyncState("warn");
        setSyncLabel("Reconnect Google");
      } else {
        setSyncState("warn");
        setSyncLabel("Sync retry needed");
      }
    } finally {
      inFlightRef.current = false;
      const queued = queuedBookRef.current;
      queuedBookRef.current = null;
      if (queued) void pushBookImmediately(queued);
    }
  }

  async function connectGoogle(hint = "") {
    setConnecting(true);
    try {
      const s = await signInWithGoogle(hint);
      localStorage.setItem("ledgerlyEmail", s.user.email);
      setLastEmail(s.user.email);
      setSession(s);
      setSignedOut(false);
      await pullAll(s, s.user.email);
    } catch (e) {
      setSyncState("error");
      setSyncLabel("Sync error");
      throw e;
    } finally {
      setConnecting(false);
    }
  }

  async function pushBookImmediately(nextBook: LedgerBook, retryAttempt = 0) {
    if (!session) {
      if (lastEmail) {
        setSyncState("warn");
        setSyncLabel("Reconnect Google");
      }
      return;
    }
    if (!navigator.onLine) {
      setSyncState("warn");
      setSyncLabel("Offline · pending");
      return;
    }
    if (inFlightRef.current) {
      queuedBookRef.current = nextBook;
      return;
    }
    inFlightRef.current = true;
    setSyncState("saving");
    setSyncLabel("Saving to Drive…");
    try {
      let activeToken = session.token;
      let res;
      try {
        res = await syncBookNow(
          nextBook,
          activeToken,
          undefined,
          fileIdsRef.current[nextBook.id],
        );
      } catch (innerErr) {
        const innerMsg = (innerErr as Error).message.toLowerCase();
        if (innerMsg.includes("expired")) {
          const refreshed = await silentRefreshGoogleToken(session.user.email);
          if (refreshed) {
            activeToken = refreshed;
            setSession({ ...session, token: refreshed });
            res = await syncBookNow(
              nextBook,
              activeToken,
              undefined,
              fileIdsRef.current[nextBook.id],
            );
          } else {
            throw innerErr;
          }
        } else {
          throw innerErr;
        }
      }
      fileIdsRef.current[nextBook.id] = res.fileId;
      if (res.direction === "pulled" || res.direction === "merged") {
        await saveLocalBook(res.book, session.user.email);
        setBooks((prev) =>
          (prev || []).map((b) => (b.id === res.book.id ? res.book : b)),
        );
      }
      syncErrorRef.current = "";
      lastPullAtRef.current = Date.now();
      try {
        if (typeof BroadcastChannel !== "undefined") {
          const ch = new BroadcastChannel("folio-drive-sync");
          ch.postMessage({ type: "synced", at: lastPullAtRef.current, email: session.user.email });
          ch.close();
        }
      } catch {
        // BroadcastChannel optional
      }
      setSyncState("synced");
      setSyncLabel("Synced · Drive");
      setLastSyncedAt(new Date().toLocaleTimeString());
    } catch (e) {
      const rawMsg = (e as Error).message || "Drive sync failed";
      const msg = rawMsg.toLowerCase();
      syncErrorRef.current = rawMsg;
      if (msg.includes("expired")) {
        setSession(undefined);
        setSyncState("warn");
        setSyncLabel("Reconnect Google");
      } else if (retryAttempt < 1 && !msg.includes("newer version of folio")) {
        setSyncState("saving");
        setSyncLabel("Retrying sync…");
        setTimeout(() => {
          void pushBookImmediately(nextBook, retryAttempt + 1);
        }, 1500);
      } else {
        setSyncState("error");
        setSyncLabel("Sync paused");
      }
    } finally {
      inFlightRef.current = false;
      const queued = queuedBookRef.current;
      queuedBookRef.current = null;
      if (queued) void pushBookImmediately(queued);
    }
  }

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (showPlans) setShowPlans(false);
      else if (showConflicts) setShowConflicts(false);
      else if (showTrash) setShowTrash(false);
      else if (selectedTx) setSelectedTx(null);
      else if (composer) {
        setComposer(null);
        setEditingProduct(undefined);
        setEditingParty(undefined);
        setEditingTx(undefined);
      } else if (showReceivables) setShowReceivables(false);
      else if (showMore) setShowMore(false);
    };
    const onBackButton = (e: Event) => {
      if (
        showPlans ||
        showConflicts ||
        showTrash ||
        selectedTx ||
        composer ||
        showReceivables ||
        showMore ||
        showAdmin ||
        showTour
      ) {
        e.preventDefault();
        if (showPlans) setShowPlans(false);
        else if (showConflicts) setShowConflicts(false);
        else if (showTrash) setShowTrash(false);
        else if (selectedTx) setSelectedTx(null);
        else if (composer) {
          setComposer(null);
          setEditingProduct(undefined);
          setEditingParty(undefined);
          setEditingTx(undefined);
        } else if (showReceivables) setShowReceivables(false);
        else if (showMore) setShowMore(false);
        else if (showAdmin) setShowAdmin(false);
        else if (showTour) setShowTour(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    document.addEventListener("backbutton", onBackButton);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("backbutton", onBackButton);
    };
  }, [showPlans, showConflicts, showTrash, selectedTx, composer, showReceivables, showMore, showAdmin, showTour]);

  useEffect(() => {
    // Handle OAuth redirect callback status params cleanly without leaving them in the URL
    const params = new URLSearchParams(window.location.search);
    const authOk = params.get("auth_ok");
    const authError = params.get("auth_error");
    if (authOk || authError) {
      const clean = new URL(window.location.href);
      clean.searchParams.delete("auth_ok");
      clean.searchParams.delete("auth_error");
      window.history.replaceState({}, "", clean.toString());
      if (authError) {
        setToast(authError);
        setSyncState("warn");
        setSyncLabel("Reconnect");
      }
    }

    if (!googleConfigured || session || signedOut || !isOnline) return;
    if (!lastEmail && !authOk) return;
    if (autoReconnectRef.current) return;
    autoReconnectRef.current = true;
    let cancelled = false;
    setAutoReconnecting(true);
    void restoreGoogleSessionWithRetry()
      .then((res) => {
        if (cancelled) return;
        if (res.state === "ok") {
          setSession(res.session);
          localStorage.setItem("ledgerlyEmail", res.session.user.email);
          setLastEmail(res.session.user.email);
          void pullAll(res.session, res.session.user.email, true);
        } else if (res.state === "needs_auth") {
          setSyncState("warn");
          setSyncLabel("Reconnect");
        } else if (res.state === "unconfigured") {
          const missing = (res.missing || ["GOOGLE_CLIENT_SECRET"]).join(", ");
          setSyncState("warn");
          setSyncLabel(`Setup needed: ${missing}`);
        } else if (res.state === "transient") {
          // Retain last known session state on network/5xx — never force logout
          setSyncState("warn");
          setSyncLabel("Offline (will sync)");
        }
      })
      .finally(() => {
        if (!cancelled) setAutoReconnecting(false);
      });
    return () => {
      cancelled = true;
    };
  }, [lastEmail, session, signedOut, isOnline]);

  useEffect(() => {
    if (!session) return;
    let channel: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== "undefined") {
        channel = new BroadcastChannel("folio-drive-sync");
        channel.onmessage = (ev: MessageEvent) => {
          const data = ev.data as { type?: string; at?: number; email?: string } | null;
          if (
            data?.type === "synced" &&
            data.email === session.user.email &&
            typeof data.at === "number"
          ) {
            lastPullAtRef.current = Math.max(lastPullAtRef.current, data.at);
          }
        };
      }
    } catch {
      channel = null;
    }
    const onResume = () => {
      if (document.visibilityState !== "visible" || !navigator.onLine) return;
      if (Date.now() - lastPullAtRef.current < 30_000) return;
      void pullAll(session, session.user.email, true);
      void runEntitlementSync();
    };
    const autoSyncTimer = window.setInterval(() => {
      if (document.visibilityState !== "visible" || !navigator.onLine) return;
      if (inFlightRef.current) return;
      if (Date.now() - lastPullAtRef.current < 90_000) return;
      void pullAll(session, session.user.email, true);
    }, 2 * 60 * 1000);
    const refreshTimer = window.setInterval(() => {
      if (!navigator.onLine) return;
      void silentRefreshGoogleToken(session.user.email).then((refreshed) => {
        if (refreshed) {
          setSession((prev) => (prev ? { ...prev, token: refreshed } : prev));
        }
      });
    }, 45 * 60 * 1000);
    window.addEventListener("online", onResume);
    window.addEventListener("focus", onResume);
    document.addEventListener("visibilitychange", onResume);
    return () => {
      window.clearInterval(autoSyncTimer);
      window.clearInterval(refreshTimer);
      window.removeEventListener("online", onResume);
      window.removeEventListener("focus", onResume);
      document.removeEventListener("visibilitychange", onResume);
      channel?.close();
    };
  }, [session]);

  async function commitBook(rawNext: LedgerBook) {
    const nextBook = rawNext.deviceId
      ? rawNext
      : { ...rawNext, deviceId: getOrCreateDeviceCode() };
    setSignedOut(false);
    try {
      await saveLocalBook(nextBook, activeEmail);
    } catch {
      setToast("Could not save on this device. Check free storage and try again.");
      return;
    }
    setBooks((prev) => {
      const list = prev || [];
      const exists = list.some((b) => b.id === nextBook.id);
      return exists
        ? list.map((b) => (b.id === nextBook.id ? nextBook : b))
        : [nextBook, ...list];
    });
    setActiveId(nextBook.id);
    localStorage.setItem("ledgerlyBookId", nextBook.id);
    const prevProducts = books?.find((b) => b.id === nextBook.id)?.products || [];
    const { triggered, nextSeenKeys } = detectLowStockAlerts(
      prevProducts,
      nextBook.products,
      seenLowStockRef.current,
    );
    seenLowStockRef.current = nextSeenKeys;
    if (triggered.length > 0) {
      setLowStockAlert(triggered);
    }
    setToast(session ? "Saved · syncing…" : "Saved on device");
    if (!navigator.onLine) {
      pendingOfflineSyncRef.current = true;
      localStorage.setItem("folioPendingDriveSync", "1");
      setSyncState("offline");
      setSyncLabel("Offline (will sync)");
      return;
    }
    if (debouncedPushRef.current !== null) {
      window.clearTimeout(debouncedPushRef.current);
    }
    if (session) {
      setSyncState("saving");
      setSyncLabel("Saving");
    }
    debouncedPushRef.current = window.setTimeout(() => {
      debouncedPushRef.current = null;
      pendingOfflineSyncRef.current = false;
      localStorage.removeItem("folioPendingDriveSync");
      void pushBookImmediately(nextBook);
    }, 1200);
  }

  async function restoreBooks(restored: LedgerBook[]) {
    if (blockIfStaff("restore")) return;
    setSignedOut(false);
    await saveAllLocalBooks(restored, activeEmail);
    const updated = await listLocalBooks(activeEmail);
    setBooks(updated);
    setActiveId(restored[0].id);
    localStorage.setItem("ledgerlyBookId", restored[0].id);
    setToast(`Restored ${restored.length} business`);
    if (session) void pushBookImmediately(restored[0]);
  }

  function signOut() {
    const token = session?.token;
    if (token && typeof window !== "undefined") {
      const w = window as Window & {
        google?: {
          accounts?: {
            oauth2?: { revoke?: (t: string, cb?: () => void) => void };
          };
        };
      };
      try {
        w.google?.accounts?.oauth2?.revoke?.(token);
      } catch {
        // Ignore revoke errors on local sign-out
      }
    }
    void signOutGoogleServer();
    setSession(undefined);
    localStorage.removeItem("ledgerlyEmail");
    localStorage.removeItem("ledgerlyBookId");
    setLastEmail("");
    setActiveId("");
    setSyncState("offline");
    setSyncLabel("On device");
    setLastSyncedAt("");
    fileIdsRef.current = {};
    setSignedOut(true);
    setPinUnlocked(false);
    setTab("Home");
  }

  if (legalDoc) {
    return (
      <I18nContext.Provider value={i18nValue}>
        <Suspense fallback={<AppLoader label="Loading document…" />}>
          <LegalPage
            doc={legalDoc}
            onSwitch={(next) => {
              setLegalDoc(next);
              if (typeof window !== "undefined") {
                window.history.replaceState({}, "", `/${next}`);
              }
            }}
            onBack={() => {
              setLegalDoc(null);
              if (typeof window !== "undefined") {
                window.history.replaceState({}, "", "/");
              }
            }}
          />
        </Suspense>
      </I18nContext.Provider>
    );
  }

  if (showAdmin) {
    return (
      <I18nContext.Provider value={i18nValue}>
        <Suspense fallback={<AppLoader label="Opening Admin Portal…" />}>
          <AdminPortalPage
            signedInEmail={activeEmail}
            onBack={() => {
              setShowAdmin(false);
              if (
                typeof window !== "undefined" &&
                (/^\/admin\/?$/i.test(window.location.pathname) ||
                  new URLSearchParams(window.location.search).has("admin"))
              ) {
                window.history.replaceState({}, "", "/");
              }
            }}
            onToast={setToast}
          />
        </Suspense>
        <ToastStack toasts={toasts} onDismiss={dismissToast} />
      </I18nContext.Provider>
    );
  }

  if (loadErr) {
    return (
      <main className="welcome-stage">
        <section className="welcome-card">
          <p className="alert-banner" role="alert" style={{ margin: 0 }}>
            {loadErr}
          </p>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => location.reload()}
          >
            Reload {APP_NAME}
          </button>
        </section>
      </main>
    );
  }

  if (!books) {
    return <AppLoader label="Preparing workspace…" />;
  }

  if (signedOut || !book || !summary) {
    return (
      <I18nContext.Provider value={i18nValue}>
        <Suspense fallback={<AppLoader label="Opening Folio…" />}>
          <WelcomePage
            connectedEmail={session?.user.email}
            connecting={connecting}
            hasOfflineBooks={!session && books.length > 0}
            onConnectGoogle={() => connectGoogle()}
            onResumeOffline={() => setSignedOut(false)}
            onCreateBook={commitBook}
            onRestoreBooks={restoreBooks}
            onSwitchAccount={signOut}
            onPinConfigured={(rec) => {
              setPinRecord(rec);
              setPinUnlocked(true);
            }}
          />
        </Suspense>
      </I18nContext.Provider>
    );
  }

  if (pinRecord && !pinUnlocked) {
    return (
      <I18nContext.Provider value={i18nValue}>
        <Suspense
          fallback={<AppLoader label="Loading security lock…" />}
        >
          <PinLockScreen
            record={pinRecord}
            accountEmail={activeEmail}
            businessName={book.profile.name}
            onUnlocked={() => setPinUnlocked(true)}
            onPinUpdated={(next) => {
              setPinRecord(next);
              const nowIso = new Date().toISOString();
              persistPinRecord(next, activeEmail);
              void commitBook({
                ...book,
                pinLock: next,
                pinLockUpdatedAt: next.updatedAt || nowIso,
                rev: book.rev + 1,
                updatedAt: nowIso,
              });
              setToast("PIN updated");
            }}
            onSignOut={signOut}
          />
        </Suspense>
      </I18nContext.Provider>
    );
  }

  if (subStatus.state === "expired" || subStatus.state === "revoked") {
    return (
      <I18nContext.Provider value={i18nValue}>
        <Suspense fallback={<AppLoader label="Checking subscription…" />}>
          <PaywallLockScreen
            record={subRecord}
            status={subStatus}
            accountEmail={activeEmail}
            defaultPhone={book.profile.phone}
            businessName={book.profile.name}
            onActivated={(next) => {
              setSubRecord(next);
              setToast("Pro subscription activated");
            }}
            onRestoreSubscription={session ? runEntitlementSync : undefined}
            onExportBackup={exportAllEmergencyBackup}
            onSignOut={signOut}
          />
        </Suspense>
      </I18nContext.Provider>
    );
  }

  const displaySyncState = !isOnline
    ? "offline"
    : session
      ? syncState
      : autoReconnecting
        ? "saving"
        : lastEmail
          ? "warn"
          : "offline";
  const displaySyncLabel = !isOnline
    ? "Offline"
    : session
      ? syncLabel
      : autoReconnecting
        ? "Reconnecting…"
        : lastEmail
          ? "Reconnect Google"
          : "On device";
  const displaySyncMobileLabel = !isOnline
    ? "Offline"
    : session
      ? syncState === "saving"
        ? "Saving…"
        : syncState === "error"
          ? "Paused"
          : syncState === "warn"
            ? "Pending"
            : "Synced"
      : autoReconnecting
        ? "Connecting"
        : lastEmail
          ? "Reconnect"
          : "Local";

  const swUpdateReady = !!swUpdateReg;
  const hasRemoteUpdate = updateResult?.status === "update-available";
  const hasUpdateAlert = swUpdateReady || hasRemoteUpdate;
  const alertVersionKey = swUpdateReady
    ? "sw-ready"
    : updateResult?.latestVersion || "";
  const showUpdateBanner =
    hasUpdateAlert && !!alertVersionKey && dismissedVersion !== alertVersionKey;

  const avatarText = (
    session?.user.name ||
    lastEmail ||
    book.profile.name
  )
    .slice(0, 1)
    .toUpperCase();

  return (
    <I18nContext.Provider value={i18nValue}>
    <div className="shell">
      <aside className="sidebar">
          <div className="brand-lockup sidebar-brand">
            <BrandWordmark height={62} />
          </div>

        <nav className="sidebar-nav" aria-label="Primary navigation">
          {TABS.map((t) => (
            <button
              key={t}
              type="button"
              className="nav-btn"
              aria-current={tab === t ? "page" : undefined}
              onClick={() => switchTab(t)}
            >
              <TabIcon tab={t} />
              <span>{i18nValue.t(`tab.${t}` as TranslationKey)}</span>
              {t === "Support" && hasUpdateAlert && (
                <span className="nav-dot" aria-label="Update available" />
              )}
            </button>
          ))}
        </nav>

        <div className="stack" style={{ gap: 6 }}>
          <div className="account-card">
            <button
              type="button"
              className="account-card-head"
              onClick={() => setTab("Settings")}
            >
              <span className="avatar">
                {session?.user.picture ? (
                  <img src={session.user.picture} alt="" loading="lazy" decoding="async" />
                ) : (
                  avatarText
                )}
              </span>
              <span className="account-card-meta">
                <strong className="account-card-name">
                  {session?.user.name || "Google Sync"}
                </strong>
                <small className="account-card-email">
                  {session?.user.email || lastEmail || "Local workspace"}
                </small>
              </span>
            </button>
            <div className="account-card-plan">
              {entitlementState === "checking" ? (
                <span className="plan-pill">Checking plan…</span>
              ) : entitlementState === "error" ? (
                <>
                  <span
                    className="plan-pill is-error"
                    title={entitlementError || "Couldn't verify plan"}
                  >
                    {entitlementError || "Couldn't verify plan"}
                  </span>
                  <button
                    type="button"
                    className="plan-text-btn"
                    onClick={() => void runEntitlementSync()}
                  >
                    Retry
                  </button>
                </>
              ) : subStatus.state === "active-lifetime" ? (
                <span className="plan-pill is-owner">
                  {subRecord.isAdmin ? "Owner" : "Pro"}
                </span>
              ) : subStatus.state === "active-paid" ? (
                <>
                  <span className="plan-pill is-pro">Pro</span>
                  <button
                    type="button"
                    className="plan-text-btn"
                    onClick={() => setShowPlans(true)}
                  >
                    {subStatus.daysLeft}d left
                  </button>
                </>
              ) : (
                <>
                  <span className="plan-pill">{subStatus.daysLeft}d trial</span>
                  <button
                    type="button"
                    className="plan-text-btn"
                    onClick={() => setShowPlans(true)}
                  >
                    Upgrade
                  </button>
                </>
              )}
            </div>
          </div>
          {Boolean(subRecord.isAdmin) && (
            <button
              type="button"
              className="nav-btn"
              onClick={() => setShowAdmin(true)}
            >
              <Shield size={16} />
              <span>Admin Portal</span>
            </button>
          )}
          <button
            type="button"
            className="nav-btn"
            onClick={signOut}
          >
            <LogOut size={16} />
            <span>Log out</span>
          </button>
        </div>
      </aside>

      <div className="main-col">
        <header className="topbar">
          <div className="topbar-logo">
            <img
              src="/app-icon.png"
              alt="Folio - Sales Manager"
              className="topbar-logo-compact"
            />
            <BrandWordmark height={32} className="topbar-logo-full" />
          </div>

          <div className="topbar-crumb" aria-label="Current location">
            <span className="muted">Folio</span>
            <span className="crumb-sep" aria-hidden="true">/</span>
            <strong>{showMore ? "More" : tab}</strong>
          </div>

          <select
            className="book-select"
            aria-label="Business"
            value={book.id}
            onChange={(e) => {
              if (e.target.value === "__new__") {
                setComposer("NewBusiness");
              } else {
                setActiveId(e.target.value);
                localStorage.setItem("ledgerlyBookId", e.target.value);
              }
            }}
          >
            {books.map((b) => (
              <option key={b.id} value={b.id}>
                {b.profile.name}
              </option>
            ))}
            <option value="__new__">+ New business</option>
          </select>

          <label className="search-pill">
            <Search size={17} style={{ color: "var(--ink-3)", flexShrink: 0 }} />
            <input
              ref={searchInputRef}
              type="search"
              placeholder={
                tab === "Purchases"
                  ? "Search purchases, suppliers…"
                  : tab === "Stock"
                    ? "Search items, SKUs…"
                    : tab === "Money"
                      ? "Search expenses, parties…"
                      : tab === "Settings"
                        ? "Search settings…"
                        : "Search sales, orders, refs…"
              }
              aria-label="Search records"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setSearchLimit(40);
              }}
            />
          </label>

          <div className="topbar-actions">
            <SyncBadge
              state={displaySyncState}
              label={displaySyncLabel}
              mobileLabel={displaySyncMobileLabel}
              onClick={() => {
                if (!session && googleConfigured) {
                  void connectGoogle(lastEmail).catch((e) =>
                    setToast((e as Error).message),
                  );
                } else if (session && (syncState === "error" || syncState === "warn")) {
                  if (syncErrorRef.current) {
                    setToast(`${syncErrorRef.current} — retrying sync…`);
                  }
                  void pullAll(session, session.user.email);
                } else {
                  setTab("Settings");
                }
              }}
            />
            <button
              type="button"
              className="btn btn-icon btn-ghost"
              aria-label="Toggle theme"
              onClick={toggleTheme}
            >
              <span key={dark ? "sun" : "moon"} className="icon-swap">
                {dark ? <Sun size={19} /> : <Moon size={19} />}
              </span>
            </button>
            <button
              type="button"
              className="btn btn-icon btn-ghost topbar-logout"
              aria-label="Log out"
              title="Log out"
              onClick={signOut}
            >
              <LogOut size={18} />
            </button>
          </div>
          {(isPending || displaySyncState === "saving" || connecting) && (
            <div className="top-progress" aria-hidden="true" />
          )}
        </header>

        <main
          className="page-wrap"
          onTouchStart={(e) => {
            if (typeof window === "undefined" || window.innerWidth > 900) return;
            if (composer || selectedTx || showTrash || showConflicts || showPlans || showTour) {
              swipeStartRef.current = null;
              return;
            }
            if (e.touches.length !== 1 || shouldIgnoreSwipeTarget(e.target)) {
              swipeStartRef.current = null;
              return;
            }
            const t = e.touches[0];
            swipeStartRef.current = { x: t.clientX, y: t.clientY, at: Date.now() };
          }}
          onTouchCancel={() => {
            swipeStartRef.current = null;
          }}
          onTouchEnd={(e) => {
            const start = swipeStartRef.current;
            swipeStartRef.current = null;
            if (!start || !e.changedTouches.length) return;
            if (typeof window === "undefined" || window.innerWidth > 900) return;
            const t = e.changedTouches[0];
            const dir = resolveSwipeDirection({
              startX: start.x,
              startY: start.y,
              endX: t.clientX,
              endY: t.clientY,
              durationMs: Date.now() - start.at,
            });
            if (dir === 0) return;
            const current: PrimaryMobileTab = showMore
              ? "More"
              : (PRIMARY_MOBILE_TABS as readonly string[]).includes(tab)
                ? (tab as PrimaryMobileTab)
                : "Home";
            const next = stepPrimaryTab(current, dir);
            if (next === current) return;
            if (next === "More") {
              openMorePage();
            } else {
              setShowMore(false);
              startTransition(() => setTab(next));
            }
          }}
        >
          {showUpdateBanner && (
            <div className="info-banner" role="status">
              <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                <Sparkles size={15} />
                {swUpdateReady ? (
                  <span>New app update downloaded and ready to install.</span>
                ) : (
                  <span>
                    New version <strong>v{updateResult?.latestVersion}</strong> is
                    available.
                  </span>
                )}
              </span>
              <div className="strip">
                {swUpdateReady ? (
                  <button
                    type="button"
                    className="btn btn-sm btn-accent"
                    onClick={applySwUpdate}
                  >
                    Reload now
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn btn-sm btn-accent"
                    onClick={() => setTab("Support")}
                  >
                    View update
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  onClick={() => {
                    setDismissedVersion(alertVersionKey);
                    localStorage.setItem("ledgerlyDismissedVersion", alertVersionKey);
                  }}
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}

          {subStatus.state === "active-trial" &&
            entitlementState !== "checking" &&
            entitlementState !== "error" && (
            <button
              type="button"
              className={`trial-strip${subStatus.daysLeft <= 2 ? " is-soon" : ""}`}
              onClick={() => setShowPlans(true)}
            >
              <span className="trial-strip-label">
                <span className="trial-dot" aria-hidden="true" />
                Free trial ·{" "}
                <strong>
                  {subStatus.daysLeft}{" "}
                  {subStatus.daysLeft === 1 ? "day" : "days"} left
                </strong>
              </span>
              <span className="trial-strip-cta">Plans →</span>
            </button>
          )}

          {/* Connection status lives compactly in the top header SyncBadge to keep the dashboard calm and uncluttered. */}

          {!showMore && !showReceivables && (
          <div className={`page-head${tab === "Home" && !searching ? " page-head-home" : ""}`}>
            <div>
              <h1>
                {searching
                  ? "Search results"
                  : i18nValue.t(`tab.${tab}` as TranslationKey)}
              </h1>
              <p className="muted" style={{ margin: "4px 0 0" }}>
                {searching
                  ? `${filteredSearch.length} matching entries`
                  : tab === "Home"
                    ? period
                    : `${book.profile.name} · ${period}`}
              </p>
            </div>

            {!searching &&
              tab !== "Settings" &&
              tab !== "Stock" &&
              tab !== "Support" &&
              tab !== "About" && (
              <label className="field" style={{ width: 150 }}>
                Period
                <select
                  aria-label="Period"
                  value={period}
                  onChange={(e) => setPeriod(e.target.value as Period)}
                >
                  {PERIODS.map((p) => (
                    <option key={p}>{p}</option>
                  ))}
                </select>
              </label>
            )}
          </div>
          )}

          {searching ? (
            <section className="surface">
              {filteredSearch.length ? (
                <>
                  <div className="row-list">
                    {filteredSearch.slice(0, searchLimit).map((tx) => (
                      <button
                        key={tx.id}
                        type="button"
                        className="row-item"
                        onClick={() => setSelectedTx(tx)}
                      >
                        <span style={{ flex: 1 }}>
                          <strong>
                            {tx.number} · {tx.partyName || tx.category || tx.type}
                          </strong>
                          <div className="muted" style={{ fontSize: 12 }}>
                            {tx.date} {tx.channel || ""} {tx.orderRef || ""}
                          </div>
                        </span>
                        <strong>
                          {(tx.totalMinor / 100).toFixed(2)} {book.profile.currency}
                        </strong>
                      </button>
                    ))}
                  </div>
                  {filteredSearch.length > searchLimit && (
                    <div style={{ marginTop: 12, textAlign: "center" }}>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => setSearchLimit((n) => n + 40)}
                      >
                        Show more ({filteredSearch.length - searchLimit} remaining)
                      </button>
                    </div>
                  )}
                </>
              ) : (
                <p className="muted" style={{ margin: 0 }}>
                  No matching entries.
                </p>
              )}
            </section>
          ) : (
            <>
              {(book.syncConflicts?.length || 0) > 0 && (
                <section
                  className="surface between"
                  aria-label="Sync updates to review"
                  style={{
                    padding: "12px 14px",
                    borderRadius: 16,
                    gap: 10,
                    marginBottom: 14,
                    flexWrap: "wrap",
                    borderLeft: "3px solid var(--amber)",
                  }}
                >
                  <strong style={{ fontSize: 13.5 }}>
                    {book.syncConflicts!.length}{" "}
                    {book.syncConflicts!.length === 1
                      ? "sync update needs"
                      : "sync updates need"}{" "}
                    a quick check
                  </strong>
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    style={{ minHeight: 44 }}
                    onClick={() => setShowConflicts(true)}
                  >
                    Review
                  </button>
                </section>
              )}

              {((book.migrationReport &&
                (book.migrationReport.differences.length > 0 ||
                  book.migrationReport.unmatchedPayments.length > 0)) ||
                (book.costFlags?.length || 0) > 0) && (
                <section
                  className="surface stack"
                  aria-label="Data update summary"
                  style={{ padding: 14, borderRadius: 16, gap: 10, marginBottom: 14 }}
                >
                  <div className="between" style={{ flexWrap: "wrap", gap: 8 }}>
                    <strong style={{ fontSize: 13.5 }}>
                      Records updated for accurate cash &amp; stock tracking
                    </strong>
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      style={{ minHeight: 44 }}
                      onClick={() =>
                        void commitBook({
                          ...book,
                          rev: book.rev + 1,
                          updatedAt: new Date().toISOString(),
                          migrationReport: undefined,
                          costFlags: undefined,
                        })
                      }
                    >
                      Dismiss
                    </button>
                  </div>
                  {book.migrationReport &&
                    book.migrationReport.differences.length > 0 && (
                      <div className="stack" style={{ gap: 6, fontSize: 12.5 }}>
                        <span className="muted">Balance changes (before → after):</span>
                        {book.migrationReport.differences.map((d) => (
                          <div key={d.field} className="between" style={{ gap: 8, flexWrap: "wrap" }}>
                            <span>
                              <strong>{d.field}</strong>: {d.reason}
                            </span>
                            <span>
                              {formatMoney(d.beforeMinor, book.profile.currency)} →{" "}
                              <strong>
                                {formatMoney(d.afterMinor, book.profile.currency)}
                              </strong>
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  {book.migrationReport &&
                    book.migrationReport.unmatchedPayments.length > 0 && (
                      <div className="stack" style={{ gap: 6, fontSize: 12.5 }}>
                        <span className="muted">
                          Unmatched payments (still counted in cash — please review):
                        </span>
                        {book.migrationReport.unmatchedPayments.map((u) => (
                          <div key={u.paymentId} className="between" style={{ gap: 8, flexWrap: "wrap" }}>
                            <span>
                              <strong>{u.number}</strong> ({u.date}, {u.account})
                              {u.partyName ? ` · ${u.partyName}` : ""} — {u.reason}
                            </span>
                            <strong>{formatMoney(u.amountMinor, book.profile.currency)}</strong>
                          </div>
                        ))}
                      </div>
                    )}
                  {book.costFlags && book.costFlags.length > 0 && (
                    <div className="stack" style={{ gap: 6, fontSize: 12.5 }}>
                      <span className="muted">Items needing cost check:</span>
                      {book.costFlags.map((f) => (
                        <div key={`${f.productId}-${f.txId || "open"}`}>
                          <strong>{f.productName}</strong>: {f.reason}
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              )}
              <Suspense fallback={<PageSkeleton />}>
              <div key={showReceivables ? "Receivables" : showMore ? "More" : tab} className="page-transition">
              {!showMore &&
                navHistory[navHistory.length - 1] === "More" &&
                (tab === "Money" || tab === "Settings" || tab === "Support" || tab === "About") && (
                  <div style={{ marginBottom: 4 }}>
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      onClick={goBack}
                      style={{ display: "inline-flex", alignItems: "center", gap: 6, paddingLeft: 4 }}
                    >
                      <ArrowLeft size={16} aria-hidden="true" />
                      Back to More
                    </button>
                  </div>
                )}
              {showMore ? (
                <div className="stack" style={{ gap: 16, width: "100%", maxWidth: 760, margin: "0 auto" }}>
                  <h1 style={{ margin: 0, fontSize: 24, fontWeight: 700, letterSpacing: "-0.025em" }}>
                    More
                  </h1>

                  {/* Subscription Status Card at TOP of More */}
                  <section className="surface between" style={{ flexWrap: "wrap", gap: 12, padding: "14px 16px" }}>
                    <div className="stack" style={{ gap: 3, minWidth: 0 }}>
                      <div className="strip" style={{ gap: 8 }}>
                        {entitlementState === "checking" ? (
                          <span className="plan-pill">Checking plan…</span>
                        ) : entitlementState === "error" ? (
                          <span className="plan-pill is-error">Couldn&apos;t verify plan</span>
                        ) : subStatus.state === "active-lifetime" ? (
                          <span className="plan-pill is-owner">
                            {subRecord.isAdmin ? "Lifetime Free" : "Pro Lifetime"}
                          </span>
                        ) : (
                          <span className={`plan-pill${subStatus.state === "active-paid" ? " is-pro" : ""}`}>
                            {subStatus.state === "active-paid" ? "Pro" : "Free Trial"}
                          </span>
                        )}
                      </div>
                      <strong style={{ fontSize: 13.5 }}>
                        {entitlementState === "checking"
                          ? "Verifying subscription…"
                          : entitlementState === "error"
                            ? "Tap Retry to refresh plan status"
                            : subStatus.state === "active-lifetime"
                              ? "Lifetime Free Pro access · never expires"
                              : `${subStatus.daysLeft} day${subStatus.daysLeft === 1 ? "" : "s"} remaining`}
                      </strong>
                      {activeEmail && (
                        <small className="muted" style={{ fontSize: 12 }}>{activeEmail}</small>
                      )}
                    </div>
                    {entitlementState === "error" ? (
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => void runEntitlementSync()}
                      >
                        Retry
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => {
                          setShowMore(false);
                          setShowPlans(true);
                        }}
                      >
                        {subStatus.state === "active-trial" ? "Upgrade" : "Manage"}
                      </button>
                    )}
                  </section>

                  {/* Primary Navigation Group */}
                  <section className="surface" style={{ padding: 6 }}>
                    <div className="row-list">
                      {(
                        [
                          {
                            id: "Money" as const,
                            title: i18nValue.t("tab.Money"),
                            sub: "Accounts, expenses & transfers",
                          },
                          {
                            id: "Settings" as const,
                            title: i18nValue.t("tab.Settings"),
                            sub: "Business profile, payments, sync & security",
                          },
                          {
                            id: "Support" as const,
                            title: i18nValue.t("tab.Support"),
                            sub: "Help Centre & updates",
                          },
                          {
                            id: "About" as const,
                            title: i18nValue.t("tab.About"),
                            sub: "About Folio & studio profile",
                          },
                        ] as const
                      ).map((item) => {
                        const active = tab === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            className="row-item"
                            style={{ background: active ? "var(--accent-soft)" : undefined }}
                            onClick={() => {
                              setShowMore(false);
                              switchTab(item.id);
                            }}
                          >
                            <span
                              className="row-icon"
                              style={{
                                background: active ? "var(--accent)" : "var(--subtle)",
                                color: active ? "#ffffff" : "var(--ink)",
                              }}
                            >
                              <TabIcon tab={item.id} />
                            </span>
                            <span style={{ flex: 1, minWidth: 0 }}>
                              <strong style={{ fontSize: 14.5, display: "block" }}>{item.title}</strong>
                              <small className="muted" style={{ fontSize: 12.5 }}>{item.sub}</small>
                            </span>
                            {item.id === "Support" && hasUpdateAlert && (
                              <span className="badge warn">Update</span>
                            )}
                            <ChevronRight size={16} style={{ color: "var(--ink-3)", flexShrink: 0 }} />
                          </button>
                        );
                      })}
                    </div>
                  </section>

                  {/* Secondary / Utility List */}
                  <section className="surface" style={{ padding: 6 }}>
                    <div className="row-list">
                      {Boolean(subRecord.isAdmin) && (
                        <button
                          type="button"
                          className="row-item"
                          onClick={() => {
                            setShowMore(false);
                            setShowAdmin(true);
                          }}
                        >
                          <span className="row-icon"><Shield size={16} /></span>
                          <span style={{ flex: 1, textAlign: "left" }}>
                            <strong style={{ fontSize: 14 }}>Admin Portal</strong>
                          </span>
                          <ChevronRight size={16} style={{ color: "var(--ink-3)" }} />
                        </button>
                      )}
                      <button
                        type="button"
                        className="row-item"
                        onClick={() => {
                          setShowMore(false);
                          setShowTrash(true);
                        }}
                      >
                        <span className="row-icon"><Trash2 size={16} /></span>
                        <span style={{ flex: 1, textAlign: "left" }}>
                          <strong style={{ fontSize: 14 }}>
                            Trash{trashCount > 0 ? ` (${trashCount})` : ""}
                          </strong>
                        </span>
                        <ChevronRight size={16} style={{ color: "var(--ink-3)" }} />
                      </button>
                      <button
                        type="button"
                        className="row-item"
                        onClick={() => {
                          setShowMore(false);
                          setShowTour(true);
                        }}
                      >
                        <span className="row-icon"><Sparkles size={16} /></span>
                        <span style={{ flex: 1, textAlign: "left" }}>
                          <strong style={{ fontSize: 14 }}>Feature guide</strong>
                        </span>
                        <ChevronRight size={16} style={{ color: "var(--ink-3)" }} />
                      </button>
                      <button
                        type="button"
                        className="row-item"
                        onClick={() => {
                          setSetupChecklistDismissed(false);
                          setChecklistDismissed(false);
                          setChecklistShowWhenComplete(true);
                          setShowMore(false);
                          startTransition(() => setTab("Home"));
                        }}
                      >
                        <span className="row-icon"><Home size={16} /></span>
                        <span style={{ flex: 1, textAlign: "left" }}>
                          <strong style={{ fontSize: 14 }}>Setup checklist</strong>
                        </span>
                        <ChevronRight size={16} style={{ color: "var(--ink-3)" }} />
                      </button>
                    </div>
                  </section>

                  {/* Standalone Bottom Action */}
                  <button
                    type="button"
                    className="btn"
                    style={{
                      width: "100%",
                      justifyContent: "center",
                      color: "var(--red)",
                      minHeight: 44,
                    }}
                    onClick={() => {
                      setShowMore(false);
                      signOut();
                    }}
                  >
                    <LogOut size={16} />
                    Log out
                  </button>
                </div>
              ) : showReceivables ? (
                <ReceivablesPage
                  book={book}
                  onBack={() => setShowReceivables(false)}
                  onSelectTx={setSelectedTx}
                />
              ) : tab === "Home" ? (
                <HomePage
                  book={book}
                  summary={summary}
                  staffMode={staffMode}
                  hasDriveSession={Boolean(session)}
                  checklistDismissed={checklistDismissed}
                  checklistShowWhenComplete={checklistShowWhenComplete}
                  period={period}
                  periods={PERIODS}
                  onChangePeriod={(p) => setPeriod(p as Period)}
                  onDismissChecklist={() => {
                    setChecklistDismissed(true);
                    setChecklistShowWhenComplete(false);
                    setSetupChecklistDismissed(true);
                  }}
                  onOpenComposer={openComposer}
                  onSelectTx={setSelectedTx}
                  onNavigate={switchTab}
                  onOpenReceivables={() => setShowReceivables(true)}
                />
              ) : tab === "Sales" ? (
                <SalesPage
                  book={book}
                  rows={summary.periodTx}
                  trashCount={trashCount}
                  onOpenComposer={openComposer}
                  onOpenTrash={() => setShowTrash(true)}
                  onSelectTx={setSelectedTx}
                  onDeleteTx={async (txId) => {
                    if (blockIfStaff("delete-transaction")) return;
                    await commitBook(deleteTransaction(book, txId));
                    setToast("Moved to Trash (recoverable for 7 days)");
                  }}
                  onEditParty={(p) => {
                    setEditingProduct(undefined);
                    setEditingTx(undefined);
                    setEditingParty(p);
                    setComposer("Party");
                  }}
                  onDeleteParty={async (partyId) => {
                    await commitBook(deleteParty(book, partyId));
                    setToast("Moved customer to Trash (7 days)");
                  }}
                  onSettleCustomer={async (key, amountMinor, account, note) => {
                    await commitBook(
                      settleCustomerAccount(book, key, amountMinor, account, note),
                    );
                    setToast("Customer payment recorded");
                  }}
                  onRefundCredit={async (key, amountMinor, account, note) => {
                    await commitBook(
                      refundCustomerCredit(book, key, amountMinor, account, note),
                    );
                    setToast("Store credit refunded");
                  }}
                  onApplyCredit={async (key, txId, amountMinor) => {
                    await commitBook(
                      applyCustomerCredit(book, key, txId, amountMinor),
                    );
                    setToast("Store credit applied");
                  }}
                />
              ) : tab === "Purchases" ? (
                <PurchasesPage
                  book={book}
                  rows={summary.periodTx}
                  trashCount={trashCount}
                  onOpenComposer={openComposer}
                  onOpenTrash={() => setShowTrash(true)}
                  onSelectTx={setSelectedTx}
                  onDeleteTx={async (txId) => {
                    if (blockIfStaff("delete-transaction")) return;
                    await commitBook(deleteTransaction(book, txId));
                    setToast("Moved to Trash (recoverable for 7 days)");
                  }}
                  onEditParty={(p) => {
                    setEditingProduct(undefined);
                    setEditingTx(undefined);
                    setEditingParty(p);
                    setComposer("Supplier");
                  }}
                  onDeleteParty={async (partyId) => {
                    await commitBook(deleteParty(book, partyId));
                    setToast("Moved account to Trash (7 days)");
                  }}
                  onSettleSupplier={async (key, amountMinor, account, note) => {
                    await commitBook(
                      settleSupplierAccount(book, key, amountMinor, account, note),
                    );
                  }}
                  onSaveBook={commitBook}
                  staffMode={staffMode}
                />
              ) : tab === "Stock" ? (
                <StockPage
                  book={book}
                  trashCount={trashCount}
                  staffMode={staffMode}
                  onOpenComposer={openComposer}
                  onOpenTrash={() => setShowTrash(true)}
                  onEditProduct={(p) => {
                    setEditingProduct(p);
                    setComposer("Product");
                  }}
                  onAddVariant={(p) => {
                    setEditingProduct({
                      ...p,
                      id: "",
                      variant: "",
                      sku: "",
                      stock: 0,
                      minStock: 0,
                    });
                    setComposer("Product");
                  }}
                  onDeleteProduct={async (productId) => {
                    if (blockIfStaff("delete-product")) return;
                    await commitBook(deleteProduct(book, productId));
                    setToast("Moved product to Trash (7 days)");
                  }}
                  onSaveBook={commitBook}
                />
              ) : tab === "Money" ? (
                <MoneyPage
                  book={book}
                  summary={summary}
                  trashCount={trashCount}
                  onOpenComposer={openComposer}
                  onOpenTrash={() => setShowTrash(true)}
                  onEditParty={(p) => {
                    setEditingProduct(undefined);
                    setEditingTx(undefined);
                    setEditingParty(p);
                    setComposer("Party");
                  }}
                  onDeleteParty={async (partyId) => {
                    await commitBook(deleteParty(book, partyId));
                    setToast("Moved party to Trash (7 days)");
                  }}
                  onDeleteTx={async (txId) => {
                    if (blockIfStaff("delete-transaction")) return;
                    await commitBook(deleteTransaction(book, txId));
                    setToast("Moved to Trash (recoverable for 7 days)");
                  }}
                  onSelectTx={setSelectedTx}
                  onSaveBook={commitBook}
                  staffMode={staffMode}
                  onSaveClosing={async (closing) => {
                    await commitBook({
                      ...book,
                      rev: book.rev + 1,
                      updatedAt: new Date().toISOString(),
                      dailyClosings: [closing, ...(book.dailyClosings || [])],
                    });
                    setToast("Daily closing saved");
                  }}
                />
              ) : tab === "Settings" ? (
                <SettingsPage
                  book={book}
                  books={books}
                  session={session}
                  accountEmail={activeEmail}
                  trashCount={trashCount}
                  pinRecord={pinRecord}
                  subRecord={subRecord}
                  syncState={displaySyncState}
                  syncLabel={displaySyncLabel}
                  lastSyncedAt={lastSyncedAt}
                  onConnectGoogle={() => connectGoogle(lastEmail)}
                  onSyncNow={() =>
                    session
                      ? pullAll(session, session.user.email)
                      : connectGoogle(lastEmail)
                  }
                  onSignOut={signOut}
                  onRestoreBooks={restoreBooks}
                  onOpenComposer={openComposer}
                  onReopenChecklist={() => {
                    setSetupChecklistDismissed(false);
                    setChecklistDismissed(false);
                    setChecklistShowWhenComplete(true);
                    setToast("Setup checklist reopened on Home");
                    startTransition(() => setTab("Home"));
                  }}
                  onSaveBook={commitBook}
                  onOpenTrash={() => setShowTrash(true)}
                  onPinUpdated={(next) => {
                    setPinRecord(next);
                    if (next) setPinUnlocked(true);
                    const nowIso = new Date().toISOString();
                    persistPinRecord(next, activeEmail);
                    void commitBook({
                      ...book,
                      pinLock: next,
                      pinLockUpdatedAt: next?.updatedAt || nowIso,
                      rev: book.rev + 1,
                      updatedAt: nowIso,
                    });
                    setToast(next ? "App Lock PIN saved" : "App Lock PIN removed");
                  }}
                  onLockNow={() => setPinUnlocked(false)}
                  onOpenPlans={() => setShowPlans(true)}
                  onOpenAdmin={() => {
                    if (blockIfStaff("admin")) return;
                    setShowAdmin(true);
                  }}
                  onRestorePurchase={async () => {
                    if (!session?.token || !activeEmail) {
                      return {
                        status: "error",
                        message: "Sign in with Google first to restore your purchase.",
                      };
                    }
                    const res = await restorePurchase({
                      email: activeEmail,
                      googleToken: session.token,
                      name: session.user.name,
                      record: subRecord,
                      onRefreshToken: async () => {
                        const refreshed = await silentRefreshGoogleToken(activeEmail);
                        if (refreshed) {
                          setSession((prev) =>
                            prev ? { ...prev, token: refreshed } : prev,
                          );
                        }
                        return refreshed;
                      },
                    });
                    if (res.status === "restored" || res.status === "none") {
                      setSubRecord(res.record);
                      setEntitlementState("verified");
                      setEntitlementError("");
                    }
                    return { status: res.status, message: res.message };
                  }}
                  onCancelSubscription={async () => {
                    if (!session?.token) {
                      return {
                        ok: false,
                        error: "Sign in with Google first to cancel your subscription.",
                      };
                    }
                    const res = await cancelActiveSubscription({
                      googleToken: session.token,
                      record: subRecord,
                    });
                    if (res.ok) {
                      setSubRecord(res.record);
                      setToast("Subscription auto-renewal cancelled.");
                    }
                    return res;
                  }}
                  onCheckDriveBackup={
                    session
                      ? () => checkDriveBackupExists(session.token)
                      : undefined
                  }
                  onSaveBackupNow={
                    session
                      ? async () => {
                          await syncBookNow(
                            book,
                            session.token,
                            undefined,
                            fileIdsRef.current[book.id],
                          );
                        }
                      : undefined
                  }
                  onDeleteAccount={async (confirmation) => {
                    if (!session?.token) {
                      return {
                        ok: false,
                        error: "Sign in with Google first to delete your account.",
                      };
                    }
                    const res = await deleteAccountOnServer({
                      googleToken: session.token,
                      confirmation,
                    });
                    if (!res.ok) return res;
                    signOut();
                    setToast(
                      "Account deleted. Your Google Drive backup was preserved.",
                    );
                    return {
                      ok: true,
                      cancelledSubscription: res.cancelledSubscription,
                    };
                  }}
                  staffMode={staffMode}
                  onToggleStaffMode={(next) => {
                    setStaffMode(next);
                    persistStaffMode(next);
                    setToast(next ? "Staff mode turned on" : "Staff mode turned off");
                  }}
                />
              ) : tab === "Support" ? (
                <SupportPage
                  loggedInEmail={session?.user.email || lastEmail || undefined}
                  syncState={displaySyncState}
                  syncLabel={displaySyncLabel}
                  currency={book.profile.currency}
                  dark={dark}
                  updateResult={updateResult}
                  checkingUpdates={checkingUpdates}
                  swUpdateReady={swUpdateReady}
                  onCheckUpdates={() => runUpdateCheck(true)}
                  onApplySwUpdate={applySwUpdate}
                  onOpenIosInstall={() => setManualInstallTarget("ios")}
                  onOpenTour={() => setShowTour(true)}
                  onToast={setToast}
                />
              ) : (
                <AboutPage />
              )}
              </div>
            </Suspense>
            </>
          )}
        </main>
      </div>

      {!composer && !selectedTx && !showTrash && !showPlans && !showAdmin && (
        <>
          {fabOpen && (
            <div
              className="fab-scrim"
              aria-hidden="true"
              onClick={() => setFabOpen(false)}
            />
          )}
          <div className="fab-cluster" aria-label="Quick actions">
            {fabOpen && (
              <div className="fab-dial-menu" role="menu" aria-label="Create new record">
                <button
                  type="button"
                  role="menuitem"
                  className="fab-dial-item"
                  onClick={() => {
                    setFabOpen(false);
                    openComposer("Sale");
                  }}
                >
                  <ShoppingBag size={15} />
                  <span>New sale</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="fab-dial-item"
                  onClick={() => {
                    setFabOpen(false);
                    openComposer("Order");
                  }}
                >
                  <Sparkles size={15} />
                  <span>New order</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="fab-dial-item"
                  onClick={() => {
                    setFabOpen(false);
                    openComposer("Purchase");
                  }}
                >
                  <Building2 size={15} />
                  <span>New purchase</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="fab-dial-item"
                  onClick={() => {
                    setFabOpen(false);
                    openComposer("Product");
                  }}
                >
                  <Package size={15} />
                  <span>Add product</span>
                </button>
              </div>
            )}
            <button
              type="button"
              className="fab-dial-toggle"
              aria-label={fabOpen ? "Close quick actions" : "More quick actions"}
              aria-expanded={fabOpen}
              onClick={() => setFabOpen((v) => !v)}
            >
              {fabOpen ? <X size={16} /> : <ChevronUp size={16} />}
            </button>
            <button
              type="button"
              className="fab-primary"
              aria-label={
                tab === "Purchases"
                  ? "New purchase"
                  : tab === "Stock"
                    ? "Add product"
                    : "New sale"
              }
              title={
                tab === "Purchases"
                  ? "New purchase"
                  : tab === "Stock"
                    ? "Add product"
                    : "New sale"
              }
              onClick={() => {
                setFabOpen(false);
                if (tab === "Purchases") openComposer("Purchase");
                else if (tab === "Stock") openComposer("Product");
                else openComposer("Sale");
              }}
            >
              <Plus size={24} strokeWidth={2.4} />
            </button>
          </div>
        </>
      )}

      {lowStockAlert &&
        lowStockAlert.length > 0 &&
        !composer &&
        !selectedTx &&
        !showTrash &&
        !showPlans &&
        !showAdmin &&
        (() => {
          const summary = formatLowStockSummary(lowStockAlert);
          return (
            <div
              className={`low-stock-toast${summary.isOutOfStock ? " is-critical" : ""}`}
              role="status"
              aria-live="polite"
            >
              <AlertTriangle
                size={18}
                style={{
                  flexShrink: 0,
                  color: summary.isOutOfStock ? "var(--red)" : "var(--amber)",
                }}
                aria-hidden="true"
              />
              <div style={{ flex: 1, minWidth: 0 }}>
                <strong
                  style={{
                    display: "block",
                    fontSize: 13,
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                  }}
                >
                  {summary.title}
                </strong>
                <small
                  className="muted"
                  style={{
                    display: "block",
                    fontSize: 11.5,
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                  }}
                >
                  {summary.subtitle}
                </small>
              </div>
              <button
                type="button"
                className="btn btn-sm btn-accent"
                style={{ flexShrink: 0, minHeight: 34, padding: "0 10px" }}
                onClick={() => {
                  setLowStockAlert(null);
                  switchTab("Stock");
                }}
              >
                View Stock
              </button>
              <button
                type="button"
                className="btn btn-icon btn-ghost"
                aria-label="Dismiss low-stock alert"
                style={{ width: 32, height: 32, minWidth: 32, minHeight: 32, flexShrink: 0 }}
                onClick={() => setLowStockAlert(null)}
              >
                <X size={15} />
              </button>
            </div>
          );
        })()}

      <nav
        ref={dockRef}
        className={`mobile-dock${dockDragging ? " is-dock-dragging" : ""}`}
        aria-label="Mobile navigation"
        data-no-page-swipe="true"
        onPointerDown={(e) => {
          if (e.button !== 0 && e.pointerType === "mouse") return;
          const navEl = dockRef.current;
          if (!navEl) return;
          const startX = e.clientX;
          const startY = e.clientY;
          const pointerId = e.pointerId;
          dockDragActiveRef.current = false;
          if (dockHoldTimerRef.current !== null) {
            window.clearTimeout(dockHoldTimerRef.current);
          }
          dockHoldTimerRef.current = window.setTimeout(() => {
            dockDragActiveRef.current = true;
            setDockDragging(true);
            try {
              navEl.setPointerCapture(pointerId);
            } catch {
              // ignore pointer capture issues on older browsers
            }
            const items = Array.from(
              navEl.querySelectorAll<HTMLButtonElement>("button[data-dock-tab]"),
            ).map((btn) => {
              const r = btn.getBoundingClientRect();
              return {
                id: btn.dataset.dockTab as Tab | "More",
                left: r.left,
                right: r.right,
                top: r.top,
                bottom: r.bottom,
              };
            });
            setDockHoverTab(resolveDockTabFromPoint(startX, startY, items));
          }, 220);
        }}
        onPointerMove={(e) => {
          const navEl = dockRef.current;
          if (!navEl || !dockDragActiveRef.current) return;
          const items = Array.from(
            navEl.querySelectorAll<HTMLButtonElement>("button[data-dock-tab]"),
          ).map((btn) => {
            const r = btn.getBoundingClientRect();
            return {
              id: btn.dataset.dockTab as Tab | "More",
              left: r.left,
              right: r.right,
              top: r.top,
              bottom: r.bottom,
            };
          });
          setDockHoverTab(resolveDockTabFromPoint(e.clientX, e.clientY, items));
        }}
        onPointerUp={() => {
          if (dockHoldTimerRef.current !== null) {
            window.clearTimeout(dockHoldTimerRef.current);
            dockHoldTimerRef.current = null;
          }
          if (dockDragActiveRef.current) {
            const target = dockHoverTab;
            dockDragActiveRef.current = false;
            dockSuppressClickRef.current = true;
            setDockDragging(false);
            setDockHoverTab(null);
            window.setTimeout(() => {
              dockSuppressClickRef.current = false;
            }, 60);
            if (target === "More") {
              openMorePage();
            } else if (target) {
              switchTab(target);
            }
          }
        }}
        onPointerCancel={() => {
          if (dockHoldTimerRef.current !== null) {
            window.clearTimeout(dockHoldTimerRef.current);
            dockHoldTimerRef.current = null;
          }
          dockDragActiveRef.current = false;
          setDockDragging(false);
          setDockHoverTab(null);
        }}
      >
        {MOBILE_PRIMARY_TABS.map((t) => (
          <button
            key={t}
            type="button"
            data-dock-tab={t}
            className={dockHoverTab === t ? "is-drag-hover" : undefined}
            aria-current={tab === t && !showMore && !showReceivables ? "page" : undefined}
            onClick={() => {
              if (dockSuppressClickRef.current) return;
              switchTab(t);
            }}
          >
            <TabIcon tab={t} />
            <span>{i18nValue.t(`tab.${t}` as TranslationKey)}</span>
          </button>
        ))}
        <button
          type="button"
          data-dock-tab="More"
          className={dockHoverTab === "More" ? "is-drag-hover" : undefined}
          aria-current={showMore || MORE_TABS.includes(tab) ? "page" : undefined}
          aria-expanded={showMore}
          onClick={() => {
            if (dockSuppressClickRef.current) return;
            setShowReceivables(false);
            setShowMore((prev) => !prev);
          }}
        >
          <LayoutGrid size={18} />
          <span>More</span>
          {hasUpdateAlert && (
            <span className="nav-dot mobile" aria-label="Update available" />
          )}
        </button>
      </nav>
      {/* More is now a dedicated full-page view inside <main className="page-wrap"> */}

      {composer && (
        <Sheet
          title={
            composer === "NewBusiness"
              ? "New business"
              : composer === "Profile"
                ? "Business settings"
                : composer === "Supplier"
                  ? editingParty?.id
                    ? "Edit supplier account"
                    : "New Manufacturer / Wholesaler"
                  : composer === "Party"
                    ? editingParty?.id
                      ? "Edit customer / party"
                      : "New customer / party"
                    : composer === "Product"
                      ? editingProduct?.id
                        ? "Edit product"
                        : editingProduct
                          ? "New variant"
                          : "New product"
                      : editingTx?.id
                        ? `Edit ${editingTx.number}`
                        : `New ${composer.toLowerCase()}`
          }
          onClose={() => {
            setComposer(null);
            setEditingProduct(undefined);
            setEditingParty(undefined);
            setEditingTx(undefined);
            setSupplierPartyId(undefined);
          }}
        >
          <Suspense fallback={<AppLoader compact label="Opening form…" />}>
            <Composer
              mode={composer}
              staffMode={staffMode}
              book={composer === "NewBusiness" ? undefined : book}
              editProduct={editingProduct}
              onAddVariant={(p) => {
                setEditingProduct({
                  ...p,
                  id: "",
                  variant: "",
                  sku: "",
                  stock: 0,
                  minStock: 0,
                });
                setComposer("Product");
              }}
              editParty={editingParty}
              editTx={editingTx}
              defaultPartyId={supplierPartyId}
            onSaveSale={async (input) => {
              const next = input.id
                ? updateSaleOrOrder(book, { ...input, id: input.id })
                : recordSaleOrOrder(book, input);
              await commitBook(next);
              setComposer(null);
              setEditingTx(undefined);
              setSupplierPartyId(undefined);
            }}
            onSavePurchase={async (input) => {
              const next = input.id
                ? updatePurchase(book, { ...input, id: input.id })
                : recordPurchase(book, input);
              await commitBook(next);
              setComposer(null);
              setEditingTx(undefined);
              setSupplierPartyId(undefined);
            }}
            onSaveExpense={async (input) => {
              const next = input.id
                ? updateExpense(book, { ...input, id: input.id })
                : recordExpense(book, input);
              await commitBook(next);
              setComposer(null);
              setEditingTx(undefined);
            }}
            onSaveProduct={async (input) => {
              const next = addOrUpdateProduct(book, input);
              await commitBook(next);
              if (composer === "Product") {
                setComposer(null);
                setEditingProduct(undefined);
              }
              return next.products[0];
            }}
            onSaveProductVariants={async (input) => {
              const next = addProductWithVariants(book, input);
              await commitBook(next);
              setToast(`Saved ${input.variants.length} variants for ${input.name}`);
              setComposer(null);
              setEditingProduct(undefined);
            }}
            onDeleteProduct={async (productId) => {
              if (isProductReferencedInHistory(book, productId)) {
                await commitBook(archiveVariantSafely(book, productId));
                setToast("Archived variant (historical sales preserved)");
              } else {
                await commitBook(deleteProduct(book, productId));
                setToast("Moved product to Trash (7 days)");
              }
              setComposer(null);
              setEditingProduct(undefined);
            }}
            onSaveParty={async (input) => {
              const next = input.id
                ? updateParty(book, { ...input, id: input.id })
                : addParty(book, input);
              await commitBook(next);
              setComposer(null);
              setEditingParty(undefined);
            }}
            onDeleteParty={async (partyId) => {
              await commitBook(deleteParty(book, partyId));
              setComposer(null);
              setEditingParty(undefined);
              setToast("Moved account to Trash (7 days)");
            }}
            onSaveProfile={async (input) => {
              if (composer === "NewBusiness") {
                await commitBook(createBook(input));
              } else {
                await commitBook({
                  ...book,
                  rev: book.rev + 1,
                  updatedAt: new Date().toISOString(),
                  profile: {
                    ...book.profile,
                    ...input,
                    updatedAt: new Date().toISOString(),
                  },
                });
              }
              setComposer(null);
            }}
            />
          </Suspense>
        </Sheet>
      )}

      {selectedTx && (
        <Sheet title={selectedTx.number} onClose={() => setSelectedTx(null)}>
          <Suspense fallback={<AppLoader compact label="Loading invoice…" />}>
            <TxDetail
              profile={book.profile}
              staffMode={staffMode}
            parties={book.parties}
            tx={
              book.transactions.find((t) => t.id === selectedTx.id) || selectedTx
            }
            onSettle={async (txId, amountMinor, account) => {
              const next = settleTransaction(book, txId, amountMinor, account);
              await commitBook(next);
              setSelectedTx(next.transactions.find((t) => t.id === txId) || null);
            }}
            onConvertOrder={async (order) => {
              const next = recordSaleOrOrder(book, {
                type: "Sale",
                channel: order.channel || "In store",
                orderRef: order.orderRef,
                partyId: order.partyId,
                customerPhone: order.partyPhone,
                lines: order.lines,
                shippingChargedMinor: order.shippingChargedMinor,
                courierCostMinor: order.courierCostMinor,
                commissionMinor: order.commissionMinor,
                packagingCostMinor: order.packagingCostMinor,
                discountMinor: order.discountMinor,
                account: order.account,
                note: order.note,
                fromOrderId: order.id,
              });
              await commitBook(next);
              setSelectedTx(next.transactions[0]);
            }}
            onReturnSale={async (txId, options) => {
              const next = returnSale(book, txId, options);
              await commitBook(next);
              setSelectedTx(next.transactions.find((t) => t.id === txId) || null);
              if (options?.mode === "credit") {
                setToast("Returned & kept as customer store credit");
              } else {
                setToast("Returned & restocked");
              }
            }}
            onEditTx={(tx) => {
              setSelectedTx(null);
              setEditingProduct(undefined);
              setEditingParty(undefined);
              setEditingTx(tx);
              setComposer(
                tx.type === "Purchase"
                  ? "Purchase"
                  : tx.type === "Expense"
                    ? "Expense"
                    : tx.type === "Order"
                      ? "Order"
                      : "Sale",
              );
            }}
            onDeleteTx={async (txId) => {
              if (blockIfStaff("delete-transaction")) return;
              await commitBook(deleteTransaction(book, txId));
              setSelectedTx(null);
              setToast("Moved to Trash (recoverable for 7 days)");
            }}
            />
          </Suspense>
        </Sheet>
      )}

      {showConflicts && (book.syncConflicts?.length || 0) > 0 && (
        <Sheet
          title="Review sync updates"
          onClose={() => setShowConflicts(false)}
        >
          <div className="stack" style={{ gap: 12 }}>
            <p className="muted" style={{ margin: 0, fontSize: 13.5 }}>
              Both versions were kept safe. Choose what to keep for each item.
            </p>
            {book.syncConflicts!.map((c) => {
              const hasBoth = Boolean(c.localRecord && c.remoteRecord);
              const isRemoteOnly = !c.localRecord && Boolean(c.remoteRecord);
              const isLegacyDelete = c.kind === "legacy-delete";
              return (
                <div
                  key={c.id}
                  className="surface stack"
                  style={{ padding: 14, borderRadius: 16, gap: 10 }}
                >
                  <strong style={{ fontSize: 13.5 }}>{c.summary}</strong>
                  {(Boolean(c.localRecord) || Boolean(c.remoteRecord)) && (
                    <div
                      className="form-grid"
                      style={{ gap: 8, fontSize: 12.5 }}
                    >
                      {Boolean(c.localRecord) && (() => {
                        const rec = c.localRecord as Record<string, unknown>;
                        return (
                          <div
                            style={{
                              padding: "8px 10px",
                              borderRadius: 10,
                              background: "var(--bg)",
                              border: "1px solid var(--line)",
                            }}
                          >
                            <div className="muted" style={{ fontSize: 11, fontWeight: 600 }}>
                              This device
                            </div>
                            {c.entityType === "transaction" ? (
                              <div>
                                <strong>{String(rec.number || "")}</strong> ·{" "}
                                {String(rec.partyName || "Walk-in")}
                                <div className="muted">
                                  {String(rec.date || "")} ·{" "}
                                  {formatMoney(Number(rec.totalMinor || 0), book.profile.currency)}
                                </div>
                              </div>
                            ) : c.entityType === "product" ? (
                              <div>
                                <strong>{String(rec.name || "")}</strong>
                                <div className="muted">
                                  {formatMoney(Number(rec.priceMinor || 0), book.profile.currency)} · Stock {String(rec.stock ?? 0)}
                                </div>
                              </div>
                            ) : (
                              <div>
                                <strong>{String(rec.name || "")}</strong>
                                {rec.phone ? <div className="muted">{String(rec.phone)}</div> : null}
                              </div>
                            )}
                          </div>
                        );
                      })()}
                      {Boolean(c.remoteRecord) && (() => {
                        const rec = c.remoteRecord as Record<string, unknown>;
                        return (
                          <div
                            style={{
                              padding: "8px 10px",
                              borderRadius: 10,
                              background: "var(--bg)",
                              border: "1px solid var(--line)",
                            }}
                          >
                            <div className="muted" style={{ fontSize: 11, fontWeight: 600 }}>
                              Other device
                            </div>
                            {c.entityType === "transaction" ? (
                              <div>
                                <strong>{String(rec.number || "")}</strong> ·{" "}
                                {String(rec.partyName || "Walk-in")}
                                <div className="muted">
                                  {String(rec.date || "")} ·{" "}
                                  {formatMoney(Number(rec.totalMinor || 0), book.profile.currency)}
                                </div>
                              </div>
                            ) : c.entityType === "product" ? (
                              <div>
                                <strong>{String(rec.name || "")}</strong>
                                <div className="muted">
                                  {formatMoney(Number(rec.priceMinor || 0), book.profile.currency)} · Stock {String(rec.stock ?? 0)}
                                </div>
                              </div>
                            ) : (
                              <div>
                                <strong>{String(rec.name || "")}</strong>
                                {rec.phone ? <div className="muted">{String(rec.phone)}</div> : null}
                              </div>
                            )}
                          </div>
                        );
                      })()}
                    </div>
                  )}
                  <div className="strip">
                    {hasBoth ? (
                      <>
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          style={{ minHeight: 44 }}
                          onClick={() =>
                            void commitBook(
                              resolveSyncConflict(book, c.id, "local"),
                            )
                          }
                        >
                          Keep this device
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm"
                          style={{ minHeight: 44 }}
                          onClick={() =>
                            void commitBook(
                              resolveSyncConflict(book, c.id, "remote"),
                            )
                          }
                        >
                          Keep other device
                        </button>
                      </>
                    ) : isRemoteOnly ? (
                      <>
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          style={{ minHeight: 44 }}
                          onClick={() =>
                            void commitBook(
                              resolveSyncConflict(book, c.id, "remote"),
                            )
                          }
                        >
                          Keep entry
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-ghost"
                          style={{ minHeight: 44 }}
                          onClick={() =>
                            void commitBook(
                              resolveSyncConflict(book, c.id, "dismiss"),
                            )
                          }
                        >
                          Discard
                        </button>
                      </>
                    ) : isLegacyDelete ? (
                      <>
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          style={{ minHeight: 44 }}
                          onClick={() =>
                            void commitBook(
                              resolveSyncConflict(book, c.id, "local"),
                            )
                          }
                        >
                          Keep
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-danger"
                          style={{ minHeight: 44 }}
                          onClick={() =>
                            void commitBook(
                              resolveSyncConflict(book, c.id, "remote"),
                            )
                          }
                        >
                          Delete
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-sm btn-primary"
                        style={{ minHeight: 44 }}
                        onClick={() =>
                          void commitBook(
                            resolveSyncConflict(book, c.id, "dismiss"),
                          )
                        }
                      >
                        OK, got it
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </Sheet>
      )}

      {showTrash && (
        <Sheet title="Trash · 7-day recovery" onClose={() => setShowTrash(false)}>
          <Suspense fallback={<AppLoader compact label="Loading Trash…" />}>
            <TrashSheet
              book={purgeExpiredTrash(book)}
              onRestore={async (trashId) => {
                await commitBook(restoreFromTrash(book, trashId));
                setToast("Restored from Trash");
              }}
              onDeleteForever={async (trashId) => {
                if (blockIfStaff("delete-trash-item")) return;
                await commitBook(permanentlyDeleteTrash(book, trashId));
              }}
              onEmptyTrash={async () => {
                if (blockIfStaff("empty-trash")) return;
                await commitBook(emptyTrash(book));
                setToast("Trash emptied");
              }}
            />
          </Suspense>
        </Sheet>
      )}

      {showTour && (
        <Suspense fallback={null}>
          <FeatureTourModal
            trialDaysLeft={
              subStatus.state === "active-trial" ? subStatus.daysLeft : undefined
            }
            onOpenPlans={
              subStatus.state !== "active-lifetime"
                ? () => {
                    localStorage.setItem("folioTourSeen", "1");
                    setShowTour(false);
                    setShowPlans(true);
                  }
                : undefined
            }
            onClose={() => {
              localStorage.setItem("folioTourSeen", "1");
              setShowTour(false);
            }}
          />
        </Suspense>
      )}

      {showPlans && (
        <Suspense fallback={null}>
          <SubscriptionModal
            record={subRecord}
            status={subStatus}
            defaultEmail={activeEmail}
            defaultPhone={book.profile.phone}
            businessName={book.profile.name}
            onActivated={(next) => {
              setSubRecord(next);
              setToast("Subscription activated via Dodo Payments");
            }}
            onCancelSubscription={async () => {
              if (!session?.token) {
                return {
                  ok: false,
                  error: "Sign in with Google first to cancel your subscription.",
                };
              }
              const res = await cancelActiveSubscription({
                googleToken: session.token,
                record: subRecord,
              });
              if (res.ok) {
                setSubRecord(res.record);
                setToast("Subscription auto-renewal cancelled.");
              }
              return res;
            }}
            onClose={() => setShowPlans(false)}
          />
        </Suspense>
      )}

      {!showTour &&
        !showPlans &&
        (manualInstallTarget ||
          (!installDismissed &&
            autoInstallTarget !== null &&
            !composer &&
            !selectedTx &&
            !showTrash &&
            !showMore)) && (
          <Suspense fallback={null}>
            <InstallPromptModal
              target={manualInstallTarget || autoInstallTarget!}
              apkUrl={
                updateResult?.stores.androidApkUrl ||
                updateResult?.stores.githubReleaseUrl ||
                DEFAULT_STORES.githubReleaseUrl ||
                ""
              }
              onDismiss={(remember) => {
                if (manualInstallTarget) {
                  setManualInstallTarget(null);
                  return;
                }
                if (remember) {
                  localStorage.setItem("folioInstallPromptDismissed", "1");
                }
                setInstallDismissed(true);
              }}
            />
          </Suspense>
        )}

      <ToastStack toasts={toasts} onDismiss={dismissToast} />
    </div>
    </I18nContext.Provider>
  );
}
