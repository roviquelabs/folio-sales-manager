import { useMemo, useState } from "react";
import { BookOpen, Search, X } from "lucide-react";
import { GLOSSARY_TERMS, HELP_ARTICLES } from "../core/helpContent.ts";

export function HelpCentre() {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("All");

  const categories = useMemo(
    () => ["All", ...Array.from(new Set(HELP_ARTICLES.map((a) => a.category)))],
    [],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return HELP_ARTICLES.filter((a) => {
      if (category !== "All" && a.category !== category) return false;
      if (!q) return true;
      return `${a.category} ${a.title} ${a.body}`.toLowerCase().includes(q);
    });
  }, [query, category]);

  return (
    <section className="surface stack" style={{ gap: 14, minWidth: 0 }}>
      {/* Compact Header */}
      <div className="between" style={{ gap: 10, flexWrap: "wrap" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
          <span
            className="row-icon"
            style={{
              background: "var(--accent-soft)",
              color: "var(--accent)",
              flexShrink: 0,
            }}
          >
            <BookOpen size={17} aria-hidden="true" />
          </span>
          <div style={{ minWidth: 0 }}>
            <h3 style={{ margin: 0, fontSize: 16 }}>Help Centre</h3>
            <small className="muted">Plain-language guides and quick answers</small>
          </div>
        </div>
        <span className="badge">{filtered.length} guide{filtered.length === 1 ? "" : "s"}</span>
      </div>

      {/* Integrated Search Pill */}
      <label
        className="search-pill"
        style={{
          width: "100%",
          maxWidth: "none",
          flex: "none",
          order: 0,
          minHeight: 42,
        }}
      >
        <Search size={15} style={{ color: "var(--ink-3)", flexShrink: 0 }} aria-hidden="true" />
        <input
          type="search"
          placeholder="Search help articles…"
          aria-label="Search help articles"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          style={{ width: "100%", minWidth: 0 }}
        />
        {query && (
          <button
            type="button"
            className="btn btn-icon btn-ghost"
            aria-label="Clear search"
            onClick={() => setQuery("")}
            style={{ width: 28, height: 28, minHeight: 28, padding: 0, flexShrink: 0 }}
          >
            <X size={14} />
          </button>
        )}
      </label>

      {/* Horizontally Scrollable Category Chips (mobile-friendly) */}
      <div className="hc-chips" role="tablist" aria-label="Help categories">
        {categories.map((cat) => {
          const active = category === cat;
          return (
            <button
              key={cat}
              type="button"
              role="tab"
              aria-selected={active}
              className={`hc-chip${active ? " active" : ""}`}
              onClick={() => setCategory(cat)}
            >
              {cat}
            </button>
          );
        })}
      </div>

      {/* Grouped Articles List */}
      {filtered.length ? (
        <div
          style={{
            borderTop: "1px solid var(--border, var(--line))",
          }}
        >
          {filtered.map((a) => (
            <article
              key={a.id}
              style={{
                padding: "13px 2px",
                borderBottom: "1px solid var(--border, var(--line))",
                display: "flex",
                flexDirection: "column",
                gap: 5,
              }}
            >
              <div className="between" style={{ gap: 8, alignItems: "flex-start" }}>
                <strong style={{ fontSize: 14, lineHeight: 1.35, minWidth: 0 }}>
                  {a.title}
                </strong>
                <span
                  className="badge"
                  style={{ fontSize: 10.5, flexShrink: 0, whiteSpace: "nowrap" }}
                >
                  {a.category}
                </span>
              </div>
              <p
                className="muted"
                style={{ margin: 0, fontSize: 13, lineHeight: 1.5 }}
              >
                {a.body}
              </p>
            </article>
          ))}
        </div>
      ) : (
        <div style={{ textAlign: "center", padding: "24px 12px" }}>
          <strong style={{ fontSize: 14, display: "block", marginBottom: 4 }}>
            No matching guides
          </strong>
          <small className="muted">
            Try another search term or switch back to All categories.
          </small>
        </div>
      )}

      {/* Compact Glossary */}
      <details style={{ paddingTop: 4 }}>
        <summary
          style={{
            cursor: "pointer",
            fontSize: 13,
            fontWeight: 600,
            color: "var(--muted)",
            padding: "4px 0",
          }}
        >
          Quick glossary ({Object.keys(GLOSSARY_TERMS).length} terms)
        </summary>
        <div className="stack" style={{ gap: 6, marginTop: 8 }}>
          {Object.entries(GLOSSARY_TERMS).map(([term, def]) => (
            <div key={term} style={{ fontSize: 12.5, lineHeight: 1.45 }}>
              <strong style={{ textTransform: "capitalize" }}>
                {term.replace(/([A-Z])/g, " $1")}:
              </strong>{" "}
              <span className="muted">{def}</span>
            </div>
          ))}
        </div>
      </details>
    </section>
  );
}
