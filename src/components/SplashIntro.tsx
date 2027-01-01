import { useEffect, useState } from "react";

const SESSION_KEY = "folioSplashShown";
const EXIT_AT_MS = 1480;
const UNMOUNT_AT_MS = 1980;

/**
 * Apple-minimal, GPU-accelerated app-intro logo splash animation.
 * Plays once per session (on initial app/tab open), supports tap-to-skip,
 * respects prefers-reduced-motion, and never blocks data loading underneath.
 */
export function SplashIntro() {
  const [phase, setPhase] = useState<"intro" | "exit" | "done">(() => {
    if (typeof window === "undefined") return "done";
    try {
      if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
        return "done";
      }
      if (sessionStorage.getItem(SESSION_KEY) === "1") {
        return "done";
      }
      sessionStorage.setItem(SESSION_KEY, "1");
    } catch {
      // ignore storage errors
    }
    return "intro";
  });

  useEffect(() => {
    if (phase === "done") return;
    const tExit = window.setTimeout(() => setPhase("exit"), EXIT_AT_MS);
    const tDone = window.setTimeout(() => setPhase("done"), UNMOUNT_AT_MS);
    return () => {
      window.clearTimeout(tExit);
      window.clearTimeout(tDone);
    };
  }, []);

  if (phase === "done") return null;

  return (
    <div
      className={`splash-intro${phase === "exit" ? " is-exiting" : ""}`}
      role="status"
      aria-label="Opening Folio - Sales Manager"
      onClick={() => setPhase("exit")}
    >
      <div className="splash-aura" aria-hidden="true" />
      <div className="splash-ring" aria-hidden="true" />
      <div className="splash-lockup">
        <div className="splash-mark-wrap">
          <img
            src="/app-icon.png"
            alt=""
            className="splash-mark"
            width={72}
            height={72}
            draggable={false}
          />
          <span className="splash-sheen" aria-hidden="true" />
        </div>
        <div className="splash-wordmark" aria-hidden="true">
          <span className="splash-title">Folio</span>
          <span className="splash-sub">SALES MANAGER</span>
        </div>
      </div>
      <span className="splash-credit" aria-hidden="true">
        by Rovique Labs
      </span>
      <span className="splash-progress" aria-hidden="true">
        <span className="splash-progress-fill" />
      </span>
    </div>
  );
}
