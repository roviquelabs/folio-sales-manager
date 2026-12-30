import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { restoreGoogleSessionSilently } from "../src/storage/drive.ts";

describe("restoreGoogleSessionSilently", () => {
  it("returns null immediately when hintEmail is empty", async () => {
    const res = await restoreGoogleSessionSilently("");
    assert.equal(res, null);
  });

  it("returns null cleanly in non-browser environment without throwing", async () => {
    const res = await restoreGoogleSessionSilently("owner@example.com");
    assert.equal(res, null);
  });

  it("returns null when fetch fails or returns non-OK", async () => {
    const mockFetch: typeof fetch = async () =>
      new Response(JSON.stringify({ error: "invalid_token" }), { status: 401 });
    const res = await restoreGoogleSessionSilently("owner@example.com", mockFetch);
    assert.equal(res, null);
  });
});
