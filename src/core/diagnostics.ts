import { APP_NAME, APP_VERSION, GITHUB_REPO, SUPPORT_EMAIL } from "./appMeta.ts";

export type DiagnosticErrorEntry = {
  id: string;
  at: string;
  source: string;
  message: string;
  stack?: string;
};

export type ReportKind = "bug" | "feature";
export type BugSeverity = "Low" | "Medium" | "High" | "Critical";

const MAX_ERRORS = 20;
const capturedErrors: DiagnosticErrorEntry[] = [];
let listenersInstalled = false;

function sanitizeLine(text: string): string {
  return text
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer [REDACTED]")
    .replace(/(access_token|token)=[^&\s]+/gi, "$1=[REDACTED]")
    .slice(0, 600);
}

export function recordDiagnosticError(source: string, error: unknown) {
  const err = error instanceof Error ? error : new Error(String(error));
  const entry: DiagnosticErrorEntry = {
    id: `${Date.now()}-${capturedErrors.length + 1}`,
    at: new Date().toISOString(),
    source,
    message: sanitizeLine(err.message || "Unknown error"),
    stack: err.stack ? sanitizeLine(err.stack) : undefined,
  };
  capturedErrors.unshift(entry);
  if (capturedErrors.length > MAX_ERRORS) {
    capturedErrors.length = MAX_ERRORS;
  }
}

export function getCapturedErrors(): DiagnosticErrorEntry[] {
  return [...capturedErrors];
}

export function clearCapturedErrors() {
  capturedErrors.length = 0;
}

export function installGlobalErrorCapture() {
  if (listenersInstalled || typeof window === "undefined") return;
  listenersInstalled = true;
  window.addEventListener("error", (event) => {
    recordDiagnosticError(
      "window.error",
      event.error || event.message || "Uncaught script error",
    );
  });
  window.addEventListener("unhandledrejection", (event) => {
    recordDiagnosticError("unhandledrejection", event.reason);
  });
}

export function buildDiagnosticsSnapshot(input: {
  loggedInEmail?: string;
  syncState?: string;
  syncLabel?: string;
  currency?: string;
  dark?: boolean;
  includeErrorLogs?: boolean;
}): string {
  const nav = typeof navigator !== "undefined" ? navigator : undefined;
  const win = typeof window !== "undefined" ? window : undefined;
  const lines = [
    `App: ${APP_NAME} v${APP_VERSION}`,
    `Reporter: ${input.loggedInEmail || "Offline / Guest"}`,
    `Sync: ${input.syncState || "unknown"} (${input.syncLabel || "-"})`,
    `Theme: ${input.dark ? "Dark" : "Light"}${input.currency ? ` · Currency: ${input.currency}` : ""}`,
    `Online: ${nav ? String(nav.onLine) : "unknown"}`,
    `Viewport: ${win ? `${win.innerWidth}x${win.innerHeight}` : "unknown"}`,
    `Platform: ${nav?.platform || "unknown"}`,
    `User-Agent: ${nav?.userAgent || "unknown"}`,
  ];

  if (input.includeErrorLogs !== false) {
    const errs = getCapturedErrors().slice(0, 5);
    if (errs.length) {
      lines.push("", "Recent Captured Errors:");
      for (const e of errs) {
        lines.push(`- [${e.at}] (${e.source}) ${e.message}`);
      }
    } else {
      lines.push("Recent Captured Errors: None");
    }
  }
  return lines.join("\n");
}

export function buildReportPayload(input: {
  kind: ReportKind;
  title: string;
  severity?: BugSeverity;
  area?: string;
  description: string;
  steps?: string;
  expected?: string;
  reporterEmail?: string;
  diagnostics?: string;
}): { subject: string; body: string } {
  const prefix = input.kind === "bug" ? "[Bug Report]" : "[Feature Request]";
  const subject = `${prefix} ${input.title.trim() || "Untitled"} (${APP_NAME} v${APP_VERSION})`;

  const sections: string[] = [
    `Type: ${input.kind === "bug" ? "Bug Report" : "Feature Request"}`,
  ];
  if (input.kind === "bug" && input.severity) {
    sections.push(`Severity: ${input.severity}`);
  }
  if (input.area) {
    sections.push(`Area: ${input.area}`);
  }
  if (input.reporterEmail?.trim()) {
    sections.push(`From (Logged-in Email): ${input.reporterEmail.trim()}`);
  }

  sections.push("", "Description:", input.description.trim() || "-");

  if (input.kind === "bug") {
    if (input.steps?.trim()) {
      sections.push("", "Steps to Reproduce:", input.steps.trim());
    }
    if (input.expected?.trim()) {
      sections.push("", "Expected vs Actual Behavior:", input.expected.trim());
    }
  }

  if (input.diagnostics?.trim()) {
    sections.push("", "--- Diagnostics (No financial data) ---", input.diagnostics.trim());
  }

  return { subject, body: sections.join("\n") };
}

export function buildGmailComposeUrl(input: {
  to?: string;
  subject: string;
  body: string;
  authEmail?: string;
}): string {
  const params = new URLSearchParams({
    view: "cm",
    fs: "1",
    to: input.to || SUPPORT_EMAIL,
    su: input.subject,
    body: input.body,
  });
  if (input.authEmail?.trim()) {
    params.set("authuser", input.authEmail.trim());
  }
  return `https://mail.google.com/mail/?${params.toString()}`;
}

export function buildBugMailtoUrl(input: {
  to?: string;
  subject: string;
  body: string;
}): string {
  const to = encodeURIComponent(input.to || SUPPORT_EMAIL);
  const subject = encodeURIComponent(input.subject);
  const body = encodeURIComponent(input.body);
  return `mailto:${to}?subject=${subject}&body=${body}`;
}

export function buildGitHubIssueUrl(input: {
  repo?: string;
  kind: ReportKind;
  subject: string;
  body: string;
}): string | null {
  const repo = (input.repo ?? GITHUB_REPO).trim();
  if (!repo) return null;
  const params = new URLSearchParams({
    title: input.subject,
    body: input.body,
    labels: input.kind === "bug" ? "bug" : "enhancement",
  });
  return `https://github.com/${repo}/issues/new?${params.toString()}`;
}
