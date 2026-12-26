import { migrateBookToV2 } from "../core/migration.ts";
import type { LedgerBook } from "../core/types.ts";

const enc = (s: string) => new TextEncoder().encode(s);
const dec = (b: Uint8Array) => new TextDecoder().decode(b);

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest("SHA-256", copy);
  return Array.from(new Uint8Array(digest), (x) =>
    x.toString(16).padStart(2, "0"),
  ).join("");
}

async function gzipBytes(bytes: Uint8Array): Promise<Uint8Array> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const stream = new Blob([copy])
    .stream()
    .pipeThrough(new CompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function gunzipBytes(bytes: Uint8Array): Promise<Uint8Array> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const stream = new Blob([copy])
    .stream()
    .pipeThrough(new DecompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function isGzip(bytes: Uint8Array): boolean {
  return bytes.byteLength >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
}

async function deriveAesKey(pass: string, salt: string): Promise<CryptoKey> {
  if (pass.length < 6) throw Error("Use a backup password of at least 6 characters");
  const base = await crypto.subtle.importKey("raw", enc(pass), "PBKDF2", false, [
    "deriveKey",
  ]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt: enc(salt), iterations: 300000 },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

/**
 * Compact `.lgz` format:
 * Plain mode gzips `{ v: 2, checksum, books }` directly (~75-85% smaller than JSON).
 * Locked mode gzips first, then wraps in AES-256-GCM.
 */
export async function encodeCompact(
  books: LedgerBook[],
  pass = "",
): Promise<Uint8Array> {
  if (!books.length) throw Error("Nothing to back up");
  const rawList = JSON.stringify(books);
  const checksum = await sha256Hex(enc(rawList));

  if (!pass) {
    return gzipBytes(enc(JSON.stringify({ v: 2, checksum, books })));
  }

  const compressed = await gzipBytes(enc(rawList));
  const buf = new Uint8Array(compressed.byteLength);
  buf.set(compressed);
  const salt = crypto.randomUUID();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    await deriveAesKey(pass, salt),
    buf,
  );
  return enc(
    JSON.stringify({
      v: 2,
      salt,
      iv: Array.from(iv),
      cipher: Array.from(new Uint8Array(cipher)),
    }),
  );
}

export async function decodeCompact(
  input: Uint8Array | ArrayBuffer | string,
  pass = "",
  options?: { skipMigration?: boolean },
): Promise<LedgerBook[]> {
  const bytes =
    typeof input === "string"
      ? enc(input)
      : input instanceof Uint8Array
        ? input
        : new Uint8Array(input);
  const text = dec(isGzip(bytes) ? await gunzipBytes(bytes) : bytes);
  const parsed = JSON.parse(text) as {
    v?: number;
    checksum?: string;
    books?: LedgerBook[];
    salt?: string;
    iv?: number[];
    cipher?: number[];
  };

  if (parsed.v !== 2) throw Error("Unsupported backup file");

  if (parsed.cipher && parsed.salt && parsed.iv) {
    if (!pass) throw Error("Enter the password to unlock this backup");
    const decrypted = new Uint8Array(
      await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: new Uint8Array(parsed.iv) },
        await deriveAesKey(pass, parsed.salt),
        new Uint8Array(parsed.cipher),
      ),
    );
    const plain = dec(isGzip(decrypted) ? await gunzipBytes(decrypted) : decrypted);
    const books = JSON.parse(plain) as LedgerBook[];
    if (!Array.isArray(books) || !books.length) throw Error("Backup is empty");
    return options?.skipMigration
      ? books
      : books.map((b) => migrateBookToV2(b).book);
  }

  if (!Array.isArray(parsed.books) || !parsed.books.length) {
    throw Error("Backup is empty");
  }
  const actual = await sha256Hex(enc(JSON.stringify(parsed.books)));
  if (actual !== parsed.checksum) throw Error("Backup file is corrupted");
  return options?.skipMigration
    ? parsed.books
    : parsed.books.map((b) => migrateBookToV2(b).book);
}
