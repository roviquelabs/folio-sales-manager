import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import test from "node:test";
import { toMinor } from "../src/core/money.ts";
import { addOrUpdateProduct, createBook, recordSaleOrOrder } from "../src/core/ledger.ts";
import type { LedgerBook } from "../src/core/types.ts";
import { decodeCompact, encodeCompact } from "../src/storage/compact.ts";
import { computeFitSize, estimateDataUrlKB } from "../src/core/imageShrink.ts";
import {
  dbNameForEmail,
  listLocalBooks,
  saveLocalBook,
} from "../src/storage/idb.ts";
import {
  DRIVE_BACKUP_FOLDER,
  canonicalV2DriveName,
  isFolioBackupFileName,
  syncAllFromDrive,
  syncBookNow,
  type DriveFileMeta,
  type DriveTransport,
} from "../src/storage/drive.ts";

function makeMemoryDrive(): {
  cloud: DriveTransport;
  files: Map<string, { meta: DriveFileMeta; bytes: Uint8Array }>;
  ops: string[];
} {
  const files = new Map<string, { meta: DriveFileMeta; bytes: Uint8Array }>();
  const ops: string[] = [];
  let n = 0;

  const cloud: DriveTransport = {
    async listFiles() {
      return [...files.values()].map((x) => x.meta);
    },
    async upsertFile(_token, book, bytes, existingFileId) {
      const id = existingFileId || `f_${++n}`;
      ops.push(existingFileId ? `PATCH:${id}` : `POST:${id}`);
      const meta: DriveFileMeta = {
        id,
        name: canonicalV2DriveName(book.id, book.profile.name),
        size: String(bytes.byteLength),
        appProperties: {
          bookIdV2: book.id,
          syncFormat: "2",
          schemaVersion: String(book.version || 2),
          rev: String(book.rev),
          title: book.profile.name,
          updatedAt: book.updatedAt,
        },
      };
      files.set(id, { meta, bytes });
      return meta;
    },
    async downloadBytes(_token, fileId) {
      const found = files.get(fileId);
      if (!found) throw Error("Not found");
      return found.bytes;
    },
  };
  return { cloud, files, ops };
}

test("compact gzip encoding compresses significantly, validates checksum and supports password lock", async () => {
  let book = createBook({ name: "Apple Minimal", currency: "INR" });
  book = addOrUpdateProduct(book, {
    name: "Signature Item",
    sku: "SIG-01",
    category: "General",
    unit: "pcs",
    costMinor: toMinor("300"),
    priceMinor: toMinor("950"),
    taxRate: 0,
    stock: 100,
    minStock: 10,
  });
  const p = book.products[0];
  for (let i = 0; i < 20; i++) {
    book = recordSaleOrOrder(book, {
      type: "Sale",
      channel: i % 2 ? "Instagram" : "Ecommerce",
      orderRef: `REF-${i}`,
      lines: [
        {
          productId: p.id,
          productName: p.name,
          qty: 1,
          unitPriceMinor: p.priceMinor,
          unitCostMinor: p.costMinor,
          discountMinor: 0,
          taxRate: 0,
        },
      ],
      account: "UPI",
    });
  }

  const rawJsonLength = JSON.stringify([book]).length;
  const compact = await encodeCompact([book]);
  assert.ok(
    compact.byteLength < rawJsonLength * 0.4,
    `Expected compact (${compact.byteLength}B) < 40% of raw JSON (${rawJsonLength}B)`,
  );

  const [decoded] = await decodeCompact(compact);
  assert.equal(decoded.transactions.length, 20);
  assert.equal(decoded.id, book.id);

  // Tamper check
  const bad = new Uint8Array(compact);
  bad[bad.length - 4] ^= 0xff;
  await assert.rejects(decodeCompact(bad));

  // Password lock round-trip
  const locked = await encodeCompact([book], "Secret99");
  await assert.rejects(decodeCompact(locked, "WrongPass"));
  const [unlocked] = await decodeCompact(locked, "Secret99");
  assert.equal(unlocked.transactions.length, 20);
});

test("per-email IndexedDB isolates different Google users on the same device", async () => {
  const emailA = `alpha_${Date.now()}@gmail.com`;
  const emailB = `beta_${Date.now()}@gmail.com`;
  assert.notEqual(dbNameForEmail(emailA), dbNameForEmail(emailB));

  const bookA = createBook({ name: "Alpha Store" });
  await saveLocalBook(bookA, emailA);

  assert.equal((await listLocalBooks(emailA)).length, 1);
  assert.equal((await listLocalBooks(emailB)).length, 0);
});

test("direct Google Drive sync updates canonical file in-place and syncs across same-email devices", async () => {
  const { cloud, files, ops } = makeMemoryDrive();
  let devA: LedgerBook = createBook({ name: "Luxe Studio" });
  devA = addOrUpdateProduct(devA, {
    name: "Mist 30ml",
    sku: "M30",
    category: "Body",
    unit: "pcs",
    costMinor: toMinor("150"),
    priceMinor: toMinor("499"),
    taxRate: 0,
    stock: 20,
    minStock: 3,
  });

  const s1 = await syncBookNow(devA, "tok", cloud);
  assert.equal(s1.direction, "pushed");
  assert.equal(files.size, 1);
  assert.equal(DRIVE_BACKUP_FOLDER, "Folio Sales Manager Backup");
  const savedMeta = files.get(s1.fileId)?.meta;
  assert.ok(savedMeta?.name.startsWith("Folio Sync v2 - Luxe Studio"));
  assert.equal(isFolioBackupFileName(savedMeta?.name || ""), true);

  const prod = devA.products[0];
  devA = recordSaleOrOrder(devA, {
    type: "Sale",
    channel: "Instagram",
    orderRef: "IG-88",
    lines: [
      {
        productId: prod.id,
        productName: prod.name,
        qty: 2,
        unitPriceMinor: prod.priceMinor,
        unitCostMinor: prod.costMinor,
        discountMinor: 0,
        taxRate: 0,
      },
    ],
    account: "UPI",
  });

  const s2 = await syncBookNow(devA, "tok", cloud, s1.fileId);
  assert.equal(s2.direction, "pushed");
  assert.equal(s2.fileId, s1.fileId);
  assert.equal(files.size, 1);
  assert.deepEqual(ops, [`POST:${s1.fileId}`, `PATCH:${s1.fileId}`]);

  // Second device signs in with the same email and pulls directly
  const pulled = await syncAllFromDrive("tok", [], cloud);
  assert.equal(pulled.books.length, 1);
  assert.equal(pulled.books[0].transactions.length, 1);
  assert.equal(pulled.books[0].transactions[0].orderRef, "IG-88");
});

test("brand image helper computes compact logo and signature fit dimensions without upscaling", () => {
  assert.deepEqual(computeFitSize(2400, 1200, 360, 150), { width: 300, height: 150 });
  assert.deepEqual(computeFitSize(1200, 400, 320, 130), { width: 320, height: 107 });
  assert.deepEqual(computeFitSize(180, 90, 360, 150), { width: 180, height: 90 });
  assert.equal(estimateDataUrlKB("data:image/jpeg;base64," + "A".repeat(8192)), 6);
});
