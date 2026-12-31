import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  resolveSwipeDirection,
  stepPrimaryTab,
} from "../src/core/swipeNav.ts";

describe("Mobile Horizontal Swipe Navigation", () => {
  it("moves forward on swipe left and backward on swipe right without wrapping", () => {
    const left = resolveSwipeDirection({
      startX: 280,
      startY: 200,
      endX: 120,
      endY: 210,
      durationMs: 220,
    });
    assert.equal(left, 1);

    const right = resolveSwipeDirection({
      startX: 100,
      startY: 200,
      endX: 260,
      endY: 205,
      durationMs: 220,
    });
    assert.equal(right, -1);

    // Tab progression Home -> Sales -> Purchases -> Stock -> More
    assert.equal(stepPrimaryTab("Home", 1), "Sales");
    assert.equal(stepPrimaryTab("Sales", 1), "Purchases");
    assert.equal(stepPrimaryTab("Purchases", 1), "Stock");
    assert.equal(stepPrimaryTab("Stock", 1), "More");
    // Boundary clamping (no wrap)
    assert.equal(stepPrimaryTab("More", 1), "More");
    assert.equal(stepPrimaryTab("Home", -1), "Home");
    assert.equal(stepPrimaryTab("More", -1), "Stock");
  });

  it("ignores vertical scrolls, short taps, slow drags, and cancelled touches", () => {
    // Vertical scroll
    assert.equal(
      resolveSwipeDirection({
        startX: 150,
        startY: 400,
        endX: 120,
        endY: 180,
        durationMs: 220,
      }),
      0,
    );

    // Short tap / tiny movement
    assert.equal(
      resolveSwipeDirection({
        startX: 150,
        startY: 200,
        endX: 125,
        endY: 202,
        durationMs: 120,
      }),
      0,
    );

    // Cancelled touch
    assert.equal(
      resolveSwipeDirection({
        startX: 280,
        startY: 200,
        endX: 80,
        endY: 200,
        durationMs: 200,
        cancelled: true,
      }),
      0,
    );

    // Too slow
    assert.equal(
      resolveSwipeDirection({
        startX: 280,
        startY: 200,
        endX: 80,
        endY: 200,
        durationMs: 900,
      }),
      0,
    );
  });
});
