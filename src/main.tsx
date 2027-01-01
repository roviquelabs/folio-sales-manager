import { Component, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource/inter/latin-400.css";
import "@fontsource/inter/latin-600.css";
import "@fontsource/inter/latin-700.css";
import "./styles/theme.css";
import { App } from "./App.tsx";
import { SplashIntro } from "./components/SplashIntro.tsx";
import { APP_NAME, APP_VERSION, SUPPORT_EMAIL } from "./core/appMeta.ts";
import {
  buildDiagnosticsSnapshot,
  buildGmailComposeUrl,
  buildReportPayload,
  installGlobalErrorCapture,
  recordDiagnosticError,
} from "./core/diagnostics.ts";

installGlobalErrorCapture();

class ErrorBoundary extends Component<
  { children: ReactNode },
  { error: string }
> {
  state = { error: "" };

  static getDerivedStateFromError(err: Error) {
    recordDiagnosticError("ErrorBoundary", err);
    return { error: err?.message || String(err) };
  }

  render() {
    if (this.state.error) {
      const savedEmail = localStorage.getItem("ledgerlyEmail") || undefined;
      const payload = buildReportPayload({
        kind: "bug",
        title: `App crash: ${this.state.error.slice(0, 60)}`,
        severity: "Critical",
        area: "Crash / Recovery",
        description: this.state.error,
        reporterEmail: savedEmail,
        diagnostics: buildDiagnosticsSnapshot({
          loggedInEmail: savedEmail,
          includeErrorLogs: true,
        }),
      });
      const gmailUrl = buildGmailComposeUrl({
        to: SUPPORT_EMAIL,
        subject: payload.subject,
        body: payload.body,
        authEmail: savedEmail,
      });

      return (
        <main className="welcome-stage">
          <section className="welcome-card">
            <h2 style={{ margin: 0 }}>{APP_NAME} encountered an error</h2>
            <p className="alert-banner" role="alert" style={{ margin: 0 }}>
              {this.state.error} (v{APP_VERSION})
            </p>
            <div className="strip" style={{ flexWrap: "wrap" }}>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => location.reload()}
              >
                Reload
              </button>
              <a
                className="btn"
                href={gmailUrl}
                target="_blank"
                rel="noreferrer"
              >
                Email crash report
              </a>
            </div>
          </section>
        </main>
      );
    }
    return this.props.children;
  }
}

createRoot(document.getElementById("root")!).render(
  <ErrorBoundary>
    <SplashIntro />
    <App />
  </ErrorBoundary>,
);

if (import.meta.env.PROD && "serviceWorker" in navigator) {
  navigator.serviceWorker
    .register("/sw.js")
    .then((reg) => {
      if (reg.waiting) {
        window.dispatchEvent(new CustomEvent("ledgerly-sw-update", { detail: reg }));
      }
      reg.addEventListener("updatefound", () => {
        const next = reg.installing;
        if (!next) return;
        next.addEventListener("statechange", () => {
          if (next.state === "installed" && navigator.serviceWorker.controller) {
            window.dispatchEvent(
              new CustomEvent("ledgerly-sw-update", { detail: reg }),
            );
          }
        });
      });
    })
    .catch(() => {});
}
