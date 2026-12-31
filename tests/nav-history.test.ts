import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { popNavRoute, pushNavRoute, type NavRoute } from "../src/core/navHistory.ts";

describe("Navigation History & Back Flows", () => {
  it("supports More -> Settings/Money/Support/About -> Back -> More", () => {
    for (const dest of ["Settings", "Money", "Support", "About"] as const) {
      let current: NavRoute = "Home";
      let stack: NavRoute[] = [];

      // Navigate Home -> More
      stack = pushNavRoute(stack, current, "More");
      current = "More";

      // Navigate More -> dest
      stack = pushNavRoute(stack, current, dest);
      current = dest;

      // Press Back -> returns to More
      const back1 = popNavRoute(stack);
      assert.equal(back1.previous, "More");
      current = back1.previous;
      stack = back1.stack;

      // Press Back -> returns to Home
      const back2 = popNavRoute(stack);
      assert.equal(back2.previous, "Home");
      assert.equal(back2.stack.length, 0);
    }
  });

  it("prevents duplicate consecutive entries and falls back safely to Home", () => {
    let stack: NavRoute[] = [];
    stack = pushNavRoute(stack, "Home", "Home");
    assert.deepEqual(stack, []);

    stack = pushNavRoute(stack, "Home", "More");
    stack = pushNavRoute(stack, "More", "More");
    assert.deepEqual(stack, ["Home"]);

    const emptyBack = popNavRoute([]);
    assert.equal(emptyBack.previous, "Home");
    assert.deepEqual(emptyBack.stack, []);
  });
});
