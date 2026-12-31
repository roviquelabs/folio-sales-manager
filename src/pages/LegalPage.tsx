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
            Effective December 31, 2026 · {APP_NAME} by {APP_ORG}
          </small>
        </div>

        {doc === "privacy" ? (
          <>
            <p className="muted" style={{ margin: 0, lineHeight: 1.6 }}>
              <strong>What stays on your device:</strong> Your business profile, products, variants, stock, sales, purchases, expenses, customers, suppliers, and salted owner PIN hash are stored locally on your device (IndexedDB), isolated per Google account email.
            </p>
            <p className="muted" style={{ margin: 0, lineHeight: 1.6 }}>
              <strong>Google OAuth &amp; Google Drive:</strong> When you connect Google, Folio requests your email, profile name, and the <code>drive.file</code> scope solely to read and write compressed <code>.lgz</code> backups created by Folio inside the <strong>Folio Sales Manager Backup</strong> folder in your own Google Drive. Folio cannot access unrelated files in your Drive and complies with the Google API Services User Data Policy (Limited Use).
            </p>
            <p className="muted" style={{ margin: 0, lineHeight: 1.6 }}>
              <strong>What our server stores:</strong> When you sign in on the web or activate a subscription, our backend (Vercel with Upstash/Vercel KV) stores your account email, subscription status, billing interval, payment references, and—for persistent web sign-in—your Google OAuth refresh token encrypted with AES-256-GCM alongside an <code>HttpOnly; SameSite=Lax</code> session cookie. We never sell or share user data.
            </p>
            <p className="muted" style={{ margin: 0, lineHeight: 1.6 }}>
              <strong>Third-party payment provider:</strong> Payments are processed directly by <strong>Dodo Payments</strong>. Folio receives verified payment and subscription status via server-side webhooks; we do not store card numbers or UPI PINs.
            </p>
            <p className="muted" style={{ margin: 0, lineHeight: 1.6 }}>
              <strong>Separate actions for your account and data:</strong>
            </p>
            <ul className="muted" style={{ margin: 0, paddingLeft: 20, lineHeight: 1.6 }}>
              <li><strong>Cancel subscription:</strong> Stops future renewals while keeping Pro active until the end of the paid period; keeps all business data and backups.</li>
              <li><strong>Disconnect Google account:</strong> Ends Google Drive sync on this device and clears the server session; does not delete files already in your Google Drive.</li>
              <li><strong>Delete Folio account:</strong> Available under Settings → Account. Cancels active auto-renewal, deletes your Folio server record and encrypted refresh token, and revokes the Google token. <strong>Does NOT delete your Google Drive backup files.</strong></li>
              <li><strong>Delete Google Drive backups:</strong> Must be done manually inside your own Google Drive by removing the <strong>Folio Sales Manager Backup</strong> folder.</li>
            </ul>
            <p className="muted" style={{ margin: 0, lineHeight: 1.6 }}>
              For access, correction, export, or deletion requests, email <a href={`mailto:${COMPANY_EMAIL}`}>{COMPANY_EMAIL}</a>.
            </p>
          </>
        ) : (
          <>
            <p className="muted" style={{ margin: 0, lineHeight: 1.6 }}>
              You retain 100% ownership of your business records and Google Drive backups. New accounts receive a single 7-day free trial (168 hours, all features included, no payment method required) before choosing either <strong>Monthly Pro (₹249 / month)</strong> or <strong>Yearly Pro (₹1,999 / year)</strong> via Dodo Payments.
            </p>
            <p className="muted" style={{ margin: 0, lineHeight: 1.6 }}>
              Paid plans renew automatically at the selected billing interval until cancelled. You can cancel auto-renewal anytime from Settings → Subscription &amp; Plan or the Plan modal; Pro access continues through the end of the paid period and your business data is never deleted upon cancellation or expiry.
            </p>
            <p className="muted" style={{ margin: 0, lineHeight: 1.6 }}>
              Duplicate charges or verified activation failures are eligible for refund review within 7 days by emailing <a href={`mailto:${COMPANY_EMAIL}`}>{COMPANY_EMAIL}</a> with your order reference.
            </p>
            <p className="muted" style={{ margin: 0, lineHeight: 1.6 }}>
              The app is provided &ldquo;as is&rdquo; with best-effort sync and backup tools; please maintain periodic exported backups. Legal wording should be reviewed by qualified counsel before formal publication.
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
