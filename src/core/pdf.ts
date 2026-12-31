import { jsPDF } from "jspdf";
import { fromMinor } from "./money.ts";
import { generateUpiQrDataUrl, getInvoiceUpiUri } from "./upi.ts";
import type { BusinessProfile, Party, Transaction } from "./types.ts";

function formatDisplayDate(isoDate: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : isoDate;
}

function detectImageFormat(dataUrl: string): "PNG" | "JPEG" {
  return dataUrl.startsWith("data:image/jpeg") ||
    dataUrl.startsWith("data:image/jpg")
    ? "JPEG"
    : "PNG";
}

function fitImageBox(
  doc: jsPDF,
  dataUrl: string,
  maxW: number,
  maxH: number,
): { w: number; h: number } {
  try {
    const props = doc.getImageProperties(dataUrl);
    if (props.width > 0 && props.height > 0) {
      const scale = Math.min(maxW / props.width, maxH / props.height);
      return { w: props.width * scale, h: props.height * scale };
    }
  } catch {
    // Fall back to default box when image properties are unavailable
  }
  return { w: maxW, h: maxH };
}

function resolveBrandMeta(profile: BusinessProfile) {
  return {
    address: profile.address?.trim() || "",
    phone: profile.phone?.trim() || "",
    instagram: profile.instagram?.trim() || "",
    ownerName: profile.ownerName?.trim() || "",
  };
}

export async function buildInvoicePDF(
  profile: BusinessProfile,
  tx: Transaction,
  party?: Party,
): Promise<jsPDF> {
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const ccy = profile.currency || "INR";
  const brand = resolveBrandMeta(profile);
  const left = 44;
  const right = 551;
  const contentW = right - left;

  // Top Header: Custom Business Logo (left) or clean Business Name typography fallback
  const logoData = profile.logoDataUrl?.trim() || null;
  let logoPlaced = false;
  if (logoData) {
    try {
      const { w, h } = fitImageBox(doc, logoData, 136, 56);
      const yOffset = 42 + Math.max(0, (56 - h) / 2);
      doc.addImage(logoData, detectImageFormat(logoData), left, yOffset, w, h);
      logoPlaced = true;
    } catch {
      logoPlaced = false;
    }
  }
  if (!logoPlaced) {
    doc.setTextColor(29, 29, 31);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(20);
    const nameLines = doc.splitTextToSize(
      profile.name.trim().toUpperCase(),
      280,
    ) as string[];
    doc.text(nameLines.slice(0, 2), left, nameLines.length > 1 ? 62 : 72);
  }

  doc.setTextColor(29, 29, 31);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(23);
  doc.text(tx.type === "Order" ? "SALES ORDER" : "INVOICE", right, 66, {
    align: "right",
  });

  // Status badge pill under INVOICE title
  const statusText = tx.status.toUpperCase();
  doc.setFontSize(8);
  const pillW = Math.max(48, doc.getTextWidth(statusText) + 18);
  const pillX = right - pillW;
  const pillFill: [number, number, number] =
    tx.status === "Paid"
      ? [232, 246, 236]
      : tx.status === "Returned"
        ? [253, 236, 234]
        : [242, 242, 247];
  const pillInk: [number, number, number] =
    tx.status === "Paid"
      ? [24, 121, 56]
      : tx.status === "Returned"
        ? [185, 45, 38]
        : [72, 72, 74];
  doc.setFillColor(...pillFill);
  doc.roundedRect(pillX, 76, pillW, 17, 4, 4, "F");
  doc.setTextColor(...pillInk);
  doc.text(statusText, right - pillW / 2, 87.5, { align: "center" });

  // Header divider
  doc.setDrawColor(216, 216, 220);
  doc.setLineWidth(0.8);
  doc.line(left, 110, right, 110);

  // Two-column FROM & INVOICE DETAILS
  const sectionY = 132;
  doc.setFontSize(8);
  doc.setTextColor(110, 110, 115);
  doc.setFont("helvetica", "bold");
  doc.text("FROM", left, sectionY);

  doc.setTextColor(29, 29, 31);
  doc.setFontSize(11.5);
  doc.text(profile.name, left, sectionY + 19);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.2);
  doc.setTextColor(68, 68, 72);
  let fromY = sectionY + 35;
  if (brand.address) {
    const addrLines = doc.splitTextToSize(brand.address, 250) as string[];
    doc.text(addrLines.slice(0, 2), left, fromY);
    fromY += addrLines.slice(0, 2).length * 13.5;
  }
  if (brand.phone) {
    doc.text(`Phone: ${brand.phone}`, left, fromY);
    fromY += 13.5;
  }
  if (brand.instagram) {
    doc.text(`Instagram: ${brand.instagram}`, left, fromY);
    fromY += 13.5;
  }
  if (profile.taxId) {
    doc.text(`GSTIN: ${profile.taxId}`, left, fromY);
    fromY += 13.5;
  }

  // Right card: INVOICE DETAILS
  const cardX = 336;
  const cardW = right - cardX;
  const detailRows: Array<[string, string]> = [
    ["Invoice No", tx.number],
    ["Date", formatDisplayDate(tx.date)],
    ["Order Ref", tx.orderRef || tx.channel || "Direct"],
  ];
  if (tx.orderRef && tx.channel) {
    detailRows.push(["Channel", tx.channel]);
  }
  detailRows.push(["Payment", `${tx.account} · ${tx.status}`]);

  const cardH = 28 + detailRows.length * 16 + 8;
  doc.setFillColor(248, 248, 250);
  doc.setDrawColor(229, 229, 234);
  doc.roundedRect(cardX, sectionY - 10, cardW, cardH, 6, 6, "FD");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.setTextColor(110, 110, 115);
  doc.text("INVOICE DETAILS", cardX + 12, sectionY + 6);

  let detY = sectionY + 23;
  doc.setFontSize(9.2);
  for (const [label, val] of detailRows) {
    doc.setFont("helvetica", "normal");
    doc.setTextColor(110, 110, 115);
    doc.text(label, cardX + 12, detY);
    doc.setFont("helvetica", label === "Invoice No" ? "bold" : "normal");
    doc.setTextColor(29, 29, 31);
    doc.text(val, right - 12, detY, { align: "right" });
    detY += 16;
  }

  const divider2Y = Math.max(fromY + 8, sectionY - 10 + cardH + 14);
  doc.setDrawColor(216, 216, 220);
  doc.line(left, divider2Y, right, divider2Y);

  // BILL TO
  const billY = divider2Y + 22;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.setTextColor(110, 110, 115);
  doc.text("BILL TO", left, billY);

  doc.setTextColor(29, 29, 31);
  doc.setFontSize(12);
  doc.text(tx.partyName || "Walk-in Customer", left, billY + 19);

  const billMeta = [
    tx.partyPhone || party?.phone ? `Phone: ${tx.partyPhone || party?.phone}` : "",
    party?.address || "",
  ]
    .filter(Boolean)
    .join("  ·  ");
  if (billMeta) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9.2);
    doc.setTextColor(72, 72, 74);
    const billLines = doc.splitTextToSize(billMeta, 420) as string[];
    doc.text(billLines.slice(0, 2), left, billY + 35);
  }

  // Dark Table Header Bar
  let y = billY + (billMeta ? 60 : 40);
  doc.setFillColor(34, 34, 34);
  doc.roundedRect(left, y, contentW, 28, 3, 3, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.setTextColor(255, 255, 255);
  doc.text("#", left + 10, y + 17.5);
  doc.text("Product", left + 32, y + 17.5);
  doc.text("Qty", 352, y + 17.5, { align: "right" });
  doc.text(`Rate (${ccy})`, 446, y + 17.5, { align: "right" });
  doc.text("Amount", right - 10, y + 17.5, { align: "right" });

  // Line items (at least 3 rows for clean balanced layout)
  y += 28;
  const totalQty = tx.lines.reduce((sum, l) => sum + l.qty, 0);
  const minRows = Math.max(tx.lines.length, 3);
  for (let i = 0; i < minRows; i++) {
    const line = tx.lines[i];
    const wrappedName = line
      ? (doc.splitTextToSize(line.productName, 240) as string[]).slice(0, 2)
      : [];
    const hasLineDiscount = !!line && line.discountMinor > 0;
    const rowH = Math.max(
      32,
      wrappedName.length * 13 + (hasLineDiscount ? 12 : 0) + 18,
    );

    if (y + rowH > 720) {
      doc.addPage();
      y = 48;
    }

    if (i % 2 === 1) {
      doc.setFillColor(250, 250, 252);
      doc.rect(left, y, contentW, rowH, "F");
    }

    if (line) {
      const net = Math.max(
        0,
        Math.round(line.qty * line.unitPriceMinor) - line.discountMinor,
      );
      doc.setFont("helvetica", "normal");
      doc.setFontSize(9.5);
      doc.setTextColor(110, 110, 115);
      doc.text(String(i + 1), left + 10, y + 20);

      doc.setTextColor(29, 29, 31);
      doc.text(wrappedName, left + 32, y + 20);
      if (hasLineDiscount) {
        doc.setFontSize(8);
        doc.setTextColor(110, 110, 115);
        doc.text(
          `Discount: -${ccy} ${fromMinor(line.discountMinor)}`,
          left + 32,
          y + 20 + wrappedName.length * 13,
        );
      }

      doc.setFontSize(9.5);
      doc.setTextColor(29, 29, 31);
      doc.text(String(line.qty), 352, y + 20, { align: "right" });
      doc.text(fromMinor(line.unitPriceMinor), 446, y + 20, { align: "right" });
      doc.setFont("helvetica", "bold");
      doc.text(fromMinor(net), right - 10, y + 20, { align: "right" });
    }

    doc.setDrawColor(229, 229, 234);
    doc.line(left, y + rowH, right, y + rowH);
    y += rowH;
  }

  // Totals block
  if (y + 180 > 780) {
    doc.addPage();
    y = 48;
  }

  const totStartY = y + 24;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(110, 110, 115);
  doc.text(
    `Items: ${tx.lines.length}  ·  Total Qty: ${totalQty}`,
    left,
    totStartY,
  );

  let totY = totStartY;
  const totLabelX = 356;
  const totValX = right - 10;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.setTextColor(72, 72, 74);
  doc.text("Subtotal", totLabelX, totY);
  doc.setTextColor(29, 29, 31);
  doc.text(fromMinor(tx.subtotalMinor), totValX, totY, { align: "right" });

  if (tx.discountMinor > 0) {
    totY += 19;
    doc.setTextColor(72, 72, 74);
    doc.text("Discount", totLabelX, totY);
    doc.setTextColor(29, 29, 31);
    doc.text("-" + fromMinor(tx.discountMinor), totValX, totY, {
      align: "right",
    });
  }
  if (tx.shippingChargedMinor > 0) {
    totY += 19;
    doc.setTextColor(72, 72, 74);
    doc.text("Shipping", totLabelX, totY);
    doc.setTextColor(29, 29, 31);
    doc.text(fromMinor(tx.shippingChargedMinor), totValX, totY, {
      align: "right",
    });
  }
  if (tx.taxMinor > 0) {
    totY += 19;
    doc.setTextColor(72, 72, 74);
    doc.text("Tax", totLabelX, totY);
    doc.setTextColor(29, 29, 31);
    doc.text(fromMinor(tx.taxMinor), totValX, totY, { align: "right" });
  }

  totY += 13;
  doc.setDrawColor(216, 216, 220);
  doc.line(totLabelX, totY, right, totY);

  totY += 22;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(12.5);
  doc.setTextColor(29, 29, 31);
  doc.text("Total", totLabelX, totY);
  doc.text(`${ccy} ${fromMinor(tx.totalMinor)}`, totValX, totY, {
    align: "right",
  });

  const balanceMinor = Math.max(0, tx.totalMinor - tx.paidMinor);
  if (tx.status !== "Returned" && balanceMinor > 0) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9.5);
    if (tx.paidMinor > 0) {
      totY += 18;
      doc.setTextColor(72, 72, 74);
      doc.text("Paid", totLabelX, totY);
      doc.setTextColor(29, 29, 31);
      doc.text(fromMinor(tx.paidMinor), totValX, totY, { align: "right" });
    }
    totY += 18;
    doc.setFont("helvetica", "bold");
    doc.setTextColor(185, 45, 38);
    doc.text("Balance Due", totLabelX, totY);
    doc.text(`${ccy} ${fromMinor(balanceMinor)}`, totValX, totY, {
      align: "right",
    });
  }

  // Footer: Payment details (left) + Owner signature (right)
  const footerTop = Math.max(totY + 46, 682);
  doc.setDrawColor(216, 216, 220);
  doc.line(left, footerTop, right, footerTop);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(72, 72, 74);
  doc.text("PAYMENT DETAILS / NOTES", left, footerTop + 22);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(92, 92, 96);
  const payText = [
    `${tx.account} · ${tx.status}`,
    profile.paymentDetails,
    profile.paymentInstructions,
    tx.note,
  ]
    .filter(Boolean)
    .join(" · ");
  const payLines = doc.splitTextToSize(payText, 240) as string[];
  // Configured bank transfer details (supports domestic India & international transfers)
  const bankLines: string[] = [];
  if (profile.bankEnabled) {
    if (profile.bankAccountHolder) bankLines.push(`A/C Holder: ${profile.bankAccountHolder}`);
    if (profile.bankName) bankLines.push(`Bank: ${profile.bankName}`);
    if (profile.bankAccountNumber) {
      bankLines.push(
        `A/C No: ${profile.bankAccountNumber}${profile.bankAccountType ? ` (${profile.bankAccountType})` : ""}`,
      );
    }
    if (profile.bankIfsc) bankLines.push(`IFSC: ${profile.bankIfsc}`);
    if (profile.bankBranch) bankLines.push(`Branch: ${profile.bankBranch}`);
    if (profile.bankIban) bankLines.push(`IBAN: ${profile.bankIban}`);
    if (profile.bankSwift) bankLines.push(`SWIFT/BIC: ${profile.bankSwift}`);
    if (profile.bankRoutingCode) bankLines.push(`Routing/Sort: ${profile.bankRoutingCode}`);
    if (profile.bankAddress) bankLines.push(`Bank Addr: ${profile.bankAddress}`);
  }
  const combinedPayLines = [...bankLines, ...payLines.slice(0, 2)].slice(0, 6);
  doc.text(combinedPayLines, left, footerTop + 37);

  // Dynamic UPI Payment QR for unpaid / partially paid INR invoices (omitted for non-INR or paid/returned)
  const upiUri = getInvoiceUpiUri(profile, tx);
  if (upiUri) {
    try {
      const qrDataUrl = await generateUpiQrDataUrl(upiUri);
      const qrSize = 68;
      const qrX = 332;
      const qrY = footerTop + 10;
      doc.addImage(qrDataUrl, "PNG", qrX, qrY, qrSize, qrSize);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(7);
      doc.setTextColor(29, 29, 31);
      doc.text("SCAN TO PAY (UPI)", qrX + qrSize / 2, qrY + qrSize + 8, { align: "center" });
      let captionY = qrY + qrSize + 15;
      if (profile.showUpiId !== false && profile.upiId) {
        doc.setFont("helvetica", "normal");
        doc.setFontSize(6.5);
        doc.setTextColor(92, 92, 96);
        doc.text(profile.upiId.trim(), qrX + qrSize / 2, captionY, { align: "center" });
        captionY += 7;
      }
      doc.setFont("helvetica", "normal");
      doc.setFontSize(6);
      doc.setTextColor(138, 138, 142);
      doc.text("Powered by Folio", qrX + qrSize / 2, captionY, { align: "center" });
    } catch {
      // Ignore QR render errors without failing invoice PDF generation
    }
  } else if (tx.type === "Sale" && tx.status !== "Returned" && tx.totalMinor - tx.paidMinor <= 0) {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.5);
    doc.setTextColor(40, 167, 69);
    doc.text("PAID IN FULL", 366, footerTop + 42, { align: "center" });
  }

  let footerLeftY = footerTop + 98;
  if (combinedPayLines.length > 0) {
    const payBottomY = footerTop + 37 + (combinedPayLines.length - 1) * 10.5;
    footerLeftY = Math.max(footerLeftY, payBottomY + 14);
  }

  if (profile.thankYouEnabled !== false) {
    const safeBizName = profile.name?.trim() || "our business";
    const thankYouText =
      profile.thankYouMessage?.trim() ||
      `Thank you for choosing ${safeBizName}. We truly appreciate your business.`;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    doc.setTextColor(29, 29, 31);
    const wrappedThank = (doc.splitTextToSize(thankYouText, 275) as string[]).slice(0, 2);
    doc.text(wrappedThank, left, footerLeftY);
    footerLeftY += wrappedThank.length * 10.5 + 4;
  }

  const footerMeta = [brand.instagram, brand.phone, brand.address]
    .filter(Boolean)
    .join("  ·  ");
  if (footerMeta) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(110, 110, 115);
    const wrappedMeta = (doc.splitTextToSize(footerMeta, 275) as string[]).slice(0, 2);
    doc.text(wrappedMeta, left, footerLeftY);
  }

  // Authority signature on bottom right (only drawn when uploaded; otherwise kept blank)
  const sigData = profile.signatureDataUrl?.trim() || null;
  if (sigData) {
    try {
      const { w, h } = fitImageBox(doc, sigData, 114, 46);
      const sigX = right - w;
      const sigY = footerTop + Math.max(8, 56 - h);
      doc.addImage(sigData, detectImageFormat(sigData), sigX, sigY, w, h);
    } catch {
      // Ignore invalid custom signature image
    }
  }
  doc.setDrawColor(200, 200, 206);
  doc.line(422, footerTop + 62, right, footerTop + 62);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(92, 92, 96);
  doc.text(
    brand.ownerName
      ? `${brand.ownerName} · Authorized Signatory`
      : "Authorized Signatory",
    right,
    footerTop + 76,
    { align: "right" },
  );

  return doc;
}

export async function downloadInvoicePDF(
  profile: BusinessProfile,
  tx: Transaction,
  party?: Party,
) {
  const doc = await buildInvoicePDF(profile, tx, party);
  doc.save(`${tx.number}.pdf`);
}

export async function printInvoicePDF(
  profile: BusinessProfile,
  tx: Transaction,
  party?: Party,
): Promise<"printed" | "downloaded"> {
  const doc = await buildInvoicePDF(profile, tx, party);
  const blob = doc.output("blob");
  const url = URL.createObjectURL(blob);
  const win = typeof window !== "undefined" ? window.open(url, "_blank", "noopener,noreferrer") : null;
  if (!win) {
    doc.save(`${tx.number}.pdf`);
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    return "downloaded";
  }
  win.addEventListener("load", () => {
    try {
      win.focus();
      win.print();
    } catch {
      // user can still print from PDF viewer toolbar
    }
  });
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return "printed";
}

export async function shareInvoicePDF(
  profile: BusinessProfile,
  tx: Transaction,
  party?: Party,
): Promise<"shared" | "downloaded" | "cancelled"> {
  const doc = await buildInvoicePDF(profile, tx, party);
  const blob = doc.output("blob");
  const fileName = `${tx.number}.pdf`;
  const nav = typeof navigator !== "undefined" ? navigator : undefined;
  if (nav && typeof File !== "undefined" && typeof nav.share === "function") {
    const file = new File([blob], fileName, { type: "application/pdf" });
    const canShare =
      typeof nav.canShare === "function" ? nav.canShare({ files: [file] }) : true;
    if (canShare) {
      try {
        await nav.share({
          title: `Invoice ${tx.number}`,
          text: `Invoice ${tx.number} from ${profile.name}`,
          files: [file],
        });
        return "shared";
      } catch (err) {
        if ((err as Error)?.name === "AbortError") {
          return "cancelled";
        }
      }
    }
  }
  doc.save(fileName);
  return "downloaded";
}
