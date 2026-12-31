import { useMemo, useState } from "react";
import { BookOpen, Search } from "lucide-react";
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
    <section className="surface stack" style={{ gap: 12 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <span className="row-icon" style={{ background: "var(--accent-soft)", color: "var(--accent)" }}>
          <BookOpen size={17} />
        </span>
        <div>
          <h3 style={{ margin: 0, fontSize: 16 }}>Help Centre</h3>
          <small className="muted">Quick answers and plain-language guides</small>
        </div>
      </div>

      <label className="search-box">
        <Search size={15} />
        <input
          placeholder="Search help articles…"
          aria-label="Search help articles"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>

      <div className="strip" style={{ gap: 6, flexWrap: "wrap" }}>
        {categories.map((cat) => (
          <button
            key={cat}
            type="button"
            className={`btn btn-sm${category === cat ? " btn-accent" : " btn-ghost"}`}
            onClick={() => setCategory(cat)}
          >
            {cat}
          </button>
        ))}
      </div>

      <div className="stack" style={{ gap: 8 }}>
        {filtered.length ? (
          filtered.map((a) => (
            <div
              key={a.id}
              className="surface-subtle stack"
              style={{ padding: "11px 13px", borderRadius: 12, gap: 4 }}
            >
              <div className="between" style={{ gap: 8 }}>
                <strong style={{ fontSize: 13.5 }}>{a.title}</strong>
                <span className="badge" style={{ fontSize: 10.5 }}>{a.category}</span>
              </div>
              <small className="muted" style={{ lineHeight: 1.5 }}>{a.body}</small>
            </div>
          ))
        ) : (
          <small className="muted">No help articles matched your search.</small>
        )}
      </div>

      <div className="stack" style={{ gap: 6, paddingTop: 6, borderTop: "1px solid var(--line)" }}>
        <small className="muted" style={{ fontWeight: 600 }}>Quick glossary</small>
        <div className="stack" style={{ gap: 4 }}>
          {Object.entries(GLOSSARY_TERMS).map(([term, def]) => (
            <div key={term} style={{ fontSize: 12.5, lineHeight: 1.45 }}>
              <strong style={{ textTransform: "capitalize" }}>
                {term.replace(/([A-Z])/g, " $1")}:
              </strong>{" "}
              <span className="muted">{def}</span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
