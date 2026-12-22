import { useCallback, useEffect, useState } from "react";
import { Delete, KeyRound, Lock, LogOut, Mail, ShieldCheck } from "lucide-react";
import {
  maskEmail,
  savePinForScope,
  validatePinFormat,
  verifyPinAgainstRecord,
  verifyRecoveryCodeAgainstRecord,
  type PinLength,
  type PinRecord,
} from "../core/pin.ts";
import { googleConfigured, signInWithGoogle } from "../storage/drive.ts";
import { BrandWordmark } from "./UI.tsx";

export function PinLockScreen({
  record,
  accountEmail,
  businessName,
  onUnlocked,
  onPinUpdated,
  onSignOut,
}: {
  record: PinRecord;
  accountEmail?: string;
  businessName: string;
  onUnlocked: () => void;
  onPinUpdated: (next: PinRecord) => void;
  onSignOut: () => void;
}) {
  const [digits, setDigits] = useState("");
  const [err, setErr] = useState("");
  const [shake, setShake] = useState(false);
  const [busy, setBusy] = useState(false);

  // Recovery flow
  const [forgotMode, setForgotMode] = useState(false);
  const [emailVerified, setEmailVerified] = useState(false);
  const [codeInput, setCodeInput] = useState("");
  const [newLength, setNewLength] = useState<PinLength>(record.length);
  const [newPin, setNewPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");

  const expectedEmail = record.recoveryEmail || accountEmail || "";

  const triggerShake = useCallback((msg: string) => {
    setErr(msg);
    setShake(true);
    setDigits("");
    setTimeout(() => setShake(false), 420);
  }, []);

  const attemptUnlock = useCallback(
    async (candidate: string) => {
      setBusy(true);
      setErr("");
      try {
        const ok = await verifyPinAgainstRecord(candidate, record);
        if (ok) {
          onUnlocked();
        } else {
          triggerShake("Incorrect PIN. Please try again.");
        }
      } finally {
        setBusy(false);
      }
    },
    [record, onUnlocked, triggerShake],
  );

  const pressDigit = useCallback(
    (d: string) => {
      if (busy || forgotMode) return;
      setErr("");
      setDigits((prev) => {
        if (prev.length >= record.length) return prev;
        const next = prev + d;
        if (next.length === record.length) {
          void attemptUnlock(next);
        }
        return next;
      });
    },
    [busy, forgotMode, record.length, attemptUnlock],
  );

  const pressBackspace = useCallback(() => {
    if (busy || forgotMode) return;
    setDigits((prev) => prev.slice(0, -1));
  }, [busy, forgotMode]);

  useEffect(() => {
    if (forgotMode) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (/^\d$/.test(e.key)) {
        e.preventDefault();
        pressDigit(e.key);
      } else if (e.key === "Backspace") {
        e.preventDefault();
        pressBackspace();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [forgotMode, pressDigit, pressBackspace]);

  async function handleGoogleEmailVerify() {
    setBusy(true);
    setErr("");
    try {
      const s = await signInWithGoogle(expectedEmail);
      if (
        expectedEmail &&
        s.user.email.toLowerCase() !== expectedEmail.toLowerCase()
      ) {
        throw Error(`Sign in with ${maskEmail(expectedEmail)} to reset this PIN`);
      }
      setEmailVerified(true);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleVerifyCode(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      const ok = await verifyRecoveryCodeAgainstRecord(codeInput, record);
      if (!ok) {
        throw Error("Recovery code did not match");
      }
      setEmailVerified(true);
    } catch (error) {
      setErr((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveNewPin(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      if (!validatePinFormat(newPin, newLength)) {
        throw Error(`Enter a valid ${newLength}-digit PIN`);
      }
      if (newPin !== confirmPin) {
        throw Error("PIN confirmation does not match");
      }
      const { record: updated } = await savePinForScope({
        email: accountEmail,
        pin: newPin,
        length: newLength,
        recoveryEmail: expectedEmail || undefined,
      });
      onPinUpdated(updated);
      onUnlocked();
    } catch (error) {
      setErr((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="welcome-stage">
      <section className="welcome-card" style={{ maxWidth: 400 }}>
        <div className="between" style={{ alignItems: "center", gap: 12 }}>
          <div className="brand-lockup" style={{ flexDirection: "column", alignItems: "flex-start", gap: 4 }}>
            <BrandWordmark height={34} />
            <small className="muted" style={{ fontSize: 11, fontWeight: 500 }}>
              {accountEmail || businessName}
            </small>
          </div>
          <span className="badge accent">
            <Lock size={11} />
            Locked
          </span>
        </div>

        {!forgotMode ? (
          <>
            <div style={{ textAlign: "center", paddingTop: 4 }}>
              <h2 style={{ margin: "0 0 4px", fontSize: 20 }}>
                Enter {record.length}-digit PIN
              </h2>
              <p className="muted" style={{ margin: 0 }}>
                Unlock your workspace
              </p>
            </div>

            <div
              className={`pin-dots${shake ? " pin-shake" : ""}`}
              aria-label={`Entered ${digits.length} of ${record.length} digits`}
            >
              {Array.from({ length: record.length }, (_, i) => (
                <span
                  key={i}
                  className={`pin-dot${i < digits.length ? " filled" : ""}`}
                />
              ))}
            </div>

            {err && (
              <p
                className="alert-banner"
                role="alert"
                style={{ margin: 0, textAlign: "center" }}
              >
                {err}
              </p>
            )}

            <div className="pin-pad" role="group" aria-label="PIN keypad">
              {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
                <button
                  key={d}
                  type="button"
                  className="pin-key"
                  disabled={busy}
                  onClick={() => pressDigit(d)}
                >
                  {d}
                </button>
              ))}
              <button
                type="button"
                className="pin-key pin-key-util"
                disabled={busy}
                onClick={() => {
                  setDigits("");
                  setErr("");
                }}
              >
                Clear
              </button>
              <button
                type="button"
                className="pin-key"
                disabled={busy}
                onClick={() => pressDigit("0")}
              >
                0
              </button>
              <button
                type="button"
                className="pin-key pin-key-util"
                aria-label="Backspace"
                disabled={busy}
                onClick={pressBackspace}
              >
                <Delete size={18} />
              </button>
            </div>

            <div className="between" style={{ paddingTop: 4 }}>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => {
                  setForgotMode(true);
                  setEmailVerified(false);
                  setErr("");
                }}
              >
                <KeyRound size={14} />
                Forgot PIN? Reset via email
              </button>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={onSignOut}
              >
                <LogOut size={14} />
                Log out
              </button>
            </div>
          </>
        ) : emailVerified ? (
          <form className="stack" onSubmit={handleSaveNewPin}>
            <div className="strip">
              <span className="badge good">
                <ShieldCheck size={12} />
                Verified
              </span>
              <strong style={{ fontSize: 15 }}>Set new App PIN</strong>
            </div>

            <label className="field">
              PIN length
              <select
                value={newLength}
                onChange={(e) => {
                  setNewLength(Number(e.target.value) as PinLength);
                  setNewPin("");
                  setConfirmPin("");
                }}
              >
                <option value={4}>4-digit PIN</option>
                <option value={6}>6-digit PIN</option>
              </select>
            </label>

            <label className="field">
              New {newLength}-digit PIN
              <input
                type="password"
                inputMode="numeric"
                pattern={`\\d{${newLength}}`}
                maxLength={newLength}
                required
                value={newPin}
                onChange={(e) =>
                  setNewPin(e.target.value.replace(/\D+/g, "").slice(0, newLength))
                }
                placeholder={newLength === 4 ? "••••" : "••••••"}
              />
            </label>

            <label className="field">
              Confirm PIN
              <input
                type="password"
                inputMode="numeric"
                pattern={`\\d{${newLength}}`}
                maxLength={newLength}
                required
                value={confirmPin}
                onChange={(e) =>
                  setConfirmPin(
                    e.target.value.replace(/\D+/g, "").slice(0, newLength),
                  )
                }
                placeholder={newLength === 4 ? "••••" : "••••••"}
              />
            </label>

            {err && (
              <p className="alert-banner" role="alert" style={{ margin: 0 }}>
                {err}
              </p>
            )}

            <div className="strip">
              <button
                type="submit"
                className="btn btn-primary"
                disabled={busy}
                style={{ flex: 1 }}
              >
                Save new PIN &amp; Unlock
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => {
                  setForgotMode(false);
                  setEmailVerified(false);
                  setErr("");
                }}
              >
                Back
              </button>
            </div>
          </form>
        ) : (
          <div className="stack">
            <h3 style={{ margin: 0 }}>Reset PIN via Email</h3>
            <p className="muted" style={{ margin: 0 }}>
              {expectedEmail
                ? `Verify ownership of ${maskEmail(expectedEmail)} with Google Sign-In, or enter the recovery code emailed when you set your PIN.`
                : "Enter the recovery code you emailed to yourself when enabling the PIN."}
            </p>

            {googleConfigured && expectedEmail && (
              <button
                type="button"
                className="google-cta"
                disabled={busy}
                onClick={handleGoogleEmailVerify}
              >
                <Mail size={17} />
                Verify {maskEmail(expectedEmail)} with Google
              </button>
            )}

            <form className="stack" onSubmit={handleVerifyCode}>
              <label className="field">
                Email Recovery Code
                <input
                  value={codeInput}
                  onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
                  placeholder="FOLIO-XXXX-XXXX"
                />
              </label>

              {err && (
                <p className="alert-banner" role="alert" style={{ margin: 0 }}>
                  {err}
                </p>
              )}

              <div className="strip">
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={busy || !codeInput.trim()}
                  style={{ flex: 1 }}
                >
                  Verify recovery code
                </button>
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => {
                    setForgotMode(false);
                    setErr("");
                  }}
                >
                  Back
                </button>
              </div>
            </form>
          </div>
        )}
      </section>
    </main>
  );
}
