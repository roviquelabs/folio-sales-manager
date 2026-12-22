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
  Building2,
  Home,
  Info,
  LifeBuoy,
  LogOut,
  Moon,
  Package,
  Plus,
  Search,
  Settings,
  ShoppingBag,
  Sparkles,
  Sun,
  Wallet as WalletIcon,
} from "lucide-react";
import {
  activeTrashItems,
  addOrUpdateProduct,
  addParty,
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
  restoreFromTrash,
  returnSale,
  settleSupplierAccount,
  settleTransaction,
  updateExpense,
  updateParty,
  updatePurchase,
  updateSaleOrOrder,
} from "./core/ledger.ts";
import { todayISO } from "./core/money.ts";
import type { LedgerBook, Party, Product, Transaction } from "./core/types.ts";
import {
  getSavedLang,
  I18nContext,
  isRtlLang,
  translate,
  type LangCode,
  type TranslationKey,
} from "./core/i18n.ts";
import { loadPinRecord, type PinRecord } from "./core/pin.ts";
import {
  listLocalBooks,
  saveAllLocalBooks,
  saveLocalBook,
} from "./storage/idb.ts";
import {
  googleConfigured,
  signInWithGoogle,
  syncAllFromDrive,
  syncBookNow,
  type DriveSession,
} from "./storage/drive.ts";
import { APP_NAME, DEFAULT_STORES } from "./core/appMeta.ts";
import { AppLoader, BrandWordmark, Sheet, SyncBadge } from "./components/UI.tsx";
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
const PurchasesPage = lazy(() =>
  import("./pages/PurchasesPage.tsx").then((m) => ({
    default: m.PurchasesPage,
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
  const [lang, setLangState] = useState<LangCode>(() => getSavedLang());
  const [toast, setToast] = useState("");
  const [connecting, setConnecting] = useState(false);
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
  const queuedBookRef = useRef<LedgerBook | null>(null);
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
  }, [activeEmail]);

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

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 2400);
    return () => clearTimeout(t);
  }, [toast]);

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

  const [fromDate, toDate] = useMemo(() => periodBounds(period), [period]);
  const summary = useMemo(
    () => (book ? computeSummary(book, fromDate, toDate) : null),
    [book, fromDate, toDate],
  );
  const trashCount = useMemo(
    () => (book ? activeTrashItems(book).length : 0),
    [book],
  );

  const searching = !!deferredQuery.trim();
  const filteredSearch = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    if (!q || !book) return [];
    return book.transactions.filter((t) =>
      `${t.number} ${t.partyName || ""} ${t.channel || ""} ${t.orderRef || ""} ${t.category || ""} ${t.note || ""}`
        .toLowerCase()
        .includes(q),
    );
  }, [book, deferredQuery]);

  const switchTab = useCallback((nextTab: Tab) => {
    setQuery("");
    setSearchLimit(40);
    startTransition(() => setTab(nextTab));
  }, []);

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

  async function pullAll(s: DriveSession, emailScope: string) {
    setSyncState("saving");
    setSyncLabel("Syncing Drive…");
    const local = await listLocalBooks(emailScope);
    const synced = await syncAllFromDrive(s.token, local);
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
    setSyncState("synced");
    setSyncLabel("Synced · Drive");
    setLastSyncedAt(new Date().toLocaleTimeString());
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

  async function pushBookImmediately(nextBook: LedgerBook) {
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
      const res = await syncBookNow(
        nextBook,
        session.token,
        undefined,
        fileIdsRef.current[nextBook.id],
      );
      fileIdsRef.current[nextBook.id] = res.fileId;
      if (res.direction === "pulled") {
        await saveLocalBook(res.book, session.user.email);
        setBooks((prev) =>
          (prev || []).map((b) => (b.id === res.book.id ? res.book : b)),
        );
      }
      setSyncState("synced");
      setSyncLabel("Synced · Drive");
      setLastSyncedAt(new Date().toLocaleTimeString());
    } catch (e) {
      const msg = (e as Error).message.toLowerCase();
      if (msg.includes("expired")) {
        setSession(undefined);
        setSyncState("warn");
        setSyncLabel("Reconnect Google");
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
    if (!session) return;
    const onResume = () => {
      if (document.visibilityState === "visible" && navigator.onLine) {
        void pullAll(session, session.user.email).catch(() => {});
      }
    };
    window.addEventListener("online", onResume);
    document.addEventListener("visibilitychange", onResume);
    return () => {
      window.removeEventListener("online", onResume);
      document.removeEventListener("visibilitychange", onResume);
    };
  }, [session]);

  async function commitBook(nextBook: LedgerBook) {
    setSignedOut(false);
    await saveLocalBook(nextBook, activeEmail);
    setBooks((prev) => {
      const list = prev || [];
      const exists = list.some((b) => b.id === nextBook.id);
      return exists
        ? list.map((b) => (b.id === nextBook.id ? nextBook : b))
        : [nextBook, ...list];
    });
    setActiveId(nextBook.id);
    localStorage.setItem("ledgerlyBookId", nextBook.id);
    setToast(session ? "Saved & syncing to Drive" : "Saved on device");
    void pushBookImmediately(nextBook);
  }

  async function restoreBooks(restored: LedgerBook[]) {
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
              setToast("PIN updated");
            }}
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
      : lastEmail
        ? "warn"
        : "offline";
  const displaySyncLabel = !isOnline
    ? "Offline"
    : session
      ? syncLabel
      : lastEmail
        ? "Reconnect Google"
        : "On device";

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

        <div className="stack" style={{ gap: 8 }}>
          <button
            type="button"
            className="account-chip"
            onClick={() => setTab("Settings")}
          >
            <span className="avatar">
              {session?.user.picture ? (
                <img src={session.user.picture} alt="" />
              ) : (
                avatarText
              )}
            </span>
            <span
              style={{
                display: "flex",
                flexDirection: "column",
                minWidth: 0,
              }}
            >
              <strong
                style={{
                  fontSize: 12.5,
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                }}
              >
                {session?.user.name || "Google Sync"}
              </strong>
              <small
                className="muted"
                style={{
                  fontSize: 11,
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                }}
              >
                {session?.user.email || lastEmail || "Local workspace"}
              </small>
            </span>
          </button>
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            style={{ justifyContent: "flex-start" }}
            onClick={signOut}
          >
            <LogOut size={15} />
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
            <Search size={15} style={{ color: "var(--ink-3)" }} />
            <input
              ref={searchInputRef}
              type="search"
              placeholder="Search sales, orders, refs… (Ctrl+K)"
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
              onClick={() => {
                if (!session && googleConfigured) {
                  void connectGoogle(lastEmail).catch((e) =>
                    setToast((e as Error).message),
                  );
                } else {
                  setTab("Settings");
                }
              }}
            />
            <button
              type="button"
              className="btn btn-icon btn-ghost"
              aria-label="Toggle theme"
              onClick={() => setDark(!dark)}
            >
              {dark ? <Sun size={17} /> : <Moon size={17} />}
            </button>
            <button
              type="button"
              className="btn btn-icon btn-ghost"
              aria-label="Log out"
              title="Log out"
              onClick={signOut}
            >
              <LogOut size={17} />
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              aria-label="New"
              onClick={() => {
                setEditingProduct(undefined);
                setComposer("Sale");
              }}
            >
              <Plus size={15} />
              <span className="desktop-only">New sale</span>
            </button>
          </div>
          {(isPending || displaySyncState === "saving" || connecting) && (
            <div className="top-progress" aria-hidden="true" />
          )}
        </header>

        <main className="page-wrap">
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

          {!session && lastEmail && googleConfigured && (
            <div className="info-banner">
              <span>
                Signed out of <strong>{lastEmail}</strong>. Reconnect to resume
                direct Drive sync.
              </span>
              <button
                type="button"
                className="btn btn-sm btn-accent"
                onClick={() =>
                  void connectGoogle(lastEmail).catch((e) =>
                    setToast((e as Error).message),
                  )
                }
              >
                Reconnect Google
              </button>
            </div>
          )}

          <div className="page-head">
            <div>
              <h1>
                {searching
                  ? "Search results"
                  : i18nValue.t(`tab.${tab}` as TranslationKey)}
              </h1>
              <p className="muted" style={{ margin: "4px 0 0" }}>
                {searching
                  ? `${filteredSearch.length} matching entries`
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
            <Suspense fallback={<PageSkeleton />}>
              {tab === "Home" ? (
                <HomePage
                  book={book}
                  summary={summary}
                  onOpenComposer={openComposer}
                  onSelectTx={setSelectedTx}
                  onNavigate={switchTab}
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
                    await commitBook(deleteTransaction(book, txId));
                    setToast("Moved to Trash (recoverable for 7 days)");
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
                />
              ) : tab === "Stock" ? (
                <StockPage
                  book={book}
                  trashCount={trashCount}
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
                    await commitBook(deleteProduct(book, productId));
                    setToast("Moved product to Trash (7 days)");
                  }}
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
                    await commitBook(deleteTransaction(book, txId));
                    setToast("Moved to Trash (recoverable for 7 days)");
                  }}
                  onSelectTx={setSelectedTx}
                />
              ) : tab === "Settings" ? (
                <SettingsPage
                  book={book}
                  books={books}
                  session={session}
                  trashCount={trashCount}
                  pinRecord={pinRecord}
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
                  onOpenTrash={() => setShowTrash(true)}
                  onPinUpdated={(next) => {
                    setPinRecord(next);
                    if (next) setPinUnlocked(true);
                    setToast(next ? "App Lock PIN saved" : "App Lock PIN removed");
                  }}
                  onLockNow={() => setPinUnlocked(false)}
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
                  onToast={setToast}
                />
              ) : (
                <AboutPage onOpenTour={() => setShowTour(true)} />
              )}
            </Suspense>
          )}
        </main>
      </div>

      <nav className="mobile-dock" aria-label="Mobile navigation">
        {TABS.map((t) => (
          <button
            key={t}
            type="button"
            aria-current={tab === t ? "page" : undefined}
            onClick={() => switchTab(t)}
          >
            <TabIcon tab={t} />
            <span>{i18nValue.t(`tab.${t}` as TranslationKey)}</span>
            {t === "Support" && hasUpdateAlert && (
              <span className="nav-dot mobile" aria-label="Update available" />
            )}
          </button>
        ))}
      </nav>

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
              book={composer === "NewBusiness" ? undefined : book}
              editProduct={editingProduct}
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
            onDeleteProduct={async (productId) => {
              await commitBook(deleteProduct(book, productId));
              setComposer(null);
              setEditingProduct(undefined);
              setToast("Moved product to Trash (7 days)");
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
            onReturnSale={async (txId) => {
              const next = returnSale(book, txId);
              await commitBook(next);
              setSelectedTx(next.transactions.find((t) => t.id === txId) || null);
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
              await commitBook(deleteTransaction(book, txId));
              setSelectedTx(null);
              setToast("Moved to Trash (recoverable for 7 days)");
            }}
            />
          </Suspense>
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
                await commitBook(permanentlyDeleteTrash(book, trashId));
              }}
              onEmptyTrash={async () => {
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
            onClose={() => {
              localStorage.setItem("folioTourSeen", "1");
              setShowTour(false);
            }}
          />
        </Suspense>
      )}

      {!showTour &&
        (manualInstallTarget ||
          (!installDismissed &&
            autoInstallTarget !== null &&
            !composer &&
            !selectedTx &&
            !showTrash)) && (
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

      {toast && (
        <output className="toast" role="status">
          {toast}
        </output>
      )}
    </div>
    </I18nContext.Provider>
  );
}
