import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  ArrowLeft,
  Ban,
  CheckCircle2,
  Copy,
  Crown,
  KeyRound,
  RefreshCw,
  Search,
  Shield,
  Sparkles,
  Trash2,
  UserPlus,
  Users,
} from "lucide-react";
import { APP_NAME, APP_ORG } from "../core/appMeta.ts";
import { resolveApiUrl } from "../core/subscription.ts";
import { BrandWordmark } from "../components/UI.tsx";

type AdminUser = {
  email: string;
  name?: string;
  businessName?: string;
  plan: "trial" | "1m" | "1y" | "lifetime" | "revoked";
  revoked?: boolean;
  source?: string;
  trialStartedAt?: string;
  trialEndsAt?: string;
  activeUntil?: string;
  notes?: string;
  amountPaidInr?: number;
  lastOrderId?: string;
  createdAt?: string;
  updatedAt?: string;
  lastSeenAt?: string;
};

type AdminStats = {
  total: number;
  lifetime: number;
  paid: number;
  trial: number;
  revenueInr: number;
};

const ADMIN_SESSION_KEY = "folioAdminKey";

function formatShortDate(iso?: string): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString();
}

export function AdminPortalPage({
  signedInEmail,
  onBack,
  onToast,
}: {
  signedInEmail?: string;
  onBack: () => void;
  onToast: (msg: string) => void;
}) {
  const [passkey, setPasskey] = useState(
    () => sessionStorage.getItem(ADMIN_SESSION_KEY) || "",
  );
  const [adminEmail, setAdminEmail] = useState(
    () => signedInEmail || localStorage.getItem("ledgerlyEmail") || "",
  );
  const [unlocked, setUnlocked] = useState(false);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [stats, setStats] = useState<AdminStats>({
    total: 0,
    lifetime: 0,
    paid: 0,
    trial: 0,
    revenueInr: 0,
  });
  const [persistence, setPersistence] = useState<"kv" | "memory">("memory");
  const [loading, setLoading] = useState(false);
  const [authErr, setAuthErr] = useState("");
  const [actionMsg, setActionMsg] = useState("");

  // Grant form state
  const [grantEmail, setGrantEmail] = useState("");
  const [grantPlan, setGrantPlan] = useState<"lifetime" | "1y" | "1m" | "trial">(
    "lifetime",
  );
  const [grantNotes, setGrantNotes] = useState("");
  const [issuedCode, setIssuedCode] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Filter / search
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<
    "all" | "lifetime" | "paid" | "trial" | "revoked"
  >("all");

  const headers = useMemo(() => {
    const emailToUse = (adminEmail || signedInEmail || "").trim().toLowerCase();
    const h: Record<string, string> = {
      "Content-Type": "application/json",
      "x-admin-key": passkey.trim(),
    };
    if (emailToUse) h["x-admin-email"] = emailToUse;
    return h;
  }, [passkey, adminEmail, signedInEmail]);

  const loadDirectory = useCallback(
    async (explicitKey?: string, keepUnlockedOnError = false) => {
      const keyToUse = (explicitKey ?? passkey).trim();
      const emailToUse = (adminEmail || signedInEmail || "").trim().toLowerCase();
      if (!keyToUse) return;
      setLoading(true);
      setAuthErr("");
      try {
        const res = await fetch(resolveApiUrl("/api/admin-users"), {
          headers: {
            "x-admin-key": keyToUse,
            ...(emailToUse ? { "x-admin-email": emailToUse } : {}),
          },
          cache: "no-store",
        });
        const ct = res.headers.get("content-type") || "";
        if (!ct.includes("application/json")) {
          throw new Error(
            "Admin API (/api/admin-users) is available when deployed on Vercel (or running `vercel dev`).",
          );
        }
        const data = (await res.json()) as {
          error?: string;
          users?: AdminUser[];
          stats?: AdminStats;
          persistence?: "kv" | "memory";
        };
        if (!res.ok) {
          const err = new Error(data.error || "Invalid admin passkey.");
          (err as Error & { status?: number }).status = res.status;
          throw err;
        }
        sessionStorage.setItem(ADMIN_SESSION_KEY, keyToUse);
        setUsers(data.users || []);
        if (data.stats) setStats(data.stats);
        if (data.persistence) setPersistence(data.persistence);
        setUnlocked(true);
      } catch (ex) {
        const err = ex as Error & { status?: number };
        setAuthErr(err.message || "Could not load admin portal.");
        if (!keepUnlockedOnError || err.status === 401 || err.status === 403) {
          setUnlocked(false);
        }
      } finally {
        setLoading(false);
      }
    },
    [passkey, adminEmail, signedInEmail],
  );

  useEffect(() => {
    if (passkey && !unlocked) {
      void loadDirectory(passkey);
    }
  }, []); // auto-restore session passkey once on mount

  async function handleUnlock(e: FormEvent) {
    e.preventDefault();
    await loadDirectory(passkey);
  }

  async function updateAccess(
    email: string,
    plan: "lifetime" | "1y" | "1m" | "trial" | "revoked",
    notes?: string,
  ): Promise<boolean> {
    setSubmitting(true);
    setActionMsg("");
    setIssuedCode("");
    setAuthErr("");
    try {
      const res = await fetch(resolveApiUrl("/api/admin-users"), {
        method: "POST",
        headers,
        body: JSON.stringify({
          action: "grant",
          email,
          plan,
          notes,
        }),
      });
      const data = (await res.json()) as {
        error?: string;
        user?: AdminUser;
        licenseCode?: string;
      };
      if (!res.ok) throw new Error(data.error || "Update failed.");
      if (data.licenseCode) setIssuedCode(data.licenseCode);
      if (data.user) {
        setUsers((prev) => {
          const rest = prev.filter((u) => u.email !== data.user!.email);
          return [data.user!, ...rest];
        });
      }
      setActionMsg(`Updated ${email} → ${plan.toUpperCase()}`);
      onToast(`Updated ${email} to ${plan}`);
      await loadDirectory(undefined, true);
      return true;
    } catch (ex) {
      setAuthErr((ex as Error).message || "Could not update user.");
      return false;
    } finally {
      setSubmitting(false);
    }
  }

  async function handleGrantSubmit(e: FormEvent) {
    e.preventDefault();
    if (!grantEmail.trim()) {
      setAuthErr("Enter user's Gmail / email address.");
      return;
    }
    const ok = await updateAccess(
      grantEmail.trim().toLowerCase(),
      grantPlan,
      grantNotes,
    );
    if (ok) {
      setGrantEmail("");
      setGrantNotes("");
    }
  }

  async function handleDeleteUser(email: string) {
    setSubmitting(true);
    setAuthErr("");
    try {
      const res = await fetch(
        resolveApiUrl(`/api/admin-users?email=${encodeURIComponent(email)}`),
        { method: "DELETE", headers },
      );
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || "Delete failed.");
      onToast(`Removed ${email}`);
      await loadDirectory();
    } catch (ex) {
      setAuthErr((ex as Error).message || "Could not delete user.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCopyCode(email: string, plan: "lifetime" | "1y" | "1m") {
    try {
      const res = await fetch(resolveApiUrl("/api/admin-users"), {
        method: "POST",
        headers,
        body: JSON.stringify({ action: "issue_code", email, plan }),
      });
      const data = (await res.json()) as { licenseCode?: string; error?: string };
      if (!res.ok || !data.licenseCode) {
        throw new Error(data.error || "Could not generate code.");
      }
      setIssuedCode(data.licenseCode);
      await navigator.clipboard?.writeText(data.licenseCode);
      onToast(`Copied ${plan} code for ${email}`);
    } catch (ex) {
      setAuthErr((ex as Error).message || "Could not copy code.");
    }
  }

  const filteredUsers = useMemo(() => {
    const q = query.trim().toLowerCase();
    return users.filter((u) => {
      if (filter === "lifetime" && u.plan !== "lifetime") return false;
      if (filter === "paid" && u.plan !== "1m" && u.plan !== "1y") return false;
      if (filter === "trial" && u.plan !== "trial") return false;
      if (filter === "revoked" && !u.revoked && u.plan !== "revoked") return false;
      if (!q) return true;
      return `${u.email} ${u.name || ""} ${u.businessName || ""} ${u.notes || ""}`
        .toLowerCase()
        .includes(q);
    });
  }, [users, query, filter]);

  if (!unlocked) {
    return (
      <main className="welcome-stage">
        <section className="welcome-card" style={{ maxWidth: 420 }}>
          <div className="between" style={{ alignItems: "center" }}>
            <div className="brand-lockup" style={{ flexDirection: "column", alignItems: "flex-start", gap: 4 }}>
              <BrandWordmark height={34} />
              <small className="muted" style={{ fontSize: 11 }}>
                {APP_ORG} · SaaS Command Center
              </small>
            </div>
            <span className="badge accent">
              <Shield size={11} />
              Admin Only
            </span>
          </div>

          <div className="stack" style={{ gap: 6 }}>
            <h2 style={{ margin: 0, fontSize: 20 }}>Owner Admin Portal</h2>
            <p className="muted" style={{ margin: 0, lineHeight: 1.5 }}>
              Sign in with your <code>ADMIN_PORTAL_KEY</code> to manage SaaS users,
              grant Lifetime Free access, and view subscription revenue.
            </p>
          </div>

          <form className="stack" style={{ gap: 12 }} onSubmit={handleUnlock}>
            <label className="field">
              Admin Email
              <input
                type="email"
                required
                value={adminEmail}
                onChange={(e) => setAdminEmail(e.target.value)}
                placeholder="owner@yourdomain.com"
              />
            </label>
            <label className="field">
              Admin Passkey
              <input
                type="password"
                required
                value={passkey}
                onChange={(e) => setPasskey(e.target.value)}
                placeholder="Enter ADMIN_PORTAL_KEY"
              />
            </label>
            {authErr && (
              <p className="alert-banner" role="alert" style={{ margin: 0 }}>
                {authErr}
              </p>
            )}
            <div className="between" style={{ gap: 8 }}>
              <button type="button" className="btn btn-ghost" onClick={onBack}>
                <ArrowLeft size={15} />
                Back to App
              </button>
              <button type="submit" className="btn btn-primary" disabled={loading}>
                <KeyRound size={15} />
                {loading ? "Opening…" : "Open Portal"}
              </button>
            </div>
          </form>
        </section>
      </main>
    );
  }

  return (
    <div className="page-wrap" style={{ maxWidth: 1080 }}>
      <div className="between" style={{ flexWrap: "wrap", gap: 12 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <button type="button" className="btn btn-sm" onClick={onBack}>
            <ArrowLeft size={14} />
            App
          </button>
          <div>
            <h1 style={{ margin: 0, fontSize: 24, letterSpacing: "-0.03em" }}>
              Owner Admin Portal
            </h1>
            <small className="muted">
              {APP_NAME} · Signed in as {signedInEmail || "Owner"}
            </small>
          </div>
        </div>

        <div className="strip">
          <span className={`badge ${persistence === "kv" ? "good" : "warn"}`}>
            {persistence === "kv"
              ? "Cloud KV Persistent"
              : "Memory Store (Add Upstash KV for permanent history)"}
          </span>
          <button
            type="button"
            className="btn btn-sm"
            disabled={loading}
            onClick={() => void loadDirectory()}
          >
            <RefreshCw size={14} className={loading ? "spin" : undefined} />
            Refresh
          </button>
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={() => {
              sessionStorage.removeItem(ADMIN_SESSION_KEY);
              setPasskey("");
              setUnlocked(false);
            }}
          >
            Lock Admin
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="kpi-grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(175px, 1fr))" }}>
        <div className="kpi-tile">
          <span className="muted">Total Users</span>
          <strong>{stats.total}</strong>
        </div>
        <div className="kpi-tile">
          <span className="muted">Active Paid · Revenue</span>
          <strong>
            {stats.paid} · ₹{stats.revenueInr.toLocaleString("en-IN")}
          </strong>
        </div>
        <div className="kpi-tile">
          <span className="muted">Lifetime Free VIPs</span>
          <strong style={{ color: "var(--green)" }}>{stats.lifetime}</strong>
        </div>
        <div className="kpi-tile">
          <span className="muted">7-Day Active Trials</span>
          <strong>{stats.trial}</strong>
        </div>
      </div>

      {/* Grant Lifetime Free / Paid Access Card */}
      <section className="surface stack">
        <div className="between" style={{ flexWrap: "wrap", gap: 8 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <span
              className="row-icon"
              style={{ background: "var(--green-soft)", color: "var(--green)" }}
            >
              <Crown size={18} />
            </span>
            <div>
              <h3 style={{ margin: 0 }}>Grant Free Access or Issue Code</h3>
              <small className="muted">
                Give yourself, friends, or partners Lifetime Free forever by email—or generate an offline code.
              </small>
            </div>
          </div>
        </div>

        <form className="form-grid" onSubmit={handleGrantSubmit}>
          <label className="field">
            User Gmail / Email
            <input
              type="email"
              required
              value={grantEmail}
              onChange={(e) => setGrantEmail(e.target.value)}
              placeholder="friend@gmail.com"
            />
          </label>
          <label className="field">
            Access Plan
            <select
              value={grantPlan}
              onChange={(e) =>
                setGrantPlan(
                  e.target.value as "lifetime" | "1y" | "1m" | "trial",
                )
              }
            >
              <option value="lifetime">Lifetime Free Forever (VIP)</option>
              <option value="1y">1 Year Free (365 days)</option>
              <option value="1m">1 Month Free (30 days)</option>
              <option value="trial">Reset 7-Day Trial</option>
            </select>
          </label>
          <label className="field full">
            Note / Label (optional)
            <input
              value={grantNotes}
              onChange={(e) => setGrantNotes(e.target.value)}
              placeholder="e.g. Friend / Beta Partner / Store Owner"
            />
          </label>
          <div className="full strip">
            <button
              type="submit"
              className="btn btn-accent"
              disabled={submitting}
            >
              <UserPlus size={15} />
              {submitting ? "Saving…" : "Grant Access Instantly"}
            </button>
          </div>
        </form>

        {authErr && (
          <p className="alert-banner" role="alert" style={{ margin: 0 }}>
            {authErr}
          </p>
        )}

        {(actionMsg || issuedCode) && (
          <div className="info-banner" style={{ alignItems: "flex-start" }}>
            <div className="stack" style={{ gap: 4, minWidth: 0, flex: 1 }}>
              <strong style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                <CheckCircle2 size={14} />
                {actionMsg || "Activation code generated"}
              </strong>
              {issuedCode && (
                <code
                  style={{
                    fontSize: 11.5,
                    wordBreak: "break-all",
                    display: "block",
                  }}
                >
                  {issuedCode}
                </code>
              )}
            </div>
            {issuedCode && (
              <button
                type="button"
                className="btn btn-sm btn-accent"
                onClick={() => {
                  void navigator.clipboard?.writeText(issuedCode);
                  onToast("Copied activation code");
                }}
              >
                <Copy size={13} />
                Copy Code
              </button>
            )}
          </div>
        )}
      </section>

      {/* Users Directory */}
      <section className="surface stack">
        <div className="between" style={{ flexWrap: "wrap", gap: 10 }}>
          <div className="strip">
            <Users size={16} />
            <h3 style={{ margin: 0 }}>SaaS Users ({filteredUsers.length})</h3>
          </div>
          <label className="search-pill" style={{ width: "100%", maxWidth: 280, flex: "1 1 200px" }}>
            <Search size={14} style={{ color: "var(--ink-3)" }} />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search email, name, notes…"
            />
          </label>
        </div>

        <div className="strip">
          {(
            [
              ["all", "All"],
              ["lifetime", "Lifetime Free"],
              ["paid", "Paid (1M / 1Y)"],
              ["trial", "7d Trial"],
              ["revoked", "Revoked"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={`btn btn-sm ${filter === id ? "btn-primary" : ""}`}
              onClick={() => setFilter(id)}
            >
              {label}
            </button>
          ))}
        </div>

        {filteredUsers.length ? (
          <div className="row-list">
            {filteredUsers.map((u) => {
              const badgeTone =
                u.revoked || u.plan === "revoked"
                  ? "bad"
                  : u.plan === "lifetime"
                    ? "good"
                    : u.plan === "1m" || u.plan === "1y"
                      ? "accent"
                      : "";
              return (
                <div
                  key={u.email}
                  className="row-item"
                  style={{ cursor: "default", flexWrap: "wrap", alignItems: "flex-start" }}
                >
                  <span style={{ flex: "1 1 220px", minWidth: 0 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      <strong style={{ fontSize: 13.5, wordBreak: "break-all" }}>
                        {u.email}
                      </strong>
                      <span className={`badge ${badgeTone}`}>
                        {u.plan === "lifetime" && <Sparkles size={10} />}
                        {u.revoked || u.plan === "revoked"
                          ? "Revoked"
                          : u.plan === "lifetime"
                            ? "Lifetime Free"
                            : u.plan === "1y"
                              ? "1 Year"
                              : u.plan === "1m"
                                ? "1 Month"
                                : "7d Trial"}
                      </span>
                      {u.source && (
                        <span className="badge" style={{ fontSize: 10.5 }}>
                          {u.source}
                        </span>
                      )}
                    </div>
                    <small className="muted" style={{ display: "block", marginTop: 3 }}>
                      {[
                        u.businessName || u.name,
                        u.notes,
                        u.amountPaidInr ? `Paid ₹${u.amountPaidInr}` : "",
                        u.plan === "1m" || u.plan === "1y"
                          ? `Exp: ${formatShortDate(u.activeUntil)}`
                          : u.plan === "trial"
                            ? `Trial ends: ${formatShortDate(u.trialEndsAt)}`
                            : "",
                        u.lastSeenAt ? `Seen: ${formatShortDate(u.lastSeenAt)}` : "",
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </small>
                  </span>

                  <div className="strip">
                    {u.plan !== "lifetime" && (
                      <button
                        type="button"
                        className="btn btn-sm btn-accent"
                        disabled={submitting}
                        onClick={() => void updateAccess(u.email, "lifetime")}
                      >
                        <Crown size={13} />
                        Make Lifetime Free
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={submitting}
                      onClick={() =>
                        void handleCopyCode(
                          u.email,
                          u.plan === "1m" || u.plan === "1y" ? u.plan : "lifetime",
                        )
                      }
                    >
                      <Copy size={13} />
                      Copy Code
                    </button>
                    {!u.revoked && u.plan !== "revoked" ? (
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        disabled={submitting || u.source === "owner"}
                        onClick={() => void updateAccess(u.email, "revoked")}
                      >
                        <Ban size={13} />
                        Revoke
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-sm"
                        disabled={submitting}
                        onClick={() => void updateAccess(u.email, "trial")}
                      >
                        Restore 7d Trial
                      </button>
                    )}
                    {u.source !== "owner" && (
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        aria-label={`Delete ${u.email}`}
                        disabled={submitting}
                        onClick={() => void handleDeleteUser(u.email)}
                      >
                        <Trash2 size={13} />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="muted" style={{ margin: 0 }}>
            No matching users yet. Grant access above or wait for users to sign in with Google.
          </p>
        )}
      </section>
    </div>
  );
}
