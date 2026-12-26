import { migrateBookToV2 } from "../core/migration.ts";
import type { LedgerBook } from "../core/types.ts";

const STORE = "books";
const BACKUP_STORE = "pre_migration_backups";
const DB_VERSION = 2;

export type PreMigrationBackup = {
  id: string;
  bookId: string;
  businessName: string;
  fromVersion: number;
  savedAt: string;
  label?: string;
  book: LedgerBook;
};

export function dbNameForEmail(email?: string): string {
  const clean = email?.trim().toLowerCase();
  return clean ? `ledgerly:${clean}` : "ledgerly:local";
}

function openDB(name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(name, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(BACKUP_STORE)) {
        db.createObjectStore(BACKUP_STORE, { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function savePreMigrationBackup(
  book: LedgerBook,
  email?: string,
  label?: string,
): Promise<PreMigrationBackup> {
  const backup: PreMigrationBackup = {
    id: `pre_v${book.version || 1}_${book.id}_${Date.now()}`,
    bookId: book.id,
    businessName: book.profile?.name || "Business",
    fromVersion: book.version || 1,
    savedAt: new Date().toISOString(),
    label,
    book: JSON.parse(JSON.stringify(book)) as LedgerBook,
  };
  const db = await openDB(dbNameForEmail(email));
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(BACKUP_STORE, "readwrite");
      tx.objectStore(BACKUP_STORE).put(backup);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    return backup;
  } finally {
    db.close();
  }
}

export async function listPreMigrationBackups(
  email?: string,
): Promise<PreMigrationBackup[]> {
  const db = await openDB(dbNameForEmail(email));
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(BACKUP_STORE, "readonly");
      const req = tx.objectStore(BACKUP_STORE).getAll();
      req.onsuccess = () =>
        resolve(((req.result as PreMigrationBackup[]) || []).sort((a, b) =>
          b.savedAt.localeCompare(a.savedAt),
        ));
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}

export async function restorePreMigrationBackup(
  backupId: string,
  email?: string,
): Promise<LedgerBook> {
  const backups = await listPreMigrationBackups(email);
  const found = backups.find((b) => b.id === backupId);
  if (!found) throw Error("Pre-migration backup not found");
  await saveLocalBook(found.book, email);
  return found.book;
}

export async function listLocalBooks(
  email?: string,
  options?: { skipMigration?: boolean },
): Promise<LedgerBook[]> {
  const db = await openDB(dbNameForEmail(email));
  let rawBooks: LedgerBook[];
  try {
    rawBooks = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, "readonly");
      const req = tx.objectStore(STORE).getAll();
      req.onsuccess = () => resolve((req.result as LedgerBook[]) || []);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }

  if (options?.skipMigration) return rawBooks;

  const out: LedgerBook[] = [];
  for (const book of rawBooks) {
    if (book.version === 2) {
      out.push(book);
      continue;
    }
    // Always snapshot untouched v1 book BEFORE migrating
    await savePreMigrationBackup(book, email);
    const { book: migrated } = migrateBookToV2(book);
    await saveLocalBook(migrated, email);
    out.push(migrated);
  }
  return out;
}

export async function saveLocalBook(
  book: LedgerBook,
  email?: string,
): Promise<void> {
  const db = await openDB(dbNameForEmail(email));
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).put(book);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export async function saveAllLocalBooks(
  books: LedgerBook[],
  email?: string,
): Promise<void> {
  const db = await openDB(dbNameForEmail(email));
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      for (const b of books) store.put(b);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}
