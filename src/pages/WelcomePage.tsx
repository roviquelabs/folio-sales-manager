import { lazy, Suspense, useState } from "react";
import { Cloud, Globe, HardDrive, Lock, Upload } from "lucide-react";
import { createBook } from "../core/ledger.ts";
import { LANGUAGE_OPTIONS, useI18n, type LangCode } from "../core/i18n.ts";
import {
  savePinForScope,
  validatePinFormat,
  type PinLength,
  type PinRecord,
} from "../core/pin.ts";
import { decodeCompact } from "../storage/compact.ts";
import { googleConfigured } from "../storage/drive.ts";
import { AppLoader, BrandWordmark } from "../components/UI.tsx";
import type { LedgerBook } from "../core/types.ts";

const Composer = lazy(() =>
  import("../components/Composer.tsx").then((m) => ({ default: m.Composer })),
);

export function WelcomePage({
  connectedEmail,
  connecting,
  hasOfflineBooks,
  onConnectGoogle,
  onResumeOffline,
  onCreateBook,
  onRestoreBooks,
  onSwitchAccount,
  onPinConfigured,
}: {
  connectedEmail?: string;
  connecting?: boolean;
  hasOfflineBooks?: boolean;
  onConnectGoogle: () => Promise<void>;
  onResumeOffline?: () => void;
  onCreateBook: (book: LedgerBook) => Promise<void>;
  onRestoreBooks: (books: LedgerBook[]) => Promise<void>;
  onSwitchAccount?: () => void;
  onPinConfigured?: (record: PinRecord, recoveryCode: string) => void;
}) {
  const { lang, setLang, t } = useI18n();
  const [offlineMode, setOfflineMode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [pinLen, setPinLen] = useState<PinLength>(4);
  const [pinVal, setPinVal] = useState("");
  const [pinConfirm, setPinConfirm] = useState("");
  const [pinEmail, setPinEmail] = useState(connectedEmail || "");

  async function handleGoogle() {
    setBusy(true);
    setErr("");
    try {
      await onConnectGoogle();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleFile(file: File) {
    setBusy(true);
    setErr("");
    try {
      const books = await decodeCompact(await file.arrayBuffer());
      await onRestoreBooks(books);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="welcome-stage pin-liquid-stage">
      <div className="pin-liquid-orb orb-a" aria-hidden="true" />
      <div className="pin-liquid-orb orb-b" aria-hidden="true" />
      <section className="welcome-card welcome-minimal-card">
        <div className="between" style={{ gap: 12, flexWrap: "wrap", alignItems: "center" }}>
          <div className="brand-lockup" style={{ flexDirection: "column", alignItems: "flex-start", gap: 4 }}>
            <BrandWordmark height={36} />
            <small className="muted" style={{ fontSize: 11, fontWeight: 500, letterSpacing: "0.02em" }}>
              by Rovique Labs
            </small>
          </div>
          <label
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              fontSize: 12,
              color: "var(--ink-2)",
            }}
          >
            <Globe size={14} />
            <select
              aria-label={t("label.language")}
              value={lang}
              onChange={(e) => setLang(e.target.value as LangCode)}
              style={{
                width: "auto",
                minHeight: 32,
                padding: "4px 28px 4px 10px",
                fontSize: 12,
                borderRadius: 999,
              }}
            >
              {LANGUAGE_OPTIONS.map((opt) => (
                <option key={opt.code} value={opt.code}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        {connectedEmail && (
          <span className="badge accent" style={{ alignSelf: "flex-start" }}>
            {connectedEmail}
          </span>
        )}

        {connectedEmail || offlineMode ? (
          <>
            <div className="welcome-hero">
              <h1>{t("welcome.setupTitle")}</h1>
              <p>
                {connectedEmail
                  ? "Connected. Create your business to sync with Google Drive."
                  : "Saved on this device. Connect Google anytime in Settings."}
              </p>
            </div>
            <details
              style={{
                border: "1px solid var(--line)",
                borderRadius: 14,
                padding: "10px 14px",
                background: "var(--bg)",
              }}
            >
              <summary
                style={{
                  fontSize: 13,
                  fontWeight: 600,
                  display: "flex",
                  alignItems: "center",
                  gap: 7,
                  cursor: "pointer",
                }}
              >
                <Lock size={14} />
                Set App Lock PIN (optional · 4 or 6 digits)
              </summary>
              <div className="stack" style={{ marginTop: 10 }}>
                <div className="form-grid">
                  <label className="field">
                    PIN digits
                    <select
                      value={pinLen}
                      onChange={(e) => {
                        setPinLen(Number(e.target.value) as PinLength);
                        setPinVal("");
                        setPinConfirm("");
                      }}
                    >
                      <option value={4}>4-digit PIN</option>
                      <option value={6}>6-digit PIN</option>
                    </select>
                  </label>
                  <label className="field">
                    Recovery email (optional)
                    <input
                      type="email"
                      value={pinEmail || connectedEmail || ""}
                      onChange={(e) => setPinEmail(e.target.value)}
                      placeholder="you@gmail.com"
                    />
                  </label>
                  <label className="field">
                    PIN ({pinLen} digits, optional)
                    <input
                      type="password"
                      inputMode="numeric"
                      maxLength={pinLen}
                      value={pinVal}
                      onChange={(e) =>
                        setPinVal(
                          e.target.value.replace(/\D+/g, "").slice(0, pinLen),
                        )
                      }
                      placeholder={pinLen === 4 ? "••••" : "••••••"}
                    />
                  </label>
                  <label className="field">
                    Confirm PIN
                    <input
                      type="password"
                      inputMode="numeric"
                      maxLength={pinLen}
                      value={pinConfirm}
                      onChange={(e) =>
                        setPinConfirm(
                          e.target.value.replace(/\D+/g, "").slice(0, pinLen),
                        )
                      }
                      placeholder={pinLen === 4 ? "••••" : "••••••"}
                    />
                  </label>
                </div>
              </div>
            </details>

            <Suspense fallback={<AppLoader compact label="Opening setup…" />}>
              <Composer
                mode="NewBusiness"
                onSaveSale={async () => {}}
                onSavePurchase={async () => {}}
                onSaveExpense={async () => {}}
                onSaveProduct={async () => {}}
                onSaveParty={async () => {}}
                onSaveProfile={async (input) => {
                  if (pinVal.trim()) {
                    if (!validatePinFormat(pinVal, pinLen)) {
                      throw Error(`Enter a valid ${pinLen}-digit numeric PIN`);
                    }
                    if (pinVal !== pinConfirm) {
                      throw Error("PIN confirmation does not match");
                    }
                    const saved = await savePinForScope({
                      email: connectedEmail,
                      pin: pinVal,
                      length: pinLen,
                      recoveryEmail: (pinEmail || connectedEmail || "").trim() || undefined,
                    });
                    onPinConfigured?.(saved.record, saved.recoveryCode);
                  }
                  await onCreateBook(createBook(input));
                }}
              />
            </Suspense>
            <div>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() =>
                  connectedEmail ? onSwitchAccount?.() : setOfflineMode(false)
                }
              >
                {connectedEmail ? "Switch Google account" : "Back"}
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="welcome-hero">
              <h1>{t("welcome.headline")}</h1>
              <p>{t("welcome.sub")}</p>
            </div>

            <button
              type="button"
              className="google-cta"
              disabled={busy || connecting || !googleConfigured}
              onClick={handleGoogle}
            >
              <Cloud size={18} />
              {busy || connecting
                ? "Connecting Google Drive…"
                : t("welcome.google")}
            </button>

            <small
              className="muted"
              style={{ textAlign: "center", fontSize: 12, marginTop: -4 }}
            >
              Includes a 7-day free trial · No card needed
            </small>

            {!googleConfigured && (
              <p className="info-banner" style={{ margin: 0 }}>
                <span>
                  Add <code>VITE_GOOGLE_CLIENT_ID</code> to{" "}
                  <code>.env.local</code> and rebuild to enable Google Drive
                  sync. Offline mode works right now below.
                </span>
              </p>
            )}

            <div className="divider">or try without signing in</div>

            <div className="strip">
              <button
                type="button"
                className="btn"
                style={{ flex: 1 }}
                onClick={() => {
                  if (hasOfflineBooks && onResumeOffline) onResumeOffline();
                  else setOfflineMode(true);
                }}
              >
                <HardDrive size={16} />
                {hasOfflineBooks
                  ? t("welcome.resumeOffline")
                  : t("welcome.offline")}
              </button>
              <label
                className="btn"
                style={{ flex: 1, position: "relative" }}
              >
                <Upload size={16} />
                Restore backup
                <input
                  type="file"
                  accept=".lgz,.folio"
                  style={{
                    position: "absolute",
                    inset: 0,
                    opacity: 0,
                    cursor: "pointer",
                  }}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) handleFile(file);
                    e.target.value = "";
                  }}
                />
              </label>
            </div>
          </>
        )}

        {err && (
          <p className="alert-banner" role="alert" style={{ margin: 0 }}>
            {err}
          </p>
        )}

        <div
          className="muted"
          style={{
            display: "flex",
            justifyContent: "center",
            gap: 12,
            fontSize: 11.5,
            marginTop: -4,
          }}
        >
          <a href="/privacy" style={{ color: "inherit" }}>
            Privacy Policy
          </a>
          <span aria-hidden="true">·</span>
          <a href="/terms" style={{ color: "inherit" }}>
            Terms &amp; Refunds
          </a>
        </div>
      </section>
    </main>
  );
}
