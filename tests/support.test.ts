import assert from "node:assert/strict";
import test from "node:test";
import {
  buildBugMailtoUrl,
  buildDiagnosticsSnapshot,
  buildGitHubIssueUrl,
  buildGmailComposeUrl,
  buildReportPayload,
  clearCapturedErrors,
  getCapturedErrors,
  recordDiagnosticError,
} from "../src/core/diagnostics.ts";
import {
  checkForUpdates,
  compareSemver,
  detectInstallTarget,
  isNewerVersion,
} from "../src/core/updates.ts";

test("semver comparison handles release tags accurately", () => {
  assert.equal(compareSemver("1.0.0", "1.0.0"), 0);
  assert.equal(compareSemver("1.1.0", "1.0.9"), 1);
  assert.equal(compareSemver("v2.0.0", "1.9.5"), 1);
  assert.equal(compareSemver("1.0.0", "1.0.1"), -1);
  assert.equal(isNewerVersion("1.2.0", "1.0.0"), true);
  assert.equal(isNewerVersion("1.0.0", "1.0.0"), false);
});

test("update checker detects newer versions from manifest and GitHub releases", async () => {
  const mockFetch = (async (url: string) => {
    if (String(url).includes("/version.json")) {
      return new Response(
        JSON.stringify({
          version: "1.2.0",
          releasedAt: "2026-12-25",
          notes: "Added batch PDF export",
          stores: {
            playStoreUrl: "https://play.google.com/store/apps/details?id=com.rovique.folio",
            appStoreUrl: "https://apps.apple.com/app/id000000",
          },
        }),
        { status: 200 },
      );
    }
    return new Response(
      JSON.stringify({
        tag_name: "v1.3.0",
        published_at: "2026-12-28T10:00:00Z",
        body: "Desktop & mobile sync speed boost",
        html_url: "https://github.com/rovique/folio/releases/tag/v1.3.0",
        assets: [
          {
            name: "Folio-Sales-Manager-1.3.0.apk",
            browser_download_url:
              "https://github.com/rovique/folio/releases/download/v1.3.0/Folio-Sales-Manager-1.3.0.apk",
          },
          {
            name: "Folio-Sales-Manager-Setup-1.3.0.exe",
            browser_download_url:
              "https://github.com/rovique/folio/releases/download/v1.3.0/Folio-Sales-Manager-Setup-1.3.0.exe",
          },
        ],
      }),
      { status: 200 },
    );
  }) as unknown as typeof fetch;

  const res = await checkForUpdates({
    currentVersion: "1.0.0",
    feedUrl: "/version.json",
    githubRepo: "rovique/folio",
    fetchImpl: mockFetch,
  });

  assert.equal(res.status, "update-available");
  assert.equal(res.latestVersion, "1.3.0");
  assert.equal(
    res.stores.playStoreUrl,
    "https://play.google.com/store/apps/details?id=com.rovique.folio",
  );
  assert.equal(
    res.stores.githubReleaseUrl,
    "https://github.com/rovique/folio/releases/tag/v1.3.0",
  );
  assert.equal(
    res.stores.androidApkUrl,
    "https://github.com/rovique/folio/releases/download/v1.3.0/Folio-Sales-Manager-1.3.0.apk",
  );
  assert.equal(
    res.stores.windowsExeUrl,
    "https://github.com/rovique/folio/releases/download/v1.3.0/Folio-Sales-Manager-Setup-1.3.0.exe",
  );
});

test("bug report diagnostics capture errors cleanly while redacting tokens", () => {
  clearCapturedErrors();
  recordDiagnosticError(
    "sync",
    new Error("Auth failed with Bearer secret_token_12345"),
  );
  const errs = getCapturedErrors();
  assert.equal(errs.length, 1);
  assert.ok(!errs[0].message.includes("secret_token_12345"));
  assert.ok(errs[0].message.includes("[REDACTED]"));

  const diag = buildDiagnosticsSnapshot({
    loggedInEmail: "kashif@example.com",
    syncState: "synced",
    syncLabel: "Drive synced",
    currency: "INR",
    dark: true,
    includeErrorLogs: true,
  });
  assert.ok(diag.includes("kashif@example.com"));
  assert.ok(diag.includes("Bearer [REDACTED]"));

  const payload = buildReportPayload({
    kind: "bug",
    title: "Chart tooltip sticks",
    severity: "Medium",
    area: "Home / Chart",
    description: "Tooltip remains open after mouse leave",
    steps: "1. Hover chart\n2. Move cursor away",
    reporterEmail: "kashif@example.com",
    diagnostics: diag,
  });

  const gmail = buildGmailComposeUrl({
    to: "roviquelabs@gmail.com",
    subject: payload.subject,
    body: payload.body,
    authEmail: "kashif@example.com",
  });
  assert.ok(gmail.startsWith("https://mail.google.com/mail/"));
  assert.ok(gmail.includes("authuser=kashif%40example.com"));

  const mailto = buildBugMailtoUrl({
    to: "roviquelabs@gmail.com",
    subject: payload.subject,
    body: payload.body,
  });
  assert.ok(mailto.startsWith("mailto:roviquelabs%40gmail.com?subject="));

  const gh = buildGitHubIssueUrl({
    repo: "rovique/folio",
    kind: "bug",
    subject: payload.subject,
    body: payload.body,
  });
  assert.ok(gh?.includes("github.com/rovique/folio/issues/new"));
  clearCapturedErrors();
});

test("detectInstallTarget guides iOS web, Android APK web, and suppresses standalone/native/desktop", () => {
  assert.equal(
    detectInstallTarget({
      userAgent:
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1",
      isStandalone: false,
      isNativeApp: false,
    }),
    "ios",
  );
  assert.equal(
    detectInstallTarget({
      userAgent:
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15",
      maxTouchPoints: 5,
      isStandalone: false,
      isNativeApp: false,
    }),
    "ios",
  );
  assert.equal(
    detectInstallTarget({
      userAgent:
        "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/125.0.0.0 Mobile Safari/537.36",
      isStandalone: false,
      isNativeApp: false,
    }),
    "android",
  );
  assert.equal(
    detectInstallTarget({
      userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 8)",
      isNativeApp: true,
    }),
    null,
  );
  assert.equal(
    detectInstallTarget({
      userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X)",
      isStandalone: true,
    }),
    null,
  );
  assert.equal(
    detectInstallTarget({
      userAgent:
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/125.0.0.0 Safari/537.36",
      isStandalone: false,
      isNativeApp: false,
    }),
    null,
  );
});
