import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildPaymentReminderMessage,
  buildUpiPaymentUri,
  formatCompactAmountFromMinor,
  formatUpiAmountFromMinor,
  generateUpiQrDataUrl,
  getInvoiceUpiUri,
  hasDuplicateUtr,
  isValidUpiId,
} from "../src/core/upi.ts";
import { buildInvoicePDF } from "../src/core/pdf.ts";
import { buildStockMovements } from "../src/core/stockLedger.ts";
import { addOrUpdateProduct, createBook, recordPurchase, recordSaleOrOrder, returnSale } from "../src/core/ledger.ts";
import type { BusinessProfile, Transaction } from "../src/core/types.ts";

function makeProfile(extra?: Partial<BusinessProfile>): BusinessProfile {
  return {
    id: "biz_1",
    name: "Demo Mart",
    businessType: "Retail",
    currency: "INR",
    taxEnabled: false,
    upiId: "demomart@okaxis",
    upiPayeeName: "Demo Mart",
    upiQrEnabled: true,
    showUpiId: true,
    paymentInstructions: "Pay exact due amount",
    updatedAt: "2026-12-31T00:00:00Z",
    ...extra,
  };
}

function makeSaleTx(totalMinor: number, paidMinor: number, status: Transaction["status"] = "Credit"): Transaction {
  return {
    id: "tx_1",
    type: "Sale",
    number: "INV-2026-001",
    date: "2026-12-31",
    lines: [
      {
        productId: "p1",
        productName: "Sample Item",
        qty: 1,
        unitPriceMinor: totalMinor,
        unitCostMinor: Math.round(totalMinor / 2),
        discountMinor: 0,
        taxRate: 0,
      },
    ],
    subtotalMinor: totalMinor,
    discountMinor: 0,
    taxMinor: 0,
    shippingChargedMinor: 0,
    courierCostMinor: 0,
    commissionMinor: 0,
    packagingCostMinor: 0,
    totalMinor,
    paidMinor,
    cogsMinor: Math.round(totalMinor / 2),
    account: "UPI",
    status,
    note: "",
    createdAt: "2026-12-31T00:00:00Z",
    updatedAt: "2026-12-31T00:00:00Z",
  };
}

describe("UPI Invoice QR Payments", () => {
  it("validates UPI IDs and formats exact decimal INR amounts from minor units", () => {
    assert.equal(isValidUpiId("demomart@okaxis"), true);
    assert.equal(isValidUpiId("shop.name-1@ybl"), true);
    assert.equal(isValidUpiId("invalid-upi"), false);
    assert.equal(isValidUpiId(""), false);

    assert.equal(formatUpiAmountFromMinor(250_000), "2500.00");
    assert.equal(formatUpiAmountFromMinor(200_000), "2000.00");
    assert.equal(formatUpiAmountFromMinor(5005), "50.05");
    assert.equal(formatUpiAmountFromMinor(0), "0.00");
  });

  it("builds URL-encoded UPI URI for unpaid and partial invoices and hides QR when paid or returned", () => {
    const profile = makeProfile();

    // ₹2,500 invoice, ₹0 paid -> QR for ₹2,500.00
    const u1 = getInvoiceUpiUri(profile, makeSaleTx(250_000, 0, "Credit"));
    assert.equal(
      u1,
      "upi://pay?pa=demomart%40okaxis&pn=Demo%20Mart&am=2500.00&cu=INR&tn=INV-2026-001",
    );

    // ₹2,500 invoice, ₹500 paid -> QR for ₹2,000.00
    const u2 = getInvoiceUpiUri(profile, makeSaleTx(250_000, 50_000, "Partial"));
    assert.equal(
      u2,
      "upi://pay?pa=demomart%40okaxis&pn=Demo%20Mart&am=2000.00&cu=INR&tn=INV-2026-001",
    );

    // ₹2,500 invoice, ₹2,500 paid -> NO QR
    assert.equal(getInvoiceUpiUri(profile, makeSaleTx(250_000, 250_000, "Paid")), null);

    // Returned sale -> NO QR
    assert.equal(getInvoiceUpiUri(profile, makeSaleTx(250_000, 0, "Returned")), null);

    // Disabled toggle -> NO QR
    assert.equal(
      getInvoiceUpiUri(makeProfile({ upiQrEnabled: false }), makeSaleTx(250_000, 0, "Credit")),
      null,
    );
  });

  it("generates real PNG QR data URLs and embeds QR inside invoice PDF cleanly", async () => {
    const uri = buildUpiPaymentUri({
      upiId: "demomart@okaxis",
      payeeName: "Demo Mart",
      amountMinor: 200_000,
      invoiceRef: "INV-001",
    });
    assert.ok(uri);
    const qr = await generateUpiQrDataUrl(uri);
    assert.ok(qr.startsWith("data:image/png;base64,"));
    assert.ok(qr.length > 200);

    const doc = await buildInvoicePDF(makeProfile(), makeSaleTx(250_000, 50_000, "Partial"));
    const pdfBytes = doc.output("arraybuffer");
    assert.ok(pdfBytes.byteLength > 2000);
  });

  it("detects duplicate UTR references safely", () => {
    const book = createBook({ name: "Demo Mart", currency: "INR" });
    book.transactions = [
      {
        ...makeSaleTx(50_000, 50_000, "Paid"),
        orderRef: "UTR123456789",
      },
    ];
    assert.equal(hasDuplicateUtr(book, "UTR123456789"), true);
    assert.equal(hasDuplicateUtr(book, "utr123456789"), true);
    assert.equal(hasDuplicateUtr(book, "UTR999999999"), false);
  });

  it("formats compact amounts and builds clean WhatsApp reminders with conditional UPI and bank details", () => {
    assert.equal(formatCompactAmountFromMinor(125000), "1250");
    assert.equal(formatCompactAmountFromMinor(125050), "1250.50");

    const withBoth = buildPaymentReminderMessage({
      businessName: "Demo Mart",
      customerName: "Asha",
      invoiceNumbers: ["INV-42"],
      amountFormatted: "₹1,250.00",
      invoiceDate: "2026-12-30",
      profile: makeProfile({
        bankEnabled: true,
        bankName: "HDFC Bank",
        bankAccountHolder: "Demo Mart Pvt Ltd",
        bankAccountNumber: "50100123456789",
        bankIfsc: "HDFC0001234",
      }),
      hasQrAttached: true,
    });
    assert.ok(withBoth.includes("*Payment Reminder — Demo Mart*"));
    assert.ok(withBoth.includes("Scan the attached QR code"));
    assert.ok(withBoth.includes("demomart@okaxis"));
    assert.ok(withBoth.includes("*Bank Transfer Details:*"));
    assert.ok(withBoth.includes("• IFSC: HDFC0001234"));
    assert.ok(!withBoth.includes("*Due Date:*"));

    const withoutBank = buildPaymentReminderMessage({
      businessName: "Demo Mart",
      customerName: "Asha",
      invoiceNumbers: ["INV-42"],
      amountFormatted: "₹1,250.00",
      profile: makeProfile({ bankEnabled: false }),
      hasQrAttached: false,
    });
    assert.ok(!withoutBank.includes("*Bank Transfer Details:*"));
    assert.ok(withoutBank.includes("*Pay via UPI:*"));
  });
});

describe("Stock Movement Ledger", () => {
  it("derives traceable purchase, sale, and return movements from transactions", () => {
    let book = createBook({ name: "Demo Mart", currency: "INR" });
    book = addOrUpdateProduct(book, {
      name: "Widget",
      sku: "WDG-1",
      category: "General",
      unit: "pcs",
      costMinor: 10_000,
      priceMinor: 20_000,
      stock: 0,
      minStock: 2,
      taxRate: 0,
    });
    const prod = book.products[0];
    book = recordPurchase(book, {
      date: "2026-12-30",
      lines: [
        {
          productId: prod.id,
          productName: prod.name,
          qty: 5,
          unitPriceMinor: 10_000,
          unitCostMinor: 10_000,
          discountMinor: 0,
          taxRate: 0,
        },
      ],
      paidMinor: 50_000,
      account: "Cash",
    });
    book = recordSaleOrOrder(book, {
      type: "Sale",
      channel: "In store",
      date: "2026-12-31",
      lines: [
        {
          productId: prod.id,
          productName: prod.name,
          qty: 2,
          unitPriceMinor: 20_000,
          unitCostMinor: 10_000,
          discountMinor: 0,
          taxRate: 0,
        },
      ],
      discountMinor: 0,
      paidMinor: 40_000,
      account: "UPI",
    });
    const saleId = book.transactions.find((t) => t.type === "Sale")!.id;
    book = returnSale(book, saleId);

    const movements = buildStockMovements(book);
    assert.equal(movements.length, 3);
    assert.ok(movements.some((m) => m.kind === "purchase" && m.qtyChange === 5));
    assert.ok(movements.some((m) => m.kind === "sale" && m.qtyChange === -2));
    assert.ok(movements.some((m) => m.kind === "return" && m.qtyChange === 2));
  });
});
