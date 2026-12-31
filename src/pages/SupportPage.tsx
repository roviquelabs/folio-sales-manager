import { useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCopy,
  Download,
  ExternalLink,
  GitBranch,
  Mail,
  Monitor,
  RefreshCw,
  Send,
  Smartphone,
  Sparkles,
} from "lucide-react";
import { SegmentedControl } from "../components/UI.tsx";
import { HelpCentre } from "../components/HelpCentre.tsx";
import {
  APP_NAME,
  APP_VERSION,
  DEFAULT_CHANGELOG,
  DEFAULT_STORES,
  SUPPORT_EMAIL,
} from "../core/appMeta.ts";
import {
  buildBugMailtoUrl,
  buildDiagnosticsSnapshot,
  buildGmailComposeUrl,
  buildReportPayload,
  clearCapturedErrors,
  getCapturedErrors,
  type BugSeverity,
  type ReportKind,
} from "../core/diagnostics.ts";
import {
  detectClientPlatform,
  type UpdateCheckResult,
} from "../core/updates.ts";

const BUG_AREAS = [
  "Home / Chart",
  "Sales & Invoices",
  "PDF / WhatsApp",
  "Stock & SKUs",
  "Money & Expenses",
  "Google Drive Sync",
  "Settings / Backup",
  "Other",
];

export function SupportPage({
  loggedInEmail,
  syncState,
  syncLabel,
  currency,
  dark,
  updateResult,
  checkingUpdates,
  swUpdateReady,
  onCheckUpdates,
  onApplySwUpdate,
  onOpenIosInstall,
  onOpenTour,
  onToast,
}: {
  loggedInEmail?: string;
  syncState: string;
  syncLabel: string;
  currency?: string;
  dark: boolean;
  updateResult: UpdateCheckResult | null;
  checkingUpdates: boolean;
  swUpdateReady: boolean;
  onCheckUpdates: () => Promise<void>;
  onApplySwUpdate: () => void;
  onOpenIosInstall?: () => void;
  onOpenTour?: () => void;
  onToast: (msg: string) => void;
}) {
  const [showReportForm, setShowReportForm] = useState(false);
  const [showChangelog, setShowChangelog] = useState(false);
  const [kind, setKind] = useState<ReportKind>("bug");
  const [title, setTitle] = useState("");
  const [severity, setSeverity] = useState<BugSeverity>("Medium");
  const [area, setArea] = useState(BUG_AREAS[0]);
  const [description, setDescription] = useState("");
  const [steps, setSteps] = useState("");
  const [expected, setExpected] = useState("");
  const [guestEmail, setGuestEmail] = useState("");
  const [includeDiagnostics, setIncludeDiagnostics] = useState(true);
  const [showDiagPreview, setShowDiagPreview] = useState(false);
  const [errorCount, setErrorCount] = useState(() => getCapturedErrors().length);
  const [formErr, setFormErr] = useState("");

  const platform = useMemo(() => detectClientPlatform(), []);
  const reporterEmail = loggedInEmail || guestEmail.trim();

  const diagnosticsText = useMemo(
    () =>
      buildDiagnosticsSnapshot({
        loggedInEmail: reporterEmail || undefined,
        syncState,
        syncLabel,
        currency,
        dark,
        includeErrorLogs: true,
      }),
    [reporterEmail, syncState, syncLabel, currency, dark, errorCount],
  );

  const changelog = updateResult?.changelog?.length
    ? updateResult.changelog
    : DEFAULT_CHANGELOG;
  const stores = updateResult?.stores || DEFAULT_STORES;
  const releasesUrl =
    stores.githubReleaseUrl || DEFAULT_STORES.githubReleaseUrl || "";
  const apkDownloadUrl = stores.androidApkUrl || releasesUrl;
  const exeDownloadUrl = stores.windowsExeUrl || releasesUrl;
  const hasNewerRelease = updateResult?.status === "update-available";

  function buildCurrentReport() {
    return buildReportPayload({
      kind,
      title,
      severity: kind === "bug" ? severity : undefined,
      area,
      description,
      steps: kind === "bug" ? steps : undefined,
      expected: kind === "bug" ? expected : undefined,
      reporterEmail: reporterEmail || undefined,
      diagnostics: includeDiagnostics ? diagnosticsText : undefined,
    });
  }

  function validateForm(): boolean {
    if (!title.trim() || !description.trim()) {
      setFormErr("Please enter both a short summary and description before sending.");
      return false;
    }
    setFormErr("");
    return true;
  }

  function handleSendGmail() {
    if (!validateForm()) return;
    const payload = buildCurrentReport();
    const url = buildGmailComposeUrl({
      to: SUPPORT_EMAIL,
      subject: payload.subject,
      body: payload.body,
      authEmail: loggedInEmail,
    });
    window.open(url, "_blank", "noopener,noreferrer");
    onToast(
      loggedInEmail
        ? `Opened Gmail draft from ${loggedInEmail}`
        : "Opened Gmail compose draft",
    );
  }

  function handleSendMailto() {
    if (!validateForm()) return;
    const payload = buildCurrentReport();
    const url = buildBugMailtoUrl({
      to: SUPPORT_EMAIL,
      subject: payload.subject,
      body: payload.body,
    });
    window.location.href = url;
    onToast("Opened email app draft");
  }

  async function handleCopyReport() {
    if (!validateForm()) return;
    const payload = buildCurrentReport();
    try {
      await navigator.clipboard.writeText(
        `To: ${SUPPORT_EMAIL}\nSubject: ${payload.subject}\n\n${payload.body}`,
      );
      onToast("Report copied to clipboard");
    } catch {
      onToast("Could not access clipboard");
    }
  }

  const statusBadge = (() => {
    if (swUpdateReady) return { tone: "warn", label: "Reload ready" };
    if (hasNewerRelease)
      return { tone: "warn", label: `Update v${updateResult.latestVersion}` };
    if (updateResult?.status === "offline")
      return { tone: "", label: "Offline" };
    if (updateResult?.status === "error")
      return { tone: "", label: "Check unavailable" };
    if (updateResult?.status === "up-to-date")
      return { tone: "good", label: "Up to date" };
    return { tone: "", label: `v${APP_VERSION}` };
  })();

  return (
    <div className="stack" style={{ gap: 18 }}>
      {/* App Updates & Release Status */}
      <section className="surface stack">
        <div className="between" style={{ flexWrap: "wrap", gap: 12 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <span
              className="row-icon"
              style={{
                background: hasNewerRelease || swUpdateReady
                  ? "var(--amber-soft)"
                  : "var(--accent-soft)",
                color: hasNewerRelease || swUpdateReady
                  ? "var(--amber)"
                  : "var(--accent)",
              }}
            >
              <Sparkles size={18} />
            </span>
            <div>
              <h3 style={{ margin: 0 }}>App Updates</h3>
              <small className="muted">
                {APP_NAME} · Installed v{APP_VERSION}
                {updateResult?.checkedAt
                  ? ` · Checked ${new Date(updateResult.checkedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
                  : ""}
              </small>
            </div>
          </div>

          <div className="strip">
            <span className={`badge ${statusBadge.tone}`}>
              {statusBadge.tone === "good" && <CheckCircle2 size={12} />}
              {statusBadge.tone === "warn" && <Download size={12} />}
              {statusBadge.label}
            </span>
            {onOpenTour && (
              <button type="button" className="btn btn-sm" onClick={onOpenTour}>
                <Sparkles size={14} />
                Walkthrough
              </button>
            )}
            <button
              type="button"
              className="btn btn-sm"
              disabled={checkingUpdates}
              onClick={() => void onCheckUpdates()}
            >
              <RefreshCw
                size={14}
                className={checkingUpdates ? "spin" : undefined}
              />
              {checkingUpdates ? "Checking…" : "Check for updates"}
            </button>
          </div>
        </div>

        {(swUpdateReady || hasNewerRelease) && (
          <div className="update-callout">
            <div className="stack" style={{ gap: 4 }}>
              <strong>
                {swUpdateReady
                  ? "A new version is downloaded and ready"
                  : `New version v${updateResult?.latestVersion} is available`}
              </strong>
              <span className="muted" style={{ fontSize: "0.86rem" }}>
                {swUpdateReady
                  ? "Reload the app to switch to the latest build immediately."
                  : updateResult?.releaseNotes ||
                    "Update to get the latest fixes, features, and security improvements."}
              </span>
            </div>
            <div className="strip">
              {swUpdateReady && (
                <button
                  type="button"
                  className="btn btn-accent btn-sm"
                  onClick={onApplySwUpdate}
                >
                  <RefreshCw size={14} />
                  Reload to update
                </button>
              )}
              {stores.playStoreUrl && (
                <a
                  className="btn btn-sm"
                  href={stores.playStoreUrl}
                  target="_blank"
                  rel="noreferrer"
                >
                  <Smartphone size={14} />
                  Google Play
                </a>
              )}
              {stores.appStoreUrl && (
                <a
                  className="btn btn-sm"
                  href={stores.appStoreUrl}
                  target="_blank"
                  rel="noreferrer"
                >
                  <Smartphone size={14} />
                  App Store
                </a>
              )}
              {stores.githubReleaseUrl && (
                <a
                  className="btn btn-sm"
                  href={stores.githubReleaseUrl}
                  target="_blank"
                  rel="noreferrer"
                >
                  <GitBranch size={14} />
                  Release notes
                </a>
              )}
            </div>
          </div>
        )}

        {/* Official App Downloads (.apk & .exe) */}
        <div
          style={{
            borderTop: "1px solid var(--line)",
            paddingTop: 14,
            display: "flex",
            flexDirection: "column",
            gap: 10,
          }}
        >
          <div className="between" style={{ flexWrap: "wrap", gap: 8 }}>
            <div>
              <strong style={{ fontSize: 13.5 }}>
                App Installers
              </strong>
              <small className="muted" style={{ display: "block", fontSize: 12 }}>
                Android (.apk) &amp; Windows (.exe)
              </small>
            </div>
          </div>

          <div className="strip">
            {apkDownloadUrl && (
              <a
                className={platform === "android" ? "btn btn-sm btn-accent" : "btn btn-sm"}
                href={apkDownloadUrl}
                target="_blank"
                rel="noreferrer"
              >
                <Smartphone size={14} />
                Download Android (.apk)
              </a>
            )}
            {exeDownloadUrl && (
              <a
                className={platform === "desktop" ? "btn btn-sm btn-accent" : "btn btn-sm"}
                href={exeDownloadUrl}
                target="_blank"
                rel="noreferrer"
              >
                <Monitor size={14} />
                Download Windows (.exe)
              </a>
            )}
            {onOpenIosInstall && (
              <button
                type="button"
                className={platform === "ios" ? "btn btn-sm btn-accent" : "btn btn-sm"}
                onClick={onOpenIosInstall}
              >
                <Smartphone size={14} />
                iPhone / iPad (Web App)
              </button>
            )}
          </div>
        </div>

        {(stores.playStoreUrl || stores.appStoreUrl) &&
          !swUpdateReady &&
          !hasNewerRelease && (
            <div className="strip">
              {platform === "android" && stores.playStoreUrl && (
                <a
                  className="btn btn-sm"
                  href={stores.playStoreUrl}
                  target="_blank"
                  rel="noreferrer"
                >
                  <ExternalLink size={13} />
                  Google Play Listing
                </a>
              )}
              {platform === "ios" && stores.appStoreUrl && (
                <a
                  className="btn btn-sm"
                  href={stores.appStoreUrl}
                  target="_blank"
                  rel="noreferrer"
                >
                  <ExternalLink size={13} />
                  App Store Listing
                </a>
              )}
              {stores.playStoreUrl && platform !== "android" && (
                <a
                  className="btn btn-sm"
                  href={stores.playStoreUrl}
                  target="_blank"
                  rel="noreferrer"
                >
                  <ExternalLink size={13} />
                  Google Play
                </a>
              )}
              {stores.appStoreUrl && platform !== "ios" && (
                <a
                  className="btn btn-sm"
                  href={stores.appStoreUrl}
                  target="_blank"
                  rel="noreferrer"
                >
                  <ExternalLink size={13} />
                  App Store
                </a>
              )}
            </div>
          )}

        {/* What's New / Changelog (Collapsible) */}
        <div
          style={{
            borderTop: "1px solid var(--line)",
            paddingTop: 12,
            display: "flex",
            flexDirection: "column",
            gap: 10,
          }}
        >
          <button
            type="button"
            className="between"
            aria-expanded={showChangelog}
            onClick={() => setShowChangelog((v) => !v)}
            style={{
              width: "100%",
              border: 0,
              background: "transparent",
              color: "inherit",
              padding: "2px 0",
              textAlign: "left",
              cursor: "pointer",
            }}
          >
            <span className="section-label">What&apos;s New</span>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <span className="muted" style={{ fontSize: "0.78rem" }}>
                v{APP_VERSION}
              </span>
              {showChangelog ? (
                <ChevronUp size={15} style={{ color: "var(--ink-3)" }} />
              ) : (
                <ChevronDown size={15} style={{ color: "var(--ink-3)" }} />
              )}
            </span>
          </button>
          {showChangelog &&
            changelog.map((rel) => (
              <div key={rel.version} className="changelog-card">
                <div className="between" style={{ marginBottom: 6 }}>
                  <strong>{rel.title || `v${rel.version}`}</strong>
                  <span className="muted" style={{ fontSize: "0.78rem" }}>
                    v{rel.version} · {rel.date}
                  </span>
                </div>
                <ul className="changelog-list">
                  {rel.highlights.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              </div>
            ))}
        </div>
      </section>

      {/* Bug Report & Feature Request (Collapsible Dropdown) */}
      <section className="surface stack" style={{ padding: 0, overflow: "hidden", gap: 0 }}>
        <button
          type="button"
          className="between"
          aria-expanded={showReportForm}
          onClick={() => setShowReportForm((v) => !v)}
          style={{
            width: "100%",
            border: 0,
            background: "transparent",
            color: "inherit",
            padding: "16px 18px",
            textAlign: "left",
            cursor: "pointer",
            gap: 12,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
            <span
              className="row-icon"
              style={{ background: "var(--subtle)", color: "var(--ink)" }}
            >
              <Mail size={17} />
            </span>
            <div style={{ minWidth: 0 }}>
              <h3 style={{ margin: "0 0 2px", fontSize: 16 }}>
                Report a Bug or Feedback
              </h3>
              <small className="muted" style={{ display: "block", fontSize: 12 }}>
                {loggedInEmail
                  ? `Send directly from ${loggedInEmail} to ${SUPPORT_EMAIL}`
                  : `Send bug reports or feature ideas to ${SUPPORT_EMAIL}`}
              </small>
            </div>
          </div>
          {showReportForm ? (
            <ChevronUp size={18} style={{ color: "var(--ink-3)", flexShrink: 0 }} />
          ) : (
            <ChevronDown size={18} style={{ color: "var(--ink-3)", flexShrink: 0 }} />
          )}
        </button>

        {showReportForm && (
          <div
            className="stack"
            style={{
              padding: "16px 18px 18px",
              borderTop: "1px solid var(--line)",
              gap: 14,
            }}
          >
            <div className="between" style={{ flexWrap: "wrap", gap: 10 }}>
              <small className="muted">
                Choose report type
              </small>
              <SegmentedControl
                options={["Report Bug", "Feature Idea"]}
                value={kind === "bug" ? "Report Bug" : "Feature Idea"}
                onChange={(v) => setKind(v === "Report Bug" ? "bug" : "feature")}
                label="Feedback type"
              />
            </div>

            <div className="form-grid">
          {loggedInEmail ? (
            <div className="field full">
              <span>Sending from logged-in email</span>
              <div className="reporter-pill">
                <Mail size={14} />
                <strong>{loggedInEmail}</strong>
                <span className="muted">→ {SUPPORT_EMAIL}</span>
              </div>
            </div>
          ) : (
            <label className="field full">
              Your email (optional, for reply)
              <input
                type="email"
                value={guestEmail}
                onChange={(e) => setGuestEmail(e.target.value)}
                placeholder="you@example.com (or sign in with Google to auto-fill)"
              />
            </label>
          )}

          <label className="field full">
            {kind === "bug" ? "Bug summary" : "Feature title"}
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={
                kind === "bug"
                  ? "e.g. Invoice PDF total overlaps on long product names"
                  : "e.g. Bulk export monthly GST report to CSV"
              }
            />
          </label>

          {kind === "bug" && (
            <label className="field">
              Severity
              <select
                value={severity}
                onChange={(e) => setSeverity(e.target.value as BugSeverity)}
              >
                <option value="Low">Low (minor polish)</option>
                <option value="Medium">Medium (workaround exists)</option>
                <option value="High">High (feature broken)</option>
                <option value="Critical">Critical (crash / data issue)</option>
              </select>
            </label>
          )}

          <label className={kind === "bug" ? "field" : "field full"}>
            Area
            <select value={area} onChange={(e) => setArea(e.target.value)}>
              {BUG_AREAS.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>
          </label>

          <label className="field full">
            {kind === "bug" ? "What happened?" : "Describe your idea & why it helps"}
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={
                kind === "bug"
                  ? "Explain clearly what went wrong..."
                  : "Tell us how you would use this feature in your business..."
              }
            />
          </label>

          {kind === "bug" && (
            <>
              <label className="field full">
                Steps to reproduce (optional)
                <textarea
                  rows={3}
                  value={steps}
                  onChange={(e) => setSteps(e.target.value)}
                  placeholder={"1. Go to Sales\n2. Open an invoice\n3. Click ..."}
                />
              </label>
              <label className="field full">
                Expected vs actual result (optional)
                <input
                  value={expected}
                  onChange={(e) => setExpected(e.target.value)}
                  placeholder="e.g. Expected PDF to download cleanly, saw blank row instead"
                />
              </label>
            </>
          )}
        </div>

        {/* Safe Diagnostics Attachment */}
        <div className="diag-box">
          <div className="between" style={{ flexWrap: "wrap", gap: 8 }}>
            <label
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                cursor: "pointer",
                fontSize: "0.88rem",
                fontWeight: 500,
              }}
            >
              <input
                type="checkbox"
                checked={includeDiagnostics}
                onChange={(e) => setIncludeDiagnostics(e.target.checked)}
              />
              Attach safe device &amp; error diagnostics (
              {errorCount} captured error{errorCount === 1 ? "" : "s"})
            </label>
            <div className="strip">
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => setShowDiagPreview((v) => !v)}
              >
                {showDiagPreview ? "Hide diagnostics" : "Preview diagnostics"}
              </button>
              {errorCount > 0 && (
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  onClick={() => {
                    clearCapturedErrors();
                    setErrorCount(0);
                    onToast("Cleared local error logs");
                  }}
                >
                  Clear logs
                </button>
              )}
            </div>
          </div>
          <small className="muted" style={{ display: "block", marginTop: 4 }}>
            Includes version, device &amp; error logs only (no business data).
          </small>
          {showDiagPreview && (
            <pre className="diag-pre">{diagnosticsText}</pre>
          )}
        </div>

        {formErr && (
          <p className="alert-banner" role="alert" style={{ margin: 0 }}>
            <AlertTriangle size={15} />
            {formErr}
          </p>
        )}

        <div className="strip" style={{ flexWrap: "wrap" }}>
          <button
            type="button"
            className="btn btn-accent"
            onClick={handleSendGmail}
          >
            <Send size={15} />
            {loggedInEmail ? "Email from Gmail" : "Send via Gmail"}
          </button>
          <button
            type="button"
            className="btn"
            onClick={handleSendMailto}
          >
            <Mail size={15} />
            Open Mail App
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => void handleCopyReport()}
          >
            <ClipboardCopy size={15} />
            Copy report
          </button>
        </div>
          </div>
        )}
      </section>

      <HelpCentre />
    </div>
  );
}
