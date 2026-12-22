import {
  Building2,
  Code2,
  ExternalLink,
  GitBranch,
  Mail,
  Sparkles,
  UserCheck,
} from "lucide-react";
import {
  APP_NAME,
  APP_ORG,
  APP_VERSION,
  COMPANY_DESCRIPTION,
  COMPANY_EMAIL,
  DESIGNER_EMAIL,
  DESIGNER_NAME,
  GITHUB_PROFILE_URL,
  GITHUB_USERNAME,
} from "../core/appMeta.ts";

export function AboutPage({ onOpenTour }: { onOpenTour: () => void }) {
  return (
    <div className="stack" style={{ gap: 18 }}>
      {/* Company & Brand Header */}
      <section className="surface stack">
        <div className="between" style={{ flexWrap: "wrap", gap: 12 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
            <img
              src="/rovique-labs-logo.png"
              alt={APP_ORG}
              style={{
                width: 54,
                height: 54,
                borderRadius: 14,
                objectFit: "cover",
                border: "1px solid var(--line)",
                flexShrink: 0,
              }}
            />
            <div>
              <h2
                style={{
                  margin: 0,
                  fontSize: 20,
                  letterSpacing: "-0.025em",
                }}
              >
                {APP_ORG}
              </h2>
              <small className="muted">
                {APP_NAME} · Version v{APP_VERSION} · ID: @{GITHUB_USERNAME}
              </small>
            </div>
          </div>

          <button type="button" className="btn btn-sm" onClick={onOpenTour}>
            <Sparkles size={14} />
            Feature guide
          </button>
        </div>

        <p className="muted" style={{ margin: 0, lineHeight: 1.58 }}>
          {COMPANY_DESCRIPTION}
        </p>

        <div className="strip">
          <span className="badge accent">Brand ID: @{GITHUB_USERNAME}</span>
          <span className="badge">Zero Tracking</span>
          <span className="badge">SaaS · Web · Android · Desktop</span>
          <a className="badge" href="/privacy" style={{ textDecoration: "none" }}>
            Privacy Policy
          </a>
          <a className="badge" href="/terms" style={{ textDecoration: "none" }}>
            Terms &amp; Refunds
          </a>
        </div>
      </section>

      {/* Company Contact & Creator Details */}
      <section className="surface stack">
        <h3 style={{ margin: 0, fontSize: 16 }}>Company &amp; Creator Details</h3>

        <div className="row-list">
          <div className="row-item" style={{ cursor: "default", flexWrap: "wrap" }}>
            <span className="row-icon">
              <Building2 size={16} />
            </span>
            <span style={{ flex: "1 1 200px", minWidth: 0 }}>
              <small className="muted" style={{ display: "block", fontSize: 11.5 }}>
                Company / Brand
              </small>
              <strong style={{ fontSize: 14 }}>{APP_ORG}</strong>
              <div className="muted" style={{ fontSize: 12 }}>
                Official handle / ID: @{GITHUB_USERNAME}
              </div>
            </span>
            <a
              className="btn btn-sm"
              href={`mailto:${COMPANY_EMAIL}`}
            >
              <Mail size={14} />
              {COMPANY_EMAIL}
            </a>
          </div>

          <div className="row-item" style={{ cursor: "default", flexWrap: "wrap" }}>
            <span className="row-icon">
              <UserCheck size={16} />
            </span>
            <span style={{ flex: "1 1 200px", minWidth: 0 }}>
              <small className="muted" style={{ display: "block", fontSize: 11.5 }}>
                Designer &amp; Developer
              </small>
              <strong style={{ fontSize: 14 }}>{DESIGNER_NAME}</strong>
              <div className="muted" style={{ fontSize: 12 }}>
                Product design, UI/UX &amp; engineering
              </div>
            </span>
            <a
              className="btn btn-sm"
              href={`mailto:${DESIGNER_EMAIL}`}
            >
              <Mail size={14} />
              {DESIGNER_EMAIL}
            </a>
          </div>

          <div className="row-item" style={{ cursor: "default", flexWrap: "wrap" }}>
            <span className="row-icon">
              <Code2 size={16} />
            </span>
            <span style={{ flex: "1 1 200px", minWidth: 0 }}>
              <small className="muted" style={{ display: "block", fontSize: 11.5 }}>
                Official Studio Profile
              </small>
              <strong style={{ fontSize: 14 }}>github.com/{GITHUB_USERNAME}</strong>
              <div className="muted" style={{ fontSize: 12 }}>
                Rovique Labs handle: @{GITHUB_USERNAME}
              </div>
            </span>
            <a
              className="btn btn-sm"
              href={GITHUB_PROFILE_URL}
              target="_blank"
              rel="noreferrer"
            >
              <GitBranch size={14} />
              Open GitHub
              <ExternalLink size={12} />
            </a>
          </div>
        </div>
      </section>
    </div>
  );
}
