import {
  APP_VERSION,
  DEFAULT_CHANGELOG,
  DEFAULT_STORES,
  GITHUB_REPO,
  UPDATE_FEED_URL,
  type ChangelogEntry,
  type StoreLinks,
} from "./appMeta.ts";

export type UpdateStatus =
  | "idle"
  | "checking"
  | "up-to-date"
  | "update-available"
  | "offline"
  | "error";

export type UpdateCheckResult = {
  status: UpdateStatus;
  currentVersion: string;
  latestVersion: string;
  releasedAt?: string;
  releaseNotes?: string;
  changelog: ChangelogEntry[];
  stores: StoreLinks;
  checkedAt: string;
  error?: string;
};

type RemoteVersionPayload = {
  version?: string;
  releasedAt?: string;
  notes?: string;
  changelog?: ChangelogEntry[];
  stores?: StoreLinks;
};

function normalizeParts(v: string): [number, number, number] {
  const cleaned = v.trim().replace(/^v/i, "").split("-")[0];
  const parts = cleaned.split(".").map((n) => Number.parseInt(n, 10));
  return [
    Number.isFinite(parts[0]) ? parts[0] : 0,
    Number.isFinite(parts[1]) ? parts[1] : 0,
    Number.isFinite(parts[2]) ? parts[2] : 0,
  ];
}

export function compareSemver(a: string, b: string): -1 | 0 | 1 {
  const pa = normalizeParts(a);
  const pb = normalizeParts(b);
  for (let i = 0; i < 3; i++) {
    if (pa[i] > pb[i]) return 1;
    if (pa[i] < pb[i]) return -1;
  }
  return 0;
}

export function isNewerVersion(latest: string, current = APP_VERSION): boolean {
  return compareSemver(latest, current) === 1;
}

export type InstallTarget = "ios" | "android" | null;

export function detectClientPlatform(): "android" | "ios" | "desktop" {
  if (typeof navigator === "undefined") return "desktop";
  const ua = navigator.userAgent || "";
  if (/android/i.test(ua)) return "android";
  if (/iphone|ipad|ipod/i.test(ua)) return "ios";
  return "desktop";
}

/**
 * Returns whether the current mobile web visitor should see the iOS Web App
 * guide or the Android APK download prompt. Suppressed inside standalone PWAs,
 * native Capacitor shells, and desktop browsers.
 */
export function detectInstallTarget(opts?: {
  userAgent?: string;
  isStandalone?: boolean;
  isNativeApp?: boolean;
  maxTouchPoints?: number;
}): InstallTarget {
  if (opts?.isStandalone || opts?.isNativeApp) return null;
  if (opts?.isStandalone === undefined && typeof window !== "undefined") {
    const nav = navigator as Navigator & { standalone?: boolean };
    const standalone =
      nav.standalone === true ||
      window.matchMedia?.("(display-mode: standalone)").matches === true;
    const cap = (
      window as Window & {
        Capacitor?: { isNativePlatform?: () => boolean };
      }
    ).Capacitor;
    const native = cap?.isNativePlatform?.() === true;
    if (standalone || native) return null;
  }
  const ua =
    opts?.userAgent ??
    (typeof navigator !== "undefined" ? navigator.userAgent || "" : "");
  const touchPoints =
    opts?.maxTouchPoints ??
    (typeof navigator !== "undefined" ? navigator.maxTouchPoints || 0 : 0);
  if (/iphone|ipad|ipod/i.test(ua)) return "ios";
  if (/macintosh/i.test(ua) && touchPoints > 1) return "ios";
  if (/android/i.test(ua)) return "android";
  return null;
}

function mergeStores(remote?: StoreLinks): StoreLinks {
  return {
    webUrl: remote?.webUrl || DEFAULT_STORES.webUrl,
    githubReleaseUrl:
      remote?.githubReleaseUrl || DEFAULT_STORES.githubReleaseUrl,
    androidApkUrl: remote?.androidApkUrl || DEFAULT_STORES.androidApkUrl,
    windowsExeUrl: remote?.windowsExeUrl || DEFAULT_STORES.windowsExeUrl,
    playStoreUrl: remote?.playStoreUrl || DEFAULT_STORES.playStoreUrl,
    appStoreUrl: remote?.appStoreUrl || DEFAULT_STORES.appStoreUrl,
  };
}

export async function checkForUpdates(options?: {
  currentVersion?: string;
  feedUrl?: string;
  githubRepo?: string;
  fetchImpl?: typeof fetch;
}): Promise<UpdateCheckResult> {
  const currentVersion = options?.currentVersion || APP_VERSION;
  const feedUrl = options?.feedUrl ?? UPDATE_FEED_URL;
  const githubRepo = options?.githubRepo ?? GITHUB_REPO;
  const fetcher = options?.fetchImpl || globalThis.fetch;
  const checkedAt = new Date().toISOString();

  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return {
      status: "offline",
      currentVersion,
      latestVersion: currentVersion,
      changelog: DEFAULT_CHANGELOG,
      stores: DEFAULT_STORES,
      checkedAt,
    };
  }

  let bestVersion = currentVersion;
  let releasedAt: string | undefined;
  let releaseNotes: string | undefined;
  let changelog: ChangelogEntry[] = DEFAULT_CHANGELOG;
  let stores: StoreLinks = DEFAULT_STORES;
  let hadSuccess = false;
  let lastError = "";

  // 1. Check primary version manifest (local/hosted version.json)
  if (feedUrl && fetcher) {
    try {
      const sep = feedUrl.includes("?") ? "&" : "?";
      const res = await fetcher(`${feedUrl}${sep}_t=${Date.now()}`, {
        cache: "no-store",
      });
      if (res.ok) {
        const data = (await res.json()) as RemoteVersionPayload;
        if (data.version) {
          hadSuccess = true;
          if (compareSemver(data.version, bestVersion) === 1) {
            bestVersion = data.version;
            releasedAt = data.releasedAt;
            releaseNotes = data.notes;
          } else if (bestVersion === data.version) {
            releasedAt = data.releasedAt;
            releaseNotes = data.notes;
          }
          if (Array.isArray(data.changelog) && data.changelog.length) {
            changelog = data.changelog;
          }
          stores = mergeStores(data.stores);
        }
      } else {
        lastError = `Update manifest returned ${res.status}`;
      }
    } catch (e) {
      lastError = (e as Error).message || "Could not reach update feed";
    }
  }

  // 2. Check GitHub Releases API when open-source repository is configured
  if (githubRepo && fetcher) {
    try {
      const res = await fetcher(
        `https://api.github.com/repos/${githubRepo}/releases/latest`,
        {
          headers: { Accept: "application/vnd.github+json" },
          cache: "no-store",
        },
      );
      if (res.ok) {
        const gh = (await res.json()) as {
          tag_name?: string;
          published_at?: string;
          body?: string;
          html_url?: string;
          assets?: Array<{ name?: string; browser_download_url?: string }>;
        };
        const tagVersion = (gh.tag_name || "").replace(/^v/i, "").trim();
        const apkAsset = gh.assets?.find((a) => /\.apk$/i.test(a.name || ""));
        const exeAsset = gh.assets?.find((a) => /\.exe$/i.test(a.name || ""));
        if (tagVersion) {
          hadSuccess = true;
          if (compareSemver(tagVersion, bestVersion) === 1) {
            bestVersion = tagVersion;
            releasedAt = gh.published_at?.slice(0, 10);
            releaseNotes = gh.body?.trim() || releaseNotes;
          }
          stores = {
            ...stores,
            githubReleaseUrl: gh.html_url || stores.githubReleaseUrl,
            androidApkUrl:
              apkAsset?.browser_download_url || stores.androidApkUrl,
            windowsExeUrl:
              exeAsset?.browser_download_url || stores.windowsExeUrl,
          };
        }
      }
    } catch (e) {
      if (!hadSuccess) {
        lastError = (e as Error).message || "Could not check GitHub releases";
      }
    }
  }

  if (!hadSuccess) {
    return {
      status:
        typeof navigator !== "undefined" && navigator.onLine === false
          ? "offline"
          : "error",
      currentVersion,
      latestVersion: currentVersion,
      changelog,
      stores,
      checkedAt,
      error: lastError || "Update feed unavailable",
    };
  }

  return {
    status: isNewerVersion(bestVersion, currentVersion)
      ? "update-available"
      : "up-to-date",
    currentVersion,
    latestVersion: bestVersion,
    releasedAt,
    releaseNotes,
    changelog,
    stores,
    checkedAt,
  };
}
