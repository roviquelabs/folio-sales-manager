import { ArrowLeft } from "lucide-react";
import { APP_NAME, APP_ORG, COMPANY_EMAIL, DESIGNER_EMAIL, DESIGNER_NAME } from "../core/appMeta.ts";

export function LegalPage({
  doc,
  onSwitch,
  onBack,
}: {
  doc: "privacy" | "terms";
  onSwitch: (next: "privacy" | "terms") => void;
  onBack: () => void;
}) {
  return (
    <main className="page-wrap" style={{ maxWidth: 740, margin: "24px auto", padding: "0 16px 48px" }}>
      <div className="between" style={{ marginBottom: 14 }}>
        <button type="button" className="btn btn-sm btn-ghost" onClick={onBack}>
          <ArrowLeft size={15} />
          Back to {APP_NAME}
        </button>
        <div className="strip">
          <button
            type="button"
            className={`btn btn-sm ${doc === "privacy" ? "btn-primary" : "btn-ghost"}`}
            onClick={() => onSwitch("privacy")}
          >
            Privacy
          </button>
          <button
            type="button"
            className={`btn btn-sm ${doc === "terms" ? "btn-primary" : "btn-ghost"}`}
            onClick={() => onSwitch("terms")}
          >
            Terms
          </button>
        </div>
      </div>

      <article className="surface stack" style={{ gap: 14 }}>
        <div>
          <h1 style={{ margin: "0 0 4px", fontSize: 24 }}>
            {doc === "privacy" ? "Privacy Policy" : "Terms of Service & Refund Policy"}
          </h1>
          <small className="muted">
            Effective December 22, 2026 · {APP_NAME} by {APP_ORG}
          </small>
        </div>

        {doc === "privacy" ? (
          <>
            <p className="muted" style={{ margin: 0, lineHeight: 1.6 }}>
              Your business books, products, invoices, and PIN lock hash are stored locally on your device. When you connect Google, we request your email, profile name, and <code>drive.file</code> scope solely to save your compressed <code>.lgz</code> backups inside the <strong>Folio Sales Manager Backup</strong> folder in your Google Drive.
            </p>
            <p className="muted" style={{ margin: 0, lineHeight: 1.6 }}>
              Payments are processed directly by Dodo Payments; we store only your email, active plan, and payment reference for cross-device licensing. We never sell or share Google user data, and adhere to Google API Services User Data Policy (Limited Use).
            </p>
            <p className="muted" style={{ margin: 0, lineHeight: 1.6 }}>
              To delete data, clear local storage, delete the <strong>Folio Sales Manager Backup</strong> folder in Google Drive, or email <a href={`mailto:${COMPANY_EMAIL}`}>{COMPANY_EMAIL}</a>.
            </p>
          </>
        ) : (
          <>
            <p className="muted" style={{ margin: 0, lineHeight: 1.6 }}>
              You retain 100% ownership of your business records and backups. New workspaces receive a 7-day free trial before choosing 1 Month (₹199 / 30 days) or 1 Year (₹1,599 / 365 days) via Dodo Payments.
            </p>
            <p className="muted" style={{ margin: 0, lineHeight: 1.6 }}>
              Paid plans are one-time term passes. Duplicate charges or failed license activations are eligible for refund review within 7 days by emailing <a href={`mailto:${COMPANY_EMAIL}`}>{COMPANY_EMAIL}</a> with your order ID.
            </p>
            <p className="muted" style={{ margin: 0, lineHeight: 1.6 }}>
              Maintained by {DESIGNER_NAME} ({DESIGNER_EMAIL}) · {APP_ORG}.
            </p>
          </>
        )}
      </article>
    </main>
  );
}
