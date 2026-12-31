import { CURRENT_BOOK_VERSION, type LedgerBook } from "../core/types.ts";
import { mergeBooks, mergeLegacyV1Book } from "../core/sync.ts";
import { decodeCompact, encodeCompact } from "./compact.ts";

type GIS = {
  accounts: {
    oauth2: {
      initTokenClient: (options: Record<string, unknown>) => {
        requestAccessToken: (override?: Record<string, unknown>) => void;
      };
      initCodeClient?: (options: Record<string, unknown>) => {
        requestCode: () => void;
      };
    };
  };
};

export type GoogleUser = {
  email: string;
  name: string;
  picture?: string;
};

export type DriveSession = {
  token: string;
  user: GoogleUser;
};

export type DriveFileMeta = {
  id: string;
  name: string;
  modifiedTime?: string;
  size?: string;
  appProperties?: {
    bookId?: string;
    bookIdV2?: string;
    syncFormat?: string;
    syncEpoch?: string;
    rev?: string;
    schemaVersion?: string;
    title?: string;
    updatedAt?: string;
  };
};

export type DriveTransport = {
  listFiles: (token: string) => Promise<DriveFileMeta[]>;
  upsertFile: (
    token: string,
    book: LedgerBook,
    bytes: Uint8Array,
    existingFileId?: string,
  ) => Promise<DriveFileMeta>;
  downloadBytes: (token: string, fileId: string) => Promise<Uint8Array>;
};

const SCOPES = [
  "https://www.googleapis.com/auth/drive.file",
  "https://www.googleapis.com/auth/userinfo.email",
  "https://www.googleapis.com/auth/userinfo.profile",
].join(" ");

const CLIENT_ID = import.meta.env?.VITE_GOOGLE_CLIENT_ID || "";
export const googleConfigured = !!CLIENT_ID;

const WEB_APP_URL = String(import.meta.env?.VITE_WEB_APP_URL || "")
  .trim()
  .replace(/\/+$/, "");

export function isNativeOrDesktop(): boolean {
  if (typeof window === "undefined") return false;
  const host = window.location.hostname;
  return (
    window.location.protocol === "capacitor:" ||
    (host === "localhost" && window.location.protocol === "https:") ||
    host === "127.0.0.1"
  );
}

function authApiUrl(path: string): string {
  if (typeof window === "undefined") return path;
  return isNativeOrDesktop() && WEB_APP_URL ? `${WEB_APP_URL}${path}` : path;
}

export type ServerRefreshResult =
  | { state: "ok"; session: DriveSession }
  | { state: "needs_auth"; revoked?: boolean }
  | { state: "unconfigured"; missing?: string[] }
  | { state: "transient" };

export async function tryServerRefresh(
  fetchImpl: (url: string, init?: RequestInit) => Promise<Response> = (url, init) =>
    fetchWithTimeout(url, init || {}, 8_000),
): Promise<ServerRefreshResult> {
  try {
    const res = await fetchImpl(authApiUrl("/api/auth-google-refresh"), {
      method: "POST",
      credentials: "include",
    });
    if (!res.ok) {
      return res.status === 404 ? { state: "unconfigured" } : { state: "transient" };
    }
    const data = (await res.json()) as {
      ok?: boolean;
      configured?: boolean;
      missing?: string[];
      needsAuth?: boolean;
      revoked?: boolean;
      transient?: boolean;
      accessToken?: string;
      user?: GoogleUser;
    };
    if (data.configured === false) {
      serverOAuthConfiguredCache = false;
      return {
        state: "unconfigured",
        missing: Array.isArray(data.missing) ? data.missing : ["GOOGLE_CLIENT_SECRET"],
      };
    }
    serverOAuthConfiguredCache = true;
    if (data.ok && data.accessToken && data.user?.email) {
      return {
        state: "ok",
        session: {
          token: data.accessToken,
          user: {
            email: data.user.email.toLowerCase(),
            name: data.user.name || data.user.email,
            picture: data.user.picture,
          },
        },
      };
    }
    if (data.needsAuth) return { state: "needs_auth", revoked: Boolean(data.revoked) };
    return { state: "transient" };
  } catch {
    return { state: "transient" };
  }
}

export async function restoreGoogleSessionWithRetry(
  fetchImpl: (url: string, init?: RequestInit) => Promise<Response> = (url, init) =>
    fetchWithTimeout(url, init || {}, 8_000),
  delaysMs: number[] = [800, 1800],
): Promise<ServerRefreshResult> {
  let result = await tryServerRefresh(fetchImpl);
  for (const delay of delaysMs) {
    if (result.state !== "transient") return result;
    await new Promise((r) => setTimeout(r, delay));
    result = await tryServerRefresh(fetchImpl);
  }
  return result;
}

export function startWebRedirectSignIn(hintEmail = ""): void {
  const returnTo =
    typeof window !== "undefined"
      ? `${window.location.pathname || "/"}${window.location.search || ""}`
      : "/";
  const params = new URLSearchParams({ action: "login", returnTo });
  if (hintEmail) params.set("hint", hintEmail.trim().toLowerCase());
  window.location.assign(authApiUrl(`/api/auth-google?${params.toString()}`));
}

export async function signOutGoogleServer(): Promise<void> {
  try {
    await fetchWithTimeout(
      authApiUrl("/api/auth-google-logout"),
      { method: "POST", credentials: "include" },
      6_000,
    );
  } catch {
    // Best-effort server logout
  }
}

export const DRIVE_BACKUP_FOLDER = "Folio Sales Manager Backup";
export const DRIVE_FILE_PREFIX = "Folio Sales Manager Backup - ";
export const DRIVE_V2_FILE_PREFIX = "Folio Sync v2 - ";

function sanitizeDrivePart(text: string): string {
  return text
    .replace(/[\\/:*?"<>|]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 48);
}

export function canonicalDriveName(bookId: string, businessName?: string): string {
  const cleanName = businessName ? sanitizeDrivePart(businessName) : "";
  return cleanName
    ? `${DRIVE_FILE_PREFIX}${cleanName} (${bookId}).lgz`
    : `${DRIVE_FILE_PREFIX}${bookId}.lgz`;
}

export function canonicalV2DriveName(bookId: string, businessName?: string): string {
  const cleanName = businessName ? sanitizeDrivePart(businessName) : "";
  return cleanName
    ? `${DRIVE_V2_FILE_PREFIX}${cleanName} (${bookId}).lgz`
    : `${DRIVE_V2_FILE_PREFIX}${bookId}.lgz`;
}

export function isFolioBackupFileName(name: string): boolean {
  return (
    name.endsWith(".lgz") &&
    (name.startsWith(DRIVE_V2_FILE_PREFIX) ||
      name.startsWith(DRIVE_FILE_PREFIX) ||
      name.startsWith("ledgerly-"))
  );
}

async function loadGis(): Promise<GIS> {
  const w = window as Window & { google?: GIS };
  if (w.google) return w.google;
  await new Promise<void>((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://accounts.google.com/gsi/client";
    s.onload = () => resolve();
    s.onerror = () => reject(Error("Google Sign-In unavailable"));
    document.head.append(s);
  });
  return w.google!;
}

let activeSilentRefresh: Promise<string | null> | null = null;
let activeSignIn: Promise<DriveSession> | null = null;
let serverOAuthConfiguredCache: boolean | null = null;

function authDebug(event: string, detail?: Record<string, unknown>) {
  if (typeof console === "undefined" || !console.debug) return;
  if (import.meta.env?.DEV) {
    console.debug("[folio-auth]", event, detail || {});
  }
}

function formatGisError(err?: { type?: string; message?: string }): string {
  const type = String(err?.type || "").toLowerCase();
  if (type === "popup_failed_to_open") {
    return "Browser blocked the Google sign-in popup. Allow popups for this site and try again.";
  }
  if (type === "popup_closed") {
    return "Google sign-in window was closed before finishing.";
  }
  if (type) {
    return `Google sign-in could not complete (${type}).`;
  }
  return err?.message || "Google sign-in could not complete. Please try again.";
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = 15_000,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function silentRefreshGoogleToken(
  hintEmail = "",
  fetchImpl: (url: string, init?: RequestInit) => Promise<Response> = (url, init) =>
    fetchWithTimeout(url, init || {}, 8_000),
): Promise<string | null> {
  if (!CLIENT_ID && !hintEmail) return null;
  if (activeSilentRefresh) return activeSilentRefresh;
  activeSilentRefresh = (async () => {
    try {
      // 1. Prefer server-side HttpOnly session + encrypted refresh token (works in Brave, reloads, restarts)
      const server = await tryServerRefresh(fetchImpl);
      if (server.state === "ok") return server.session.token;
      if (server.state === "needs_auth") return null;

      // 2. Fallback to GIS silent token refresh only when server OAuth isn't configured
      if (!CLIENT_ID || !hintEmail || typeof window === "undefined") return null;
      if (server.state !== "unconfigured") return null;
      const gis = await loadGis();
      return await new Promise<string | null>((resolve) => {
        const timer = setTimeout(() => resolve(null), 6000);
        gis.accounts.oauth2
          .initTokenClient({
            client_id: CLIENT_ID,
            scope: SCOPES,
            include_granted_scopes: false,
            hint: hintEmail,
            error_callback: () => {
              clearTimeout(timer);
              resolve(null);
            },
            callback: (r: { access_token?: string }) => {
              clearTimeout(timer);
              resolve(r.access_token || null);
            },
          })
          .requestAccessToken({ prompt: "" });
      });
    } catch {
      return null;
    } finally {
      activeSilentRefresh = null;
    }
  })();
  return activeSilentRefresh;
}

export async function restoreGoogleSessionSilently(
  hintEmail: string,
  fetchImpl: (url: string, init?: RequestInit) => Promise<Response> = (url, init) =>
    fetchWithTimeout(url, init || {}, 8_000),
): Promise<DriveSession | null> {
  const cleanHint = hintEmail.trim().toLowerCase();
  if (!cleanHint) return null;

  // 1. Primary path: server-side HttpOnly session cookie + encrypted refresh token
  const server = await tryServerRefresh(fetchImpl);
  if (server.state === "ok") return server.session;
  if (server.state === "needs_auth" || server.state === "transient") return null;

  // 2. Fallback path (only if GOOGLE_CLIENT_SECRET is not yet configured on server)
  if (!CLIENT_ID || typeof window === "undefined") return null;
  const token = await silentRefreshGoogleToken(cleanHint, fetchImpl);
  if (!token) return null;
  try {
    const infoRes = await fetchImpl("https://www.googleapis.com/oauth2/v3/userinfo", {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!infoRes.ok) return null;
    const info = (await infoRes.json()) as {
      email?: string;
      name?: string;
      picture?: string;
    };
    if (!info.email) return null;
    return {
      token,
      user: {
        email: info.email.toLowerCase(),
        name: info.name || info.email,
        picture: info.picture,
      },
    };
  } catch {
    return null;
  }
}

async function exchangeAuthCodeWithServer(code: string): Promise<DriveSession | null> {
  const res = await fetchWithTimeout(
    authApiUrl("/api/auth-google-exchange"),
    {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code, redirectUri: "postmessage" }),
    },
    10_000,
  );
  if (res.status === 404) return null;
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    configured?: boolean;
    accessToken?: string;
    user?: GoogleUser;
    error?: string;
  };
  if (data.configured === false) return null;
  if (!res.ok || !data.ok || !data.accessToken || !data.user?.email) {
    throw Error(data.error || "Could not complete Google sign-in");
  }
  return {
    token: data.accessToken,
    user: {
      email: data.user.email.toLowerCase(),
      name: data.user.name || data.user.email,
      picture: data.user.picture,
    },
  };
}

export async function signInWithGoogle(hintEmail = ""): Promise<DriveSession> {
  if (!CLIENT_ID) {
    throw Error("Add VITE_GOOGLE_CLIENT_ID to .env.local to connect Google");
  }
  if (activeSignIn) return activeSignIn;

  // On web browsers (iPhone Safari, installed PWA, Brave, Chrome), use the server
  // authorization-code redirect flow exclusively — never blocked by popup blockers.
  if (typeof window !== "undefined" && !isNativeOrDesktop()) {
    if (serverOAuthConfiguredCache === null) {
      const probe = await tryServerRefresh();
      if (probe.state === "ok") return probe.session;
      if (probe.state === "unconfigured") {
        const missing = (probe.missing || ["GOOGLE_CLIENT_SECRET"]).join(", ");
        throw Error(`Google server sign-in is not configured. Missing: ${missing}`);
      }
      if (probe.state === "transient") {
        throw Error("Unable to reach sign-in server. Please try again.");
      }
    } else if (serverOAuthConfiguredCache === false) {
      throw Error("Google server sign-in is not configured. Missing: GOOGLE_CLIENT_SECRET");
    }
    startWebRedirectSignIn(hintEmail);
    // Keep promise pending while the browser navigates to Google OAuth
    return new Promise<DriveSession>(() => {});
  }

  activeSignIn = (async () => {
    const gis = await loadGis();

    // Use server-side Authorization Code flow ONLY when we know GOOGLE_CLIENT_SECRET is configured.
    // Never open an initCodeClient popup and then fall back to a second popup after an await,
    // because the async fetch loses browser user-gesture activation and causes Brave/Chrome to block popup #2.
    const useServerCodeFlow =
      serverOAuthConfiguredCache === true &&
      typeof gis.accounts.oauth2.initCodeClient === "function";

    authDebug("signin:start", { useServerCodeFlow, hasHint: Boolean(hintEmail) });

    if (useServerCodeFlow) {
      const code = await new Promise<string>((resolve, reject) => {
        gis.accounts.oauth2
          .initCodeClient!({
            client_id: CLIENT_ID,
            scope: SCOPES,
            ux_mode: "popup",
            select_account: !hintEmail,
            hint: hintEmail || undefined,
            error_callback: (err: { type?: string; message?: string }) => {
              authDebug("signin:code_error", { type: err?.type });
              reject(Error(formatGisError(err)));
            },
            callback: (r: { code?: string; error?: string; error_description?: string }) => {
              if (r.code) {
                resolve(r.code);
              } else {
                authDebug("signin:code_callback_error", { error: r.error });
                reject(Error(r.error_description || r.error || "Google sign-in failed"));
              }
            },
          })
          .requestCode();
      });
      const exchanged = await exchangeAuthCodeWithServer(code);
      if (exchanged) return exchanged;
      throw Error("Server OAuth session exchange is unavailable. Please try again.");
    }

    // Single-popup GIS token flow (keeps click user-gesture intact when server secret isn't configured)
    const token = await new Promise<string>((resolve, reject) => {
      gis.accounts.oauth2
        .initTokenClient({
          client_id: CLIENT_ID,
          scope: SCOPES,
          include_granted_scopes: false,
          hint: hintEmail || undefined,
          error_callback: (err: { type?: string; message?: string }) => {
            authDebug("signin:token_error", { type: err?.type });
            reject(Error(formatGisError(err)));
          },
          callback: (r: { access_token?: string; error?: string; error_description?: string }) => {
            if (r.access_token) {
              resolve(r.access_token);
            } else {
              authDebug("signin:token_callback_error", { error: r.error });
              reject(Error(r.error_description || r.error || "Google sign-in failed"));
            }
          },
        })
        .requestAccessToken({ prompt: hintEmail ? "" : "select_account" });
    });

    const infoRes = await fetchWithTimeout(
      "https://www.googleapis.com/oauth2/v3/userinfo",
      { headers: { Authorization: `Bearer ${token}` } },
      8000,
    );
    if (!infoRes.ok) throw Error("Could not read Google account profile");
    const info = (await infoRes.json()) as {
      email?: string;
      name?: string;
      picture?: string;
    };
    if (!info.email) throw Error("Google email missing");

    return {
      token,
      user: {
        email: info.email.toLowerCase(),
        name: info.name || info.email,
        picture: info.picture,
      },
    };
  })().finally(() => {
    activeSignIn = null;
  });

  return activeSignIn;
}

async function driveFetch(
  token: string,
  path: string,
  options?: { method?: string; body?: BodyInit; isUpload?: boolean; contentType?: string },
) {
  const isUpload = options?.isUpload ?? (!!options?.body && !options?.contentType);
  const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
  if (options?.contentType) headers["Content-Type"] = options.contentType;
  const res = await fetchWithTimeout(
    `https://www.googleapis.com/${isUpload ? "upload/" : ""}drive/v3/files${path}`,
    {
      method: options?.method || (options?.body ? "POST" : "GET"),
      body: options?.body,
      headers,
    },
    15_000,
  );
  if (res.status === 401) {
    throw Error("Google session expired. Tap Reconnect to sync.");
  }
  if (!res.ok) {
    let reason = "";
    let detail = "";
    try {
      const errJson = (await res.json()) as {
        error?: {
          message?: string;
          errors?: { reason?: string; message?: string }[];
        };
      };
      reason = String(errJson?.error?.errors?.[0]?.reason || "").trim();
      detail = String(errJson?.error?.message || "").trim();
    } catch {
      // Ignore non-JSON error body
    }
    const lowerReason = `${reason} ${detail}`.toLowerCase();
    if (
      res.status === 403 &&
      (lowerReason.includes("insufficient") ||
        lowerReason.includes("scope") ||
        lowerReason.includes("permission"))
    ) {
      throw Error(
        "Google Drive permission missing. Tap Reconnect and allow Drive access.",
      );
    }
    if (res.status === 403 && lowerReason.includes("quota")) {
      throw Error("Google Drive storage is full. Free up space and retry.");
    }
    if (res.status === 403 && lowerReason.includes("not configured")) {
      throw Error("Google Drive API is disabled in Google Cloud Console.");
    }
    const suffix = reason ? ` (${res.status}: ${reason})` : ` (${res.status})`;
    throw Error(`Google Drive error${suffix}. Retry in a moment.`);
  }
  return res;
}

const folderCache = new Map<string, string>();

async function ensureBackupFolder(token: string): Promise<string> {
  const cached = folderCache.get(token);
  if (cached) return cached;

  const escaped = DRIVE_BACKUP_FOLDER.replace(/'/g, "\\'");
  const q = encodeURIComponent(
    `mimeType='application/vnd.google-apps.folder' and name='${escaped}' and trashed=false`,
  );
  const searchRes = await driveFetch(
    token,
    `?spaces=drive&q=${q}&orderBy=modifiedTime%20desc&pageSize=10&fields=files(id,name)`,
  );
  const found = (await searchRes.json()) as { files?: Array<{ id: string }> };
  if (found.files?.[0]?.id) {
    folderCache.set(token, found.files[0].id);
    return found.files[0].id;
  }

  const createRes = await driveFetch(token, "?fields=id,name", {
    method: "POST",
    contentType: "application/json; charset=UTF-8",
    body: JSON.stringify({
      name: DRIVE_BACKUP_FOLDER,
      mimeType: "application/vnd.google-apps.folder",
      appProperties: { folioBackupFolder: "1" },
    }),
  });
  const created = (await createRes.json()) as { id: string };
  folderCache.set(token, created.id);
  return created.id;
}

function multipartGzip(meta: Record<string, unknown>, gzipped: Uint8Array): Blob {
  const boundary = "ledgerly_" + crypto.randomUUID();
  const copy = new Uint8Array(gzipped.byteLength);
  copy.set(gzipped);
  const head =
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n` +
    JSON.stringify(meta) +
    `\r\n--${boundary}\r\nContent-Type: application/gzip\r\n\r\n`;
  const tail = `\r\n--${boundary}--\r\n`;
  const body = new Blob([head, copy, tail], {
    type: `multipart/related; boundary=${boundary}`,
  });
  if (body.size > 5_000_000) {
    throw Error("Book exceeds 5 MB compact upload limit");
  }
  return body;
}

export const googleDrive: DriveTransport = {
  async listFiles(token) {
    const out: DriveFileMeta[] = [];
    let pageToken = "";
    const folderFilter = encodeURIComponent(
      "trashed=false and mimeType!='application/vnd.google-apps.folder'",
    );
    do {
      const q =
        `?spaces=drive&orderBy=modifiedTime%20desc&q=${folderFilter}&pageSize=100` +
        "&fields=nextPageToken,files(id,name,modifiedTime,size,appProperties)" +
        (pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : "");
      const res = await driveFetch(token, q);
      const data = (await res.json()) as {
        files: DriveFileMeta[];
        nextPageToken?: string;
      };
      out.push(...data.files);
      pageToken = data.nextPageToken || "";
    } while (pageToken);
    return out.filter(
      (f) =>
        Boolean(f.appProperties?.bookIdV2) ||
        Boolean(f.appProperties?.bookId) ||
        isFolioBackupFileName(f.name),
    );
  },

  async upsertFile(token, book, bytes, existingFileId) {
    const meta: Record<string, unknown> = {
      name: canonicalV2DriveName(book.id, book.profile.name),
      appProperties: {
        bookIdV2: book.id,
        syncFormat: "2",
        syncEpoch: String(book.syncEpoch || 0),
        rev: String(book.rev),
        schemaVersion: String(book.version || CURRENT_BOOK_VERSION),
        title: book.profile.name.slice(0, 80),
        updatedAt: book.updatedAt,
      },
    };
    if (!existingFileId) {
      meta.parents = [await ensureBackupFolder(token)];
    }
    const body = multipartGzip(meta, bytes);
    const path = existingFileId
      ? `/${encodeURIComponent(existingFileId)}?uploadType=multipart&fields=id,name,modifiedTime,size,appProperties`
      : "?uploadType=multipart&fields=id,name,modifiedTime,size,appProperties";
    const res = await driveFetch(token, path, {
      method: existingFileId ? "PATCH" : "POST",
      body,
      isUpload: true,
    });
    return (await res.json()) as DriveFileMeta;
  },

  async downloadBytes(token, fileId) {
    const res = await driveFetch(token, `/${encodeURIComponent(fileId)}?alt=media`);
    return new Uint8Array(await res.arrayBuffer());
  },
};

function isV2SyncFile(f: DriveFileMeta, bookId: string): boolean {
  if (f.appProperties?.bookIdV2 === bookId) return true;
  if (f.appProperties?.syncFormat === "2" && f.name.includes(`(${bookId})`)) return true;
  if (f.name.startsWith(DRIVE_V2_FILE_PREFIX) && f.name.includes(`(${bookId})`)) return true;
  return false;
}

function isLegacyV1File(f: DriveFileMeta, bookId: string): boolean {
  if (isV2SyncFile(f, bookId)) return false;
  if (f.appProperties?.bookId === bookId) return true;
  if (f.name === canonicalDriveName(bookId)) return true;
  if (f.name.startsWith(DRIVE_FILE_PREFIX) && f.name.includes(`(${bookId})`)) return true;
  return false;
}

export async function syncBookNow(
  local: LedgerBook,
  token: string,
  cloud: DriveTransport = googleDrive,
  knownFileId?: string,
): Promise<{
  book: LedgerBook;
  fileId: string;
  direction: "pushed" | "pulled" | "merged" | "unchanged";
}> {
  const files = await cloud.listFiles(token);
  const v2Files = files
    .filter((f) => isV2SyncFile(f, local.id))
    .sort((a, b) => a.id.localeCompare(b.id));
  const legacyFiles = files.filter((f) => isLegacyV1File(f, local.id));

  // Protect against future unknown schema versions on any matching file
  for (const f of [...v2Files, ...legacyFiles]) {
    const remoteSchema = Number(f.appProperties?.schemaVersion || "1");
    if (remoteSchema > CURRENT_BOOK_VERSION) {
      throw Error(
        `This book was updated by a newer version of Folio (schema v${remoteSchema}). Please update this app before syncing.`,
      );
    }
  }

  let working = local;
  let mergedAny = false;

  // Fast path: single v2 file with no legacy changes and local revision >= remote revision
  if (v2Files.length === 1 && legacyFiles.length === 0) {
    const single = v2Files[0];
    const singleRev = Number(single.appProperties?.rev || "0");
    if (singleRev === local.rev) {
      return { book: local, fileId: single.id, direction: "unchanged" };
    }
    if (singleRev < local.rev && single.appProperties?.syncEpoch === String(local.syncEpoch || 0)) {
      const encoded = await encodeCompact([local]);
      const saved = await cloud.upsertFile(token, local, encoded, single.id);
      return { book: local, fileId: saved.id, direction: "pushed" };
    }
  }

  // Merge ALL matching v2 sync files (handles simultaneous creation on two upgraded devices)
  for (const vf of v2Files) {
    const [remote] = await decodeCompact(await cloud.downloadBytes(token, vf.id));
    const res = mergeBooks(working, remote);
    working = res.book;
    if (res.changed) mergedAny = true;
  }

  // Safely read legacy v1 files without EVER overwriting them
  for (const lf of legacyFiles) {
    const lfRev = Number(lf.appProperties?.rev || "0");
    const lfUpdated = lf.appProperties?.updatedAt || lf.modifiedTime || "";
    const cursor = working.legacySyncCursor;
    const alreadySeen =
      cursor &&
      cursor.fileId === lf.id &&
      cursor.rev === lfRev &&
      (!lfUpdated || cursor.updatedAt === lfUpdated);
    if (alreadySeen) continue;

    const [rawV1] = await decodeCompact(await cloud.downloadBytes(token, lf.id), "", {
      skipMigration: true,
    });
    const res = mergeLegacyV1Book(working, rawV1, {
      fileId: lf.id,
      rev: lfRev,
      updatedAt: lfUpdated,
    });
    working = res.book;
    if (res.changed) mergedAny = true;
  }

  const canonical =
    v2Files[0] ||
    (knownFileId && v2Files.find((f) => f.id === knownFileId)) ||
    undefined;

  const remoteRev = canonical ? Number(canonical.appProperties?.rev || "0") : 0;
  const shouldPush = !canonical || mergedAny || working.rev > remoteRev || v2Files.length > 1;

  if (!shouldPush && canonical) {
    return { book: working, fileId: canonical.id, direction: "unchanged" };
  }

  const encoded = await encodeCompact([working]);
  const saved = await cloud.upsertFile(token, working, encoded, canonical?.id);
  return {
    book: working,
    fileId: saved.id,
    direction: mergedAny ? "merged" : "pushed",
  };
}

export async function syncAllFromDrive(
  token: string,
  localBooks: LedgerBook[],
  cloud: DriveTransport = googleDrive,
): Promise<{ books: LedgerBook[]; fileIds: Record<string, string> }> {
  const files = await cloud.listFiles(token);
  const byId = new Map(localBooks.map((b) => [b.id, b]));
  const fileIds: Record<string, string> = {};
  const v2ByBookId = new Map<string, DriveFileMeta[]>();
  const legacyByBookId = new Map<string, DriveFileMeta[]>();

  for (const f of files) {
    const remoteSchema = Number(f.appProperties?.schemaVersion || "1");
    if (remoteSchema > CURRENT_BOOK_VERSION) {
      throw Error(
        `A backup in Google Drive uses a newer format (schema v${remoteSchema}). Please update Folio before syncing.`,
      );
    }
    const v2Id = f.appProperties?.bookIdV2;
    const isV2 = Boolean(v2Id) || f.appProperties?.syncFormat === "2" || f.name.startsWith(DRIVE_V2_FILE_PREFIX);
    if (isV2) {
      const key = v2Id || localBooks.find((b) => f.name.includes(`(${b.id})`))?.id || "";
      if (key) {
        const list = v2ByBookId.get(key) || [];
        list.push(f);
        v2ByBookId.set(key, list);
        continue;
      }
    }
    const legacyId = f.appProperties?.bookId || localBooks.find((b) => f.name.includes(`(${b.id})`))?.id || "";
    if (legacyId) {
      const list = legacyByBookId.get(legacyId) || [];
      list.push(f);
      legacyByBookId.set(legacyId, list);
      continue;
    }

    // Unknown book not yet present locally: download and import
    const bytes = await cloud.downloadBytes(token, f.id);
    const [remote] = await decodeCompact(bytes);
    const local = byId.get(remote.id);
    if (!local) {
      byId.set(remote.id, remote);
      if (isV2) fileIds[remote.id] = f.id;
    } else if (isV2) {
      const merged = mergeBooks(local, remote);
      byId.set(remote.id, merged.book);
      if (!fileIds[remote.id] || f.id < fileIds[remote.id]) {
        fileIds[remote.id] = f.id;
      }
    } else {
      const res = mergeLegacyV1Book(local, remote, {
        fileId: f.id,
        rev: Number(f.appProperties?.rev || remote.rev || 0),
        updatedAt: f.appProperties?.updatedAt || f.modifiedTime || remote.updatedAt,
      });
      byId.set(remote.id, res.book);
    }
  }

  const unchangedIds = new Set<string>();
  const needsPushIds = new Set<string>();

  for (const [bookId, v2List] of v2ByBookId.entries()) {
    const sorted = v2List.sort((a, b) => a.id.localeCompare(b.id));
    const local = byId.get(bookId);
    const legacyList = legacyByBookId.get(bookId) || [];
    const single = sorted[0];
    const singleRev = Number(single.appProperties?.rev || "0");
    if (
      local &&
      sorted.length === 1 &&
      legacyList.length === 0 &&
      singleRev === local.rev &&
      (!single.appProperties?.syncEpoch ||
        single.appProperties.syncEpoch === String(local.syncEpoch || 0))
    ) {
      fileIds[bookId] = single.id;
      unchangedIds.add(bookId);
      continue;
    }

    let working = local;
    let mergedAny = false;
    for (const vf of sorted) {
      const [remote] = await decodeCompact(await cloud.downloadBytes(token, vf.id));
      if (!working) {
        working = remote;
        mergedAny = true;
      } else {
        const res = mergeBooks(working, remote);
        working = res.book;
        if (res.changed) mergedAny = true;
      }
    }
    if (working) {
      byId.set(bookId, working);
      fileIds[bookId] = single.id;
      if (mergedAny || working.rev > singleRev || sorted.length > 1) {
        needsPushIds.add(bookId);
      } else {
        unchangedIds.add(bookId);
      }
    }
  }

  for (const [bookId, legacyList] of legacyByBookId.entries()) {
    for (const lf of legacyList) {
      const local = byId.get(bookId);
      const lfRev = Number(lf.appProperties?.rev || "0");
      const lfUpdated = lf.appProperties?.updatedAt || lf.modifiedTime || "";
      if (
        local?.legacySyncCursor &&
        local.legacySyncCursor.fileId === lf.id &&
        local.legacySyncCursor.rev === lfRev &&
        (!lfUpdated || local.legacySyncCursor.updatedAt === lfUpdated)
      ) {
        continue;
      }
      const [rawV1] = await decodeCompact(await cloud.downloadBytes(token, lf.id), "", {
        skipMigration: true,
      });
      if (!local) {
        const [migrated] = await decodeCompact(await cloud.downloadBytes(token, lf.id));
        byId.set(bookId, migrated);
        needsPushIds.add(bookId);
      } else {
        const res = mergeLegacyV1Book(local, rawV1, {
          fileId: lf.id,
          rev: lfRev,
          updatedAt: lfUpdated,
        });
        byId.set(bookId, res.book);
        if (res.changed) {
          needsPushIds.add(bookId);
          unchangedIds.delete(bookId);
        }
      }
    }
  }

  // Push only books that are missing in Drive, merged, or newer than Drive
  for (const book of byId.values()) {
    if (unchangedIds.has(book.id) && !needsPushIds.has(book.id)) continue;
    const existingV2Id = fileIds[book.id];
    const encoded = await encodeCompact([book]);
    const saved = await cloud.upsertFile(token, book, encoded, existingV2Id);
    fileIds[book.id] = saved.id;
  }

  return { books: [...byId.values()], fileIds };
}

/**
 * Read-only check verifying whether at least one Folio backup file exists in Google Drive.
 * Never deletes, trashes, or modifies any Drive file.
 */
export async function checkDriveBackupExists(
  token: string,
  cloud: DriveTransport = googleDrive,
): Promise<{ exists: boolean; fileCount: number; latestModifiedAt?: string }> {
  const files = await cloud.listFiles(token);
  const sorted = [...files].sort((a, b) =>
    (b.modifiedTime || "").localeCompare(a.modifiedTime || ""),
  );
  return {
    exists: sorted.length > 0,
    fileCount: sorted.length,
    latestModifiedAt: sorted[0]?.modifiedTime,
  };
}
