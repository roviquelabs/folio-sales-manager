declare const __APP_VERSION__: string | undefined;

export type ChangelogEntry = {
  version: string;
  date: string;
  title: string;
  highlights: string[];
};

export type StoreLinks = {
  webUrl?: string;
  githubReleaseUrl?: string;
  androidApkUrl?: string;
  windowsExeUrl?: string;
  playStoreUrl?: string;
  appStoreUrl?: string;
};

const env = ((typeof import.meta !== "undefined" && import.meta.env) ||
  {}) as Record<string, string | undefined>;

export const APP_NAME = "Folio - Sales Manager";
export const APP_ORG = "Rovique Labs";
export const APP_FULL_NAME = "Folio - Sales Manager by Rovique Labs";

export const APP_VERSION =
  (typeof __APP_VERSION__ !== "undefined" && __APP_VERSION__) || "1.0.0";

export const COMPANY_EMAIL = "roviquelabs@gmail.com";
export const COMPANY_DESCRIPTION =
  "Rovique Labs is a technology studio building SaaS software, web applications, and digital products. We turn ideas into reliable, thoughtfully designed solutions.";
export const DESIGNER_NAME = "Kashif Khatri";
export const DESIGNER_EMAIL = "khatrimkashif@gmail.com";
export const GITHUB_USERNAME = "roviquelabs";
export const GITHUB_PROFILE_URL = `https://github.com/${GITHUB_USERNAME}`;

function parseEmailSet(raw?: string): string[] {
  return String(raw || "")
    .split(/[,\s;]+/)
    .map((e) => e.trim().toLowerCase())
    .filter((e) => e.includes("@"));
}

export const OWNER_LIFETIME_EMAILS = [
  "khatrimkashif@gmail.com",
  "roviquelabs@gmail.com",
];

export const ADMIN_EMAILS = Array.from(
  new Set([...OWNER_LIFETIME_EMAILS, ...parseEmailSet(env.VITE_ADMIN_EMAILS)]),
);

export const LIFETIME_FREE_EMAILS = Array.from(
  new Set([
    ...OWNER_LIFETIME_EMAILS,
    ...parseEmailSet(env.VITE_LIFETIME_FREE_EMAILS),
  ]),
);

export function isLifetimeFreeEmail(email?: string): boolean {
  const clean = (email || "").trim().toLowerCase();
  return Boolean(clean && LIFETIME_FREE_EMAILS.includes(clean));
}

export function isAdminEmail(email?: string): boolean {
  const clean = (email || "").trim().toLowerCase();
  return Boolean(clean && ADMIN_EMAILS.includes(clean));
}

export const SUPPORT_EMAIL = env.VITE_SUPPORT_EMAIL || COMPANY_EMAIL;

export const GITHUB_REPO =
  env.VITE_GITHUB_REPO || `${GITHUB_USERNAME}/folio-sales-manager`;

export const UPDATE_FEED_URL = env.VITE_UPDATE_FEED_URL || "/version.json";

export const DEFAULT_STORES: StoreLinks = {
  webUrl: env.VITE_WEB_APP_URL || "",
  githubReleaseUrl:
    env.VITE_GITHUB_RELEASES_URL ||
    `https://github.com/${GITHUB_REPO}/releases`,
  androidApkUrl: env.VITE_ANDROID_APK_URL || "",
  windowsExeUrl: env.VITE_WINDOWS_EXE_URL || "",
  playStoreUrl: env.VITE_PLAY_STORE_URL || "",
  appStoreUrl: env.VITE_APP_STORE_URL || "",
};

export const DEFAULT_CHANGELOG: ChangelogEntry[] = [
  {
    version: APP_VERSION,
    date: "2026-12-22",
    title: `${APP_FULL_NAME} v${APP_VERSION}`,
    highlights: [
      "Direct same-email Google Drive sync with compact .lgz backups",
      "Animated Revenue & Profit overview with instant period filters",
      "Auto-generated variant SKUs and optional untracked inventory",
      "Branded PDF invoices with custom logo, owner signature & WhatsApp share",
      "In-app Support Center with logged-in email bug reports & release alerts",
    ],
  },
];
