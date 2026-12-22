import type { LedgerBook } from "../core/types.ts";
import { decodeCompact, encodeCompact } from "./compact.ts";

type GIS = {
  accounts: {
    oauth2: {
      initTokenClient: (options: Record<string, unknown>) => {
        requestAccessToken: (override?: Record<string, unknown>) => void;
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
    rev?: string;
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

export const DRIVE_BACKUP_FOLDER = "Folio Sales Manager Backup";
export const DRIVE_FILE_PREFIX = "Folio Sales Manager Backup - ";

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

export function isFolioBackupFileName(name: string): boolean {
  return (
    name.endsWith(".lgz") &&
    (name.startsWith(DRIVE_FILE_PREFIX) || name.startsWith("ledgerly-"))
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

export async function signInWithGoogle(hintEmail = ""): Promise<DriveSession> {
  if (!CLIENT_ID) {
    throw Error("Add VITE_GOOGLE_CLIENT_ID to .env.local to connect Google");
  }
  const gis = await loadGis();
  const token = await new Promise<string>((resolve, reject) => {
    gis.accounts.oauth2
      .initTokenClient({
        client_id: CLIENT_ID,
        scope: SCOPES,
        include_granted_scopes: false,
        hint: hintEmail || undefined,
        error_callback: () => reject(Error("Google sign-in was cancelled")),
        callback: (r: { access_token?: string; error?: string }) =>
          r.access_token
            ? resolve(r.access_token)
            : reject(Error(r.error || "Google sign-in failed")),
      })
      .requestAccessToken({ prompt: hintEmail ? "" : "select_account" });
  });

  const infoRes = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
    headers: { Authorization: `Bearer ${token}` },
  });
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
}

async function driveFetch(
  token: string,
  path: string,
  options?: { method?: string; body?: BodyInit; isUpload?: boolean; contentType?: string },
) {
  const isUpload = options?.isUpload ?? (!!options?.body && !options?.contentType);
  const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
  if (options?.contentType) headers["Content-Type"] = options.contentType;
  const res = await fetch(
    `https://www.googleapis.com/${isUpload ? "upload/" : ""}drive/v3/files${path}`,
    {
      method: options?.method || (options?.body ? "POST" : "GET"),
      body: options?.body,
      headers,
    },
  );
  if (res.status === 401) {
    throw Error("Google session expired. Tap Reconnect to sync.");
  }
  if (!res.ok) {
    throw Error(`Google Drive error (${res.status}). Retry in a moment.`);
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
      (f) => Boolean(f.appProperties?.bookId) || isFolioBackupFileName(f.name),
    );
  },

  async upsertFile(token, book, bytes, existingFileId) {
    const meta: Record<string, unknown> = {
      name: canonicalDriveName(book.id, book.profile.name),
      appProperties: {
        bookId: book.id,
        rev: String(book.rev),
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

export async function syncBookNow(
  local: LedgerBook,
  token: string,
  cloud: DriveTransport = googleDrive,
  knownFileId?: string,
): Promise<{ book: LedgerBook; fileId: string; direction: "pushed" | "pulled" | "unchanged" }> {
  const files = await cloud.listFiles(token);
  const existing =
    (knownFileId && files.find((f) => f.id === knownFileId)) ||
    files.find(
      (f) =>
        f.appProperties?.bookId === local.id ||
        f.name === canonicalDriveName(local.id, local.profile.name) ||
        f.name === canonicalDriveName(local.id),
    );

  if (existing) {
    const remoteRev = Number(existing.appProperties?.rev || "0");
    if (remoteRev > local.rev) {
      const [remote] = await decodeCompact(await cloud.downloadBytes(token, existing.id));
      return { book: remote, fileId: existing.id, direction: "pulled" };
    }
    if (remoteRev === local.rev) {
      return { book: local, fileId: existing.id, direction: "unchanged" };
    }
  }

  const encoded = await encodeCompact([local]);
  const saved = await cloud.upsertFile(token, local, encoded, existing?.id);
  return { book: local, fileId: saved.id, direction: "pushed" };
}

export async function syncAllFromDrive(
  token: string,
  localBooks: LedgerBook[],
  cloud: DriveTransport = googleDrive,
): Promise<{ books: LedgerBook[]; fileIds: Record<string, string> }> {
  const files = await cloud.listFiles(token);
  const byId = new Map(localBooks.map((b) => [b.id, b]));
  const fileIds: Record<string, string> = {};

  for (const f of files) {
    const bytes = await cloud.downloadBytes(token, f.id);
    const [remote] = await decodeCompact(bytes);
    fileIds[remote.id] = f.id;
    const local = byId.get(remote.id);
    if (!local || remote.rev > local.rev) {
      byId.set(remote.id, remote);
    } else if (local.rev > remote.rev) {
      const encoded = await encodeCompact([local]);
      const updated = await cloud.upsertFile(token, local, encoded, f.id);
      fileIds[local.id] = updated.id;
    }
  }

  // Push any local-only books created offline before sign-in
  for (const local of localBooks) {
    if (!fileIds[local.id]) {
      const encoded = await encodeCompact([local]);
      const created = await cloud.upsertFile(token, local, encoded);
      fileIds[local.id] = created.id;
    }
  }

  return { books: [...byId.values()], fileIds };
}
