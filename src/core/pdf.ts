import { jsPDF } from "jspdf";
import { fromMinor } from "./money.ts";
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

async function fetchPublicImageDataUrl(path: string): Promise<string | null> {
  if (typeof fetch === "undefined" || typeof FileReader === "undefined") {
    return null;
  }
  try {
    const res = await fetch(path);
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => resolve("");
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

async function loadLogoDataUrl(
  profile: BusinessProfile,
  isOdour: boolean,
): Promise<string | null> {
  if (profile.logoDataUrl) return profile.logoDataUrl;
  if (isOdour) return fetchPublicImageDataUrl("/brand-logo.png");
  return null;
}

async function loadSignatureDataUrl(
  profile: BusinessProfile,
): Promise<string | null> {
  if (profile.signatureDataUrl) return profile.signatureDataUrl;
  return fetchPublicImageDataUrl("/owner-signature.png");
}

function resolveBrandMeta(profile: BusinessProfile) {
  const isOdour = /odour|\boe\b/i.test(profile.name);
  return {
    isOdour,
    address:
      profile.address?.trim() ||
      (isOdour ? "Odour Elixirs, Dhoraji - 360410" : ""),
    phone: profile.phone?.trim() || (isOdour ? "+91 9427868790" : ""),
    instagram: profile.instagram?.trim() || (isOdour ? "@odourelixirs" : ""),
    ownerName: profile.ownerName?.trim() || (isOdour ? "Kashif Khatri" : ""),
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

  // Top Header: Brand Logo (left) + INVOICE & Status Pill (right)
  const logoData = await loadLogoDataUrl(profile, brand.isOdour);
  let logoPlaced = false;
  if (logoData) {
    try {
      // 1024x431 natural aspect ratio -> 132 x 55.5 pt
      doc.addImage(logoData, detectImageFormat(logoData), left, 42, 132, 55.5);
      logoPlaced = true;
    } catch {
      logoPlaced = false;
    }
  }
  if (!logoPlaced) {
    const words = profile.name.trim().split(/\s+/).filter(Boolean);
    doc.setTextColor(34, 34, 34);
    doc.setFont("helvetica", "bold");
    if (words.length === 2) {
      doc.setFontSize(26);
      doc.text(words[0].toUpperCase(), left, 64);
      doc.setFontSize(12);
      doc.text(words[1].toUpperCase().split("").join(" "), left, 81);
    } else {
      doc.setFontSize(22);
      doc.text(profile.name.toUpperCase(), left, 70);
    }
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
    tx.note,
  ]
    .filter(Boolean)
    .join(" · ");
  const payLines = doc.splitTextToSize(payText, 320) as string[];
  doc.text(payLines.slice(0, 2), left, footerTop + 37);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.5);
  doc.setTextColor(29, 29, 31);
  doc.text(`Thank you for choosing ${profile.name}.`, left, footerTop + 72);

  const footerMeta = [brand.instagram, brand.phone, brand.address]
    .filter(Boolean)
    .join("  ·  ");
  if (footerMeta) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(110, 110, 115);
    doc.text(footerMeta, left, footerTop + 88);
  }

  // Owner signature on bottom right (1024x438 aspect ratio -> 110 x 47 pt)
  const sigData = await loadSignatureDataUrl(profile);
  if (sigData) {
    try {
      doc.addImage(
        sigData,
        detectImageFormat(sigData),
        436,
        footerTop + 10,
        110,
        47,
      );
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
