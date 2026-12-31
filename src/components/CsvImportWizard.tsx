import { useState } from "react";
import { CheckCircle2, Upload } from "lucide-react";
import {
  applyCsvImport,
  autoMapCsvColumns,
  CSV_FIELDS,
  parseCsvText,
  validateCsvRows,
  type CsvImportKind,
  type CsvValidatedRow,
} from "../core/csvImport.ts";
import type { LedgerBook } from "../core/types.ts";

export function CsvImportWizard({
  book,
  onSaveBook,
  onClose,
}: {
  book: LedgerBook;
  onSaveBook: (next: LedgerBook) => Promise<void>;
  onClose?: () => void;
}) {
  const [kind, setKind] = useState<CsvImportKind>("products");
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [headers, setHeaders] = useState<string[]>([]);
  const [rawRows, setRawRows] = useState<string[][]>([]);
  const [colMap, setColMap] = useState<Record<string, number>>({});
  const [validated, setValidated] = useState<CsvValidatedRow[]>([]);
  const [result, setResult] = useState<{ imported: number; skipped: number; failed: number } | null>(null);
  const [busy, setBusy] = useState(false);

  const handleLoadText = (text: string) => {
    const parsed = parseCsvText(text);
    setHeaders(parsed.headers);
    setRawRows(parsed.rows);
    setColMap(autoMapCsvColumns(kind, parsed.headers));
    if (parsed.headers.length && parsed.rows.length) {
      setStep(2);
    }
  };

  const handleValidate = () => {
    setBusy(true);
    setTimeout(() => {
      const checked = validateCsvRows(kind, rawRows, colMap, book);
      setValidated(checked);
      setBusy(false);
      setStep(3);
    }, 0);
  };

  const handleImport = async () => {
    setBusy(true);
    try {
      const summary = applyCsvImport(kind, validated, book);
      if (summary.imported > 0) {
        await onSaveBook(summary.book);
      }
      setResult({
        imported: summary.imported,
        skipped: summary.skipped,
        failed: summary.failed,
      });
      setStep(4);
    } finally {
      setBusy(false);
    }
  };

  const validCount = validated.filter((r) => r.status === "valid" && !r.excluded).length;
  const dupCount = validated.filter((r) => r.status === "duplicate").length;
  const invalidCount = validated.filter((r) => r.status === "invalid").length;

  return (
    <section className="surface stack" style={{ gap: 12 }}>
      <div className="between" style={{ flexWrap: "wrap", gap: 8 }}>
        <div>
          <h3 style={{ margin: 0 }}>CSV Import Wizard</h3>
          <small className="muted">
            Import Products, Variants, Customers, or Suppliers from a .csv file with validation.
          </small>
        </div>
        {onClose && (
          <button type="button" className="btn btn-sm btn-ghost" onClick={onClose}>
            Close
          </button>
        )}
      </div>

      {step === 1 && (
        <div className="stack" style={{ gap: 10 }}>
          <label className="stack" style={{ gap: 4 }}>
            <small className="muted">Import type</small>
            <select
              className="input"
              value={kind}
              onChange={(e) => setKind(e.target.value as CsvImportKind)}
            >
              <option value="products">Products</option>
              <option value="variants">Product Variants</option>
              <option value="customers">Customers</option>
              <option value="suppliers">Suppliers</option>
            </select>
          </label>
          <label className="btn btn-primary" style={{ alignSelf: "flex-start", cursor: "pointer" }}>
            <Upload size={15} />
            Choose CSV file
            <input
              type="file"
              accept=".csv,text/csv"
              style={{ display: "none" }}
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                const text = await file.text();
                handleLoadText(text);
              }}
            />
          </label>
          <small className="muted">
            Supports standard CSV only (not Excel .xlsx). Nothing is written until you confirm in Step 3.
          </small>
        </div>
      )}

      {step === 2 && (
        <div className="stack" style={{ gap: 10 }}>
          <small className="muted">
            Detected {rawRows.length} rows and {headers.length} columns. Map fields below:
          </small>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 8 }}>
            {CSV_FIELDS[kind].map((f) => (
              <label key={f.key} className="stack" style={{ gap: 4 }}>
                <small className="muted">
                  {f.label}{f.required ? " *" : ""}
                </small>
                <select
                  className="input"
                  value={colMap[f.key] ?? -1}
                  onChange={(e) =>
                    setColMap((prev) => ({
                      ...prev,
                      [f.key]: Number(e.target.value),
                    }))
                  }
                >
                  <option value={-1}>— Not mapped —</option>
                  {headers.map((h, i) => (
                    <option key={h + i} value={i}>
                      {h || `Column ${i + 1}`}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          <div className="strip" style={{ gap: 8 }}>
            <button type="button" className="btn btn-sm btn-primary" disabled={busy} onClick={handleValidate}>
              {busy ? "Validating..." : "Validate rows"}
            </button>
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => setStep(1)}>
              Back
            </button>
          </div>
        </div>
      )}

      {step === 3 && (
        <div className="stack" style={{ gap: 10 }}>
          <div className="strip" style={{ gap: 8, flexWrap: "wrap" }}>
            <span className="badge good">Ready: {validCount}</span>
            <span className="badge warn">Duplicates: {dupCount}</span>
            <span className="badge bad">Invalid: {invalidCount}</span>
          </div>
          <div style={{ maxHeight: 240, overflow: "auto", border: "1px solid var(--border)", borderRadius: 10 }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
              <thead>
                <tr style={{ textAlign: "left", borderBottom: "1px solid var(--border)" }}>
                  <th style={{ padding: "8px 10px" }}>Include</th>
                  <th style={{ padding: "8px 10px" }}>Row</th>
                  <th style={{ padding: "8px 10px" }}>Name</th>
                  <th style={{ padding: "8px 10px" }}>Status</th>
                </tr>
              </thead>
              <tbody>
                {validated.slice(0, 100).map((r, i) => (
                  <tr key={r.rowIndex} style={{ borderBottom: "1px solid var(--border)" }}>
                    <td style={{ padding: "6px 10px" }}>
                      <input
                        type="checkbox"
                        disabled={r.status === "invalid"}
                        checked={!r.excluded}
                        onChange={(e) => {
                          const next = [...validated];
                          next[i] = { ...r, excluded: !e.target.checked };
                          setValidated(next);
                        }}
                      />
                    </td>
                    <td style={{ padding: "6px 10px" }}>{r.rowIndex + 2}</td>
                    <td style={{ padding: "6px 10px" }}>{r.values.name || "—"}</td>
                    <td style={{ padding: "6px 10px" }}>
                      {r.status === "valid" ? (
                        <span className="badge good">Valid</span>
                      ) : (
                        <span className={`badge ${r.status === "duplicate" ? "warn" : "bad"}`}>
                          {r.errors.join(", ")}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="strip" style={{ gap: 8 }}>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              disabled={busy || validCount === 0}
              onClick={handleImport}
            >
              {busy ? "Importing..." : `Confirm import (${validCount})`}
            </button>
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => setStep(2)}>
              Back
            </button>
          </div>
        </div>
      )}

      {step === 4 && result && (
        <div className="stack" style={{ gap: 8 }}>
          <div className="strip" style={{ gap: 8, color: "var(--green)", fontWeight: 600 }}>
            <CheckCircle2 size={18} />
            Import complete
          </div>
          <small className="muted">
            Imported: {result.imported} · Skipped: {result.skipped} · Failed: {result.failed}
          </small>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => {
              setStep(1);
              setResult(null);
              setHeaders([]);
              setRawRows([]);
              setValidated([]);
            }}
          >
            Import another file
          </button>
        </div>
      )}
    </section>
  );
}
