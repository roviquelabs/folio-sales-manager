import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { resolveSwipeDirection } from "../src/core/swipeNav.ts";
import { mergeBooks } from "../src/core/sync.ts";
import { createBook } from "../src/core/ledger.ts";
import type { LedgerBook } from "../src/core/types.ts";

describe("Swipe Navigation Sensitivity & Velocity", () => {
  it("accepts a short intentional swipe (42px) and a fast flick (26px in 45ms)", () => {
    // Short intentional drag left (~42px)
    assert.equal(
      resolveSwipeDirection({
        startX: 200,
        startY: 200,
        endX: 158,
        endY: 205,
        durationMs: 220,
      }),
      1,
    );
    // Quick flick right (26px in 45ms => 0.58 px/ms)
    assert.equal(
      resolveSwipeDirection({
        startX: 100,
        startY: 200,
        endX: 126,
        endY: 202,
        durationMs: 45,
      }),
      -1,
    );
  });

  it("rejects slow tiny movements, vertical scrolls, and cancelled gestures", () => {
    // Too short and slow
    assert.equal(
      resolveSwipeDirection({
        startX: 200,
        startY: 200,
        endX: 182,
        endY: 200,
        durationMs: 260,
      }),
      0,
    );
    // Vertical scroll
    assert.equal(
      resolveSwipeDirection({
        startX: 200,
        startY: 300,
        endX: 165,
        endY: 200,
        durationMs: 180,
      }),
      0,
    );
    // Cancelled
    assert.equal(
      resolveSwipeDirection({
        startX: 250,
        startY: 200,
        endX: 100,
        endY: 200,
        durationMs: 120,
        cancelled: true,
      }),
      0,
    );
  });
});

describe("Two-Device Business Profile & Payment Details Sync", () => {
  it("syncs all UPI, bank transfer, international, and thank-you fields PC -> Mobile and Mobile -> PC", () => {
    const base = createBook({ name: "Sync Shop", currency: "INR" });

    // PC saves full payment details (newer updatedAt)
    const pcBook: LedgerBook = {
      ...base,
      rev: 3,
      profile: {
        ...base.profile,
        country: "India",
        upiQrEnabled: true,
        upiId: "syncshop@okaxis",
        upiPayeeName: "Sync Shop",
        showUpiId: true,
        bankEnabled: true,
        bankAccountHolder: "Sync Shop Pvt Ltd",
        bankName: "HDFC Bank",
        bankAccountNumber: "50100123456789",
        bankAccountType: "Current",
        bankIfsc: "HDFC0001234",
        bankBranch: "MG Road",
        bankSwift: "HDFCINBB",
        bankIban: "",
        bankRoutingCode: "",
        bankAddress: "Mumbai",
        paymentInstructions: "Mention invoice number",
        thankYouEnabled: true,
        thankYouMessage: "Thank you for choosing Sync Shop!",
        updatedAt: "2026-12-31T10:00:00.000Z",
      },
    };

    // Mobile still has older default profile with no payment details
    const mobileLocal: LedgerBook = {
      ...base,
      rev: 1,
      profile: {
        ...base.profile,
        updatedAt: "2026-12-30T08:00:00.000Z",
      },
    };

    // PC -> Mobile merge
    const pulledOnMobile = mergeBooks(mobileLocal, pcBook);
    assert.equal(pulledOnMobile.changed, true);
    assert.equal(pulledOnMobile.book.profile.upiQrEnabled, true);
    assert.equal(pulledOnMobile.book.profile.upiId, "syncshop@okaxis");
    assert.equal(pulledOnMobile.book.profile.bankEnabled, true);
    assert.equal(pulledOnMobile.book.profile.bankName, "HDFC Bank");
    assert.equal(pulledOnMobile.book.profile.bankIfsc, "HDFC0001234");
    assert.equal(pulledOnMobile.book.profile.bankSwift, "HDFCINBB");
    assert.equal(pulledOnMobile.book.profile.paymentInstructions, "Mention invoice number");
    assert.equal(pulledOnMobile.book.profile.thankYouMessage, "Thank you for choosing Sync Shop!");

    // Mobile updates instructions (partial profile) with newer updatedAt
    const mobileUpdated: LedgerBook = {
      ...pulledOnMobile.book,
      rev: pulledOnMobile.book.rev + 1,
      profile: {
        ...pulledOnMobile.book.profile,
        paymentInstructions: "Updated from mobile",
        bankIfsc: undefined, // simulate older/partial field
        updatedAt: "2026-12-31T11:00:00.000Z",
      },
    };

    // Mobile -> PC merge preserves bankIfsc from PC AND applies newer instruction from Mobile
    const pulledOnPc = mergeBooks(pcBook, mobileUpdated);
    assert.equal(pulledOnPc.changed, true);
    assert.equal(pulledOnPc.book.profile.paymentInstructions, "Updated from mobile");
    assert.equal(pulledOnPc.book.profile.bankIfsc, "HDFC0001234");
    assert.equal(pulledOnPc.book.profile.upiId, "syncshop@okaxis");
  });
});
