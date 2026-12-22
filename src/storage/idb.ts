import type { LedgerBook } from "../core/types.ts";

const STORE = "books";

export function dbNameForEmail(email?: string): string {
  const clean = email?.trim().toLowerCase();
  return clean ? `ledgerly:${clean}` : "ledgerly:local";
}

function openDB(name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(name, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function listLocalBooks(email?: string): Promise<LedgerBook[]> {
  const db = await openDB(dbNameForEmail(email));
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, "readonly");
      const req = tx.objectStore(STORE).getAll();
      req.onsuccess = () => resolve((req.result as LedgerBook[]) || []);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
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
