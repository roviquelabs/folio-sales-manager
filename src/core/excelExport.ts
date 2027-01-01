import {
  computeCustomerLedgers,
  computeSummary,
  computeSupplierLedgers,
} from "./ledger.ts";
import { fromMinor, todayISO } from "./money.ts";
import { normalizeChannel, type LedgerBook } from "./types.ts";

export type SheetCell = string | number | boolean | null | undefined;
export type ExcelSheetData = {
  name: string;
  headers: string[];
  rows: SheetCell[][];
};

function sanitizeSheetName(name: string): string {
  // Excel sheet names: max 31 chars, cannot contain \ / ? * [ ] :
  const clean = name.replace(/[\\/?*[\]:]/g, " ").trim().slice(0, 31);
  return clean || "Sheet";
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function safeSpreadsheetText(raw: string): string {
  // Strip control chars disallowed in XML 1.0
  // eslint-disable-next-line no-control-regex
  const cleaned = raw.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "");
  // Prevent Excel formula injection when opening user-entered text
  if (/^[=+\-@\t\r]/.test(cleaned)) {
    return `'${cleaned}`;
  }
  return cleaned;
}

function colLetters(index0: number): string {
  let n = index0 + 1;
  let out = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function buildWorksheetXml(sheet: ExcelSheetData): string {
  const allRows: SheetCell[][] = [sheet.headers, ...sheet.rows];
  const colWidths = sheet.headers.map((h, colIdx) => {
    let maxLen = h.length;
    for (let r = 0; r < sheet.rows.length; r++) {
      const val = sheet.rows[r][colIdx];
      if (val === null || val === undefined) continue;
      const len = String(val).length;
      if (len > maxLen) maxLen = len;
    }
    return Math.min(42, Math.max(10, maxLen + 3));
  });

  const colsXml = colWidths
    .map(
      (w, idx) =>
        `<col min="${idx + 1}" max="${idx + 1}" width="${w}" customWidth="1"/>`,
    )
    .join("");

  const rowsXml = allRows
    .map((cells, rowIdx0) => {
      const rowNum = rowIdx0 + 1;
      const isHeader = rowIdx0 === 0;
      const cellsXml = cells
        .map((cell, colIdx0) => {
          if (cell === null || cell === undefined || cell === "") return "";
          const ref = `${colLetters(colIdx0)}${rowNum}`;
          const styleAttr = isHeader ? ` s="1"` : "";
          if (!isHeader && typeof cell === "number" && Number.isFinite(cell)) {
            return `<c r="${ref}" t="n"${styleAttr}><v>${cell}</v></c>`;
          }
          if (!isHeader && typeof cell === "boolean") {
            return `<c r="${ref}" t="inlineStr"${styleAttr}><is><t>${cell ? "Yes" : "No"}</t></is></c>`;
          }
          const text = escapeXml(safeSpreadsheetText(String(cell)));
          return `<c r="${ref}" t="inlineStr"${styleAttr}><is><t xml:space="preserve">${text}</t></is></c>`;
        })
        .join("");
      return `<row r="${rowNum}"${isHeader ? ' ht="22" customHeight="1"' : ""}>${cellsXml}</row>`;
    })
    .join("");

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetViews>
    <sheetView workbookViewId="0">
      <pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>
    </sheetView>
  </sheetViews>
  <cols>${colsXml}</cols>
  <sheetData>${rowsXml}</sheetData>
</worksheet>`;
}

// --- Pure zero-dependency ZIP (STORE method) with CRC-32 ---
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    c = CRC32_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function buildZip(files: Array<{ name: string; content: string }>): Uint8Array {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const file of files) {
    const nameBytes = encoder.encode(file.name);
    const dataBytes = encoder.encode(file.content);
    const crc = crc32(dataBytes);
    const size = dataBytes.length;

    // Local file header (30 bytes + name)
    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true); // signature
    lv.setUint16(4, 20, true); // version needed
    lv.setUint16(6, 0x0800, true); // UTF-8 flag
    lv.setUint16(8, 0, true); // compression STORE
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    localHeader.set(nameBytes, 30);

    localParts.push(localHeader, dataBytes);

    // Central directory header (46 bytes + name)
    const cdHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(cdHeader.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    cdHeader.set(nameBytes, 46);
    centralParts.push(cdHeader);

    offset += localHeader.length + dataBytes.length;
  }

  const cdOffset = offset;
  let cdSize = 0;
  for (const part of centralParts) cdSize += part.length;

  const endRecord = new Uint8Array(22);
  const ev = new DataView(endRecord.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, cdOffset, true);
  ev.setUint16(20, 0, true);

  const totalLen = cdOffset + cdSize + endRecord.length;
  const out = new Uint8Array(totalLen);
  let pos = 0;
  for (const part of localParts) {
    out.set(part, pos);
    pos += part.length;
  }
  for (const part of centralParts) {
    out.set(part, pos);
    pos += part.length;
  }
  out.set(endRecord, pos);
  return out;
}

/** Builds a valid OOXML `.xlsx` workbook buffer containing all supplied sheets. */
export function buildXlsxBytes(sheets: ExcelSheetData[]): Uint8Array {
  const safeSheets = sheets.map((s) => ({
    ...s,
    name: sanitizeSheetName(s.name),
  }));

  const contentTypesOverrides = safeSheets
    .map(
      (_, i) =>
        `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
    )
    .join("");

  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  ${contentTypesOverrides}
</Types>`;

  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const sheetEntries = safeSheets
    .map(
      (s, i) =>
        `<sheet name="${escapeXml(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`,
    )
    .join("");

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>${sheetEntries}</sheets>
</workbook>`;

  const sheetRels = safeSheets
    .map(
      (_, i) =>
        `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`,
    )
    .join("");

  const workbookRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${sheetRels}
  <Relationship Id="rId${safeSheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  // Minimal clean styles: index 0 = normal, index 1 = bold shaded header
  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="2">
    <font><sz val="11"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
  </fonts>
  <fills count="3">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF1D4ED8"/></patternFill></fill>
  </fills>
  <borders count="1">
    <border><left/><right/><top/><bottom/><diagonal/></border>
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="2">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>
  </cellXfs>
</styleSheet>`;

  const files: Array<{ name: string; content: string }> = [
    { name: "[Content_Types].xml", content: contentTypes },
    { name: "_rels/.rels", content: rootRels },
    { name: "xl/workbook.xml", content: workbookXml },
    { name: "xl/_rels/workbook.xml.rels", content: workbookRels },
    { name: "xl/styles.xml", content: stylesXml },
    ...safeSheets.map((s, i) => ({
      name: `xl/worksheets/sheet${i + 1}.xml`,
      content: buildWorksheetXml(s),
    })),
  ];

  return buildZip(files);
}

function toNum(minor: number): number {
  return Number(fromMinor(minor));
}

/** Converts an entire LedgerBook into 8 structured Excel sheets. */
export function buildLedgerWorkbookSheets(book: LedgerBook): ExcelSheetData[] {
  const summary = computeSummary(book);
  const customers = computeCustomerLedgers(book);
  const suppliers = computeSupplierLedgers(book);

  const sales = book.transactions.filter(
    (t) => t.type === "Sale" || t.type === "Order",
  );
  const purchases = book.transactions.filter((t) => t.type === "Purchase");
  const expenses = book.transactions.filter((t) => t.type === "Expense");
  const payments = book.transactions.filter((t) => t.type === "Payment");

  return [
    {
      name: "Summary",
      headers: ["Metric", "Value"],
      rows: [
        ["Business Name", book.profile.name],
        ["Currency", book.profile.currency],
        ["Exported On", todayISO()],
        ["Total Revenue", toNum(summary.revenueMinor)],
        ["Gross Profit", toNum(summary.grossProfitMinor)],
        ["Net Profit", toNum(summary.netProfitMinor)],
        ["Total Expenses", toNum(summary.expensesMinor)],
        ["Receivable (Customers Due)", toNum(summary.receivableMinor)],
        ["Payable (Suppliers Due)", toNum(summary.payableMinor)],
        ["Inventory Value", toNum(summary.inventoryValueMinor)],
        ["Sales & Orders Count", sales.length],
        ["Purchases Count", purchases.length],
        ["Expenses Count", expenses.length],
        ["Payments Count", payments.length],
        ["Products Count", book.products.filter((p) => !p.archived).length],
        ["Customers Count", customers.length],
        ["Suppliers Count", suppliers.length],
      ],
    },
    {
      name: "Sales",
      headers: [
        "Date",
        "Invoice #",
        "Type",
        "Customer",
        "Phone",
        "Channel",
        "Order Ref",
        "Status",
        "Subtotal",
        "Discount",
        "Tax",
        "Shipping",
        "Total",
        "Paid",
        "Balance Due",
        "Account",
        "Note",
      ],
      rows: sales.map((t) => [
        t.date,
        t.number,
        t.type,
        t.partyName || "Walk-in",
        t.partyPhone || "",
        normalizeChannel(t.channel),
        t.orderRef || "",
        t.status,
        toNum(t.subtotalMinor),
        toNum(t.discountMinor),
        toNum(t.taxMinor),
        toNum(t.shippingChargedMinor),
        toNum(t.totalMinor),
        toNum(t.paidMinor),
        toNum(Math.max(0, t.totalMinor - t.paidMinor)),
        t.account,
        t.note || "",
      ]),
    },
    {
      name: "Purchases",
      headers: [
        "Date",
        "Bill #",
        "Supplier",
        "Phone",
        "Status",
        "Subtotal",
        "Discount",
        "Tax",
        "Total",
        "Paid",
        "Balance Due",
        "Account",
        "Note",
      ],
      rows: purchases.map((t) => [
        t.date,
        t.number,
        t.partyName || "",
        t.partyPhone || "",
        t.status,
        toNum(t.subtotalMinor),
        toNum(t.discountMinor),
        toNum(t.taxMinor),
        toNum(t.totalMinor),
        toNum(t.paidMinor),
        toNum(Math.max(0, t.totalMinor - t.paidMinor)),
        t.account,
        t.note || "",
      ]),
    },
    {
      name: "Expenses",
      headers: ["Date", "Ref #", "Category", "Amount", "Account", "Note"],
      rows: expenses.map((t) => [
        t.date,
        t.number,
        t.category || "General",
        toNum(t.totalMinor),
        t.account,
        t.note || "",
      ]),
    },
    {
      name: "Payments",
      headers: ["Date", "Ref #", "Kind", "Party", "Amount", "Account", "Note"],
      rows: payments.map((t) => [
        t.date,
        t.number,
        t.paymentKind || "Payment",
        t.partyName || "",
        toNum(t.paidMinor),
        t.account,
        t.note || "",
      ]),
    },
    {
      name: "Products",
      headers: [
        "Name",
        "Variant",
        "SKU",
        "Category",
        "Unit",
        "Purchase Cost",
        "Selling Price",
        "Tax %",
        "Current Stock",
        "Low-Stock Alert",
        "Track Stock",
        "Stock Value",
      ],
      rows: book.products
        .filter((p) => !p.archived)
        .map((p) => [
          p.name,
          p.variant || "",
          p.sku || "",
          p.category || "",
          p.unit || "pcs",
          toNum(p.costMinor),
          toNum(p.priceMinor),
          p.taxRate || 0,
          p.stock,
          p.minStock || 0,
          p.trackStock !== false,
          toNum(Math.round(Math.max(0, p.stock) * p.costMinor)),
        ]),
    },
    {
      name: "Customers",
      headers: [
        "Code",
        "Name",
        "Phone",
        "Email",
        "Address",
        "Orders",
        "Total Billed",
        "Paid",
        "Balance Due",
      ],
      rows: customers.map((c) => [
        c.customerCode,
        c.name,
        c.phone || "",
        c.email || "",
        c.address || "",
        c.orderCount,
        toNum(c.totalBilledMinor),
        toNum(c.paidMinor),
        toNum(c.balanceDueMinor),
      ]),
    },
    {
      name: "Suppliers",
      headers: [
        "Name",
        "Type",
        "Phone",
        "Email",
        "Address",
        "Total Purchased",
        "Paid",
        "Payable",
      ],
      rows: suppliers.map((s) => [
        s.name,
        s.kind,
        s.phone || "",
        s.email || "",
        s.address || "",
        toNum(s.totalPurchasedMinor),
        toNum(s.paidMinor),
        toNum(s.balanceDueMinor),
      ]),
    },
  ];
}

export function downloadLedgerExcel(book: LedgerBook): string {
  const sheets = buildLedgerWorkbookSheets(book);
  const bytes = buildXlsxBytes(sheets);
  const blob = new Blob([bytes as BlobPart], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const safeName =
    book.profile.name.replace(/[^\w\- ]+/g, "").trim() || "Business";
  const fileName = `Folio - ${safeName} - ${todayISO()}.xlsx`;
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return fileName;
}
