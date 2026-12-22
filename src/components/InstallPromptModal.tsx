import { useEffect } from "react";
import { Download, PlusSquare, Share, Smartphone, X } from "lucide-react";
import { APP_NAME, APP_ORG } from "../core/appMeta.ts";

export function InstallPromptModal({
  target,
  apkUrl,
  onDismiss,
}: {
  target: "ios" | "android";
  apkUrl: string;
  onDismiss: (remember: boolean) => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onDismiss(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onDismiss]);

  const isIos = target === "ios";

  return (
    <div
      className="tour-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onDismiss(false);
      }}
    >
      <section
        className="tour-card"
        style={{ maxWidth: 440 }}
        role="dialog"
        aria-modal="true"
        aria-label={isIos ? "Install Folio on iPhone & iPad" : "Install Folio Android App"}
      >
        <div className="between" style={{ alignItems: "flex-start", gap: 12 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <span className="app-icon-tile">
              <img src="/app-icon.png" alt="" />
            </span>
            <div>
              <span className="badge accent">
                <Smartphone size={11} />
                {isIos ? "iOS Web App" : "Android App (.apk)"}
              </span>
              <h2
                style={{
                  margin: "5px 0 2px",
                  fontSize: 19,
                  letterSpacing: "-0.025em",
                }}
              >
                {isIos ? "Add Folio to Home Screen" : "Install the Android App"}
              </h2>
              <small className="muted">
                {APP_NAME} · {APP_ORG}
              </small>
            </div>
          </div>

          <button
            type="button"
            className="btn btn-icon btn-ghost"
            aria-label="Close install prompt"
            onClick={() => onDismiss(false)}
          >
            <X size={18} />
          </button>
        </div>

        {isIos ? (
          <div className="stack" style={{ gap: 10 }}>
            <p className="muted" style={{ margin: 0, lineHeight: 1.5 }}>
              Use Folio full-screen like a native iOS app with offline support—no App Store download required:
            </p>
            <div className="tour-grid">
              <div className="tour-tile" style={{ minHeight: "auto", padding: 14 }}>
                <span
                  className="tour-icon"
                  style={{
                    width: 36,
                    height: 36,
                    borderRadius: 11,
                    background: "var(--accent-soft)",
                    color: "var(--accent)",
                  }}
                >
                  <Share size={18} />
                </span>
                <strong style={{ fontSize: 13.5 }}>1. Tap Share</strong>
                <span className="muted" style={{ fontSize: 12.5, lineHeight: 1.45 }}>
                  Open Safari&apos;s Share button at the bottom of your screen (or top bar on iPad).
                </span>
              </div>

              <div className="tour-tile" style={{ minHeight: "auto", padding: 14 }}>
                <span
                  className="tour-icon"
                  style={{
                    width: 36,
                    height: 36,
                    borderRadius: 11,
                    background: "var(--green-soft)",
                    color: "var(--green)",
                  }}
                >
                  <PlusSquare size={18} />
                </span>
                <strong style={{ fontSize: 13.5 }}>2. Add to Home Screen</strong>
                <span className="muted" style={{ fontSize: 12.5, lineHeight: 1.45 }}>
                  Scroll down and tap <strong>Add to Home Screen</strong>, then tap <strong>Add</strong>.
                </span>
              </div>
            </div>
          </div>
        ) : (
          <div
            className="tour-tile"
            style={{ minHeight: "auto", padding: 16, gap: 10 }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <span
                className="tour-icon"
                style={{
                  width: 38,
                  height: 38,
                  borderRadius: 11,
                  background: "var(--accent-soft)",
                  color: "var(--accent)",
                }}
              >
                <Download size={18} />
              </span>
              <div>
                <strong style={{ fontSize: 14, display: "block" }}>
                  Official Android APK via GitHub
                </strong>
                <small className="muted">
                  Faster launch, full offline storage &amp; direct Drive sync
                </small>
              </div>
            </div>
            <p className="muted" style={{ margin: 0, fontSize: 12.5, lineHeight: 1.5 }}>
              Download the latest verified APK from Rovique Labs on GitHub, or keep using Folio smoothly right in your browser.
            </p>
          </div>
        )}

        {isIos ? (
          <div className="between" style={{ gap: 10, flexWrap: "wrap" }}>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => onDismiss(false)}
            >
              Remind later
            </button>
            <button
              type="button"
              className="btn btn-accent"
              onClick={() => onDismiss(true)}
            >
              Got it
            </button>
          </div>
        ) : (
          <div className="stack" style={{ gap: 8 }}>
            <div className="between" style={{ gap: 10, flexWrap: "wrap" }}>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => onDismiss(false)}
              >
                Continue in browser
              </button>
              <a
                className="btn btn-accent"
                href={apkUrl}
                target="_blank"
                rel="noreferrer"
                onClick={() => onDismiss(true)}
              >
                <Download size={16} />
                Download Android (.apk)
              </a>
            </div>
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              style={{ alignSelf: "flex-start", fontSize: 12 }}
              onClick={() => onDismiss(true)}
            >
              Don&apos;t show again
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
