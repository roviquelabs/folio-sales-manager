import { memo, useId, useMemo, useState, type CSSProperties } from "react";
import { ArrowUpRight } from "lucide-react";
import { formatMoney } from "../core/money.ts";
import type { Channel } from "../core/types.ts";
import type { DayPoint } from "../core/ledger.ts";
import { SegmentedControl } from "./UI.tsx";

const METRICS = ["Net profit", "Revenue", "Expenses", "Cash flow"] as const;

const CHANNEL_COLORS: Record<Channel, string> = {
  Instagram: "#E1306C",
  WhatsApp: "#25D366",
  Amazon: "#FF9900",
  Meesho: "#9B51E0",
  Website: "#007AFF",
  "In store": "#34C759",
  Other: "#8E8E93",
};

function smoothCurve(pts: { x: number; y: number }[]): string {
  if (!pts.length) return "";
  if (pts.length === 1) return `M ${pts[0].x} ${pts[0].y}`;
  let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d;
}

export const TransactionsChart = memo(function TransactionsChart({
  currency,
  series,
  channels,
  totals,
  onNewSale,
  onOpenMoney,
}: {
  currency: string;
  series: DayPoint[];
  channels: [Channel, number][];
  totals: {
    netProfitMinor: number;
    revenueMinor: number;
    expensesMinor: number;
    orderCostsMinor: number;
    cogsMinor: number;
    grossProfitMinor: number;
    cashTotalMinor: number;
    txCount: number;
  };
  onNewSale: () => void;
  onOpenMoney: () => void;
}) {
  const gradId = useId().replaceAll(":", "");
  const [metric, setMetric] = useState<(typeof METRICS)[number]>("Net profit");
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const visible = useMemo(() => series.slice(-24), [series]);

  const pointValue = (p: DayPoint) => {
    switch (metric) {
      case "Net profit":
        return p.profitMinor;
      case "Revenue":
        return p.revenueMinor;
      case "Expenses":
        return p.expensesMinor;
      case "Cash flow":
        return p.cashFlowMinor;
    }
  };

  const headlineTotal =
    metric === "Net profit"
      ? totals.netProfitMinor
      : metric === "Revenue"
        ? totals.revenueMinor
        : metric === "Expenses"
          ? totals.expensesMinor + totals.orderCostsMinor + totals.cogsMinor
          : totals.cashTotalMinor;

  const W = 640;
  const H = 200;
  const PAD_X = 16;
  const PAD_TOP = 24;
  const PAD_BOTTOM = 38;
  const plotH = H - PAD_TOP - PAD_BOTTOM;

  const coords = useMemo(() => {
    if (!visible.length) return [];
    const vals = visible.map(pointValue);
    const min = Math.min(0, ...vals);
    const max = Math.max(100, ...vals);
    const span = Math.max(1, max - min);
    return visible.map((p, i) => ({
      x:
        visible.length === 1
          ? W / 2
          : PAD_X + (i / (visible.length - 1)) * (W - PAD_X * 2),
      y: PAD_TOP + (1 - (pointValue(p) - min) / span) * plotH,
    }));
  }, [visible, metric, plotH]);

  const maxTx = Math.max(1, ...visible.map((p) => p.txCount));
  const lineD = smoothCurve(coords);
  const areaD =
    coords.length > 1
      ? `${lineD} L ${coords[coords.length - 1].x.toFixed(1)} ${H - 6} L ${coords[0].x.toFixed(1)} ${H - 6} Z`
      : "";

  const active = hoverIdx !== null && visible[hoverIdx] ? visible[hoverIdx] : null;
  const activeCoord = hoverIdx !== null && coords[hoverIdx] ? coords[hoverIdx] : null;

  const shownAmount = active ? pointValue(active) : headlineTotal;
  const stroke =
    metric === "Expenses"
      ? "var(--amber)"
      : shownAmount < 0
        ? "var(--red)"
        : "var(--accent)";

  const formatDay = (iso: string) =>
    new Date(iso + "T12:00").toLocaleDateString("en-IN", {
      day: "numeric",
      month: "short",
    });

  const firstVal = visible[0] ? pointValue(visible[0]) : 0;
  const lastVal = visible.length ? pointValue(visible[visible.length - 1]) : 0;
  const deltaPct =
    visible.length > 1 && firstVal !== 0
      ? Math.round(((lastVal - firstVal) / Math.abs(firstVal)) * 100)
      : null;

  const channelTotal = channels.reduce((s, [, v]) => s + v, 0);

  function scrub(clientX: number, rect: DOMRect) {
    if (!coords.length) return;
    const x = ((clientX - rect.left) / Math.max(1, rect.width)) * W;
    let bestIdx = 0;
    let bestDist = Infinity;
    coords.forEach((c, i) => {
      const d = Math.abs(c.x - x);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    });
    setHoverIdx(bestIdx);
  }

  return (
    <section className="surface chart-card">
      <div className="between" style={{ alignItems: "flex-start", flexWrap: "wrap" }}>
        <div className="stack" style={{ gap: 4 }}>
          <span
            style={{
              fontSize: 11.5,
              fontWeight: 600,
              color: "var(--ink-2)",
              textTransform: "uppercase",
              letterSpacing: "0.05em",
            }}
          >
            {active ? `${formatDay(active.date)} · ${metric}` : metric}
          </span>
          <button
            type="button"
            style={{
              border: 0,
              padding: 0,
              background: "transparent",
              display: "inline-flex",
              alignItems: "center",
              gap: 8,
              textAlign: "left",
            }}
            onClick={onOpenMoney}
          >
            <strong className="hero-figure">
              {formatMoney(shownAmount, currency)}
            </strong>
            <ArrowUpRight size={18} style={{ color: "var(--ink-3)" }} />
          </button>
          <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, color: "var(--ink-2)" }}>
            {deltaPct !== null && !active && (
              <span className={`badge ${deltaPct >= 0 ? "good" : "bad"}`}>
                {deltaPct >= 0 ? "+" : ""}
                {deltaPct}% trend
              </span>
            )}
            <span>
              {active
                ? `${active.txCount} transaction${active.txCount === 1 ? "" : "s"}`
                : `Gross profit ${formatMoney(totals.grossProfitMinor, currency)} · ${totals.txCount} entries`}
            </span>
          </div>
        </div>

        <SegmentedControl
          label="Chart metric"
          options={[...METRICS]}
          value={metric}
          onChange={(v) => {
            setMetric(v as (typeof METRICS)[number]);
            setHoverIdx(null);
          }}
        />
      </div>

      {visible.length > 0 ? (
        <>
          <div
            className="chart-stage"
            onPointerMove={(e) =>
              scrub(e.clientX, e.currentTarget.getBoundingClientRect())
            }
            onPointerDown={(e) =>
              scrub(e.clientX, e.currentTarget.getBoundingClientRect())
            }
            onPointerLeave={() => setHoverIdx(null)}
          >
            {active && activeCoord && (
              <div
                className="chart-tooltip"
                style={{
                  left: `${Math.min(84, Math.max(16, (activeCoord.x / W) * 100))}%`,
                }}
              >
                <strong style={{ fontSize: 13 }}>
                  {formatMoney(pointValue(active), currency)}
                </strong>
                <small style={{ fontSize: 11, color: "var(--ink-2)" }}>
                  {formatDay(active.date)} · {active.txCount} txn
                  {active.txCount === 1 ? "" : "s"}
                </small>
              </div>
            )}

            <svg
              key={`${metric}-${visible.length}-${visible[visible.length - 1]?.date}`}
              viewBox={`0 0 ${W} ${H}`}
              preserveAspectRatio="none"
              className="chart-svg"
              aria-label="Interactive animated transactions graph"
            >
              <defs>
                <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={stroke} stopOpacity="0.28" />
                  <stop offset="100%" stopColor={stroke} stopOpacity="0" />
                </linearGradient>
              </defs>

              {[0.25, 0.5, 0.75].map((r) => (
                <line
                  key={r}
                  x1={PAD_X}
                  x2={W - PAD_X}
                  y1={PAD_TOP + plotH * r}
                  y2={PAD_TOP + plotH * r}
                  stroke="var(--line)"
                  strokeDasharray="3 5"
                />
              ))}

              {visible.map((p, i) => {
                const c = coords[i];
                const barH = Math.max(4, (p.txCount / maxTx) * 26);
                const isHover = hoverIdx === i;
                return (
                  <rect
                    key={p.date}
                    className="chart-bar"
                    x={c.x - 4}
                    y={H - barH}
                    width={8}
                    height={barH}
                    rx={4}
                    fill={isHover ? stroke : "var(--ink-3)"}
                    opacity={isHover ? 0.85 : 0.18}
                    style={{ animationDelay: `${i * 22}ms` }}
                  />
                );
              })}

              {areaD && (
                <path className="chart-area" d={areaD} fill={`url(#${gradId})`} />
              )}

              {lineD && (
                <path
                  className="chart-line"
                  d={lineD}
                  stroke={stroke}
                  style={{ "--path-len": 1400 } as CSSProperties}
                />
              )}

              {coords.length === 1 && (
                <circle cx={coords[0].x} cy={coords[0].y} r={5} fill={stroke} />
              )}

              {activeCoord && (
                <>
                  <line
                    x1={activeCoord.x}
                    x2={activeCoord.x}
                    y1={PAD_TOP - 8}
                    y2={H - 4}
                    stroke={stroke}
                    strokeWidth={1.3}
                    strokeDasharray="3 3"
                    opacity={0.7}
                  />
                  <circle
                    cx={activeCoord.x}
                    cy={activeCoord.y}
                    r={10}
                    fill={stroke}
                    opacity={0.18}
                  />
                  <circle
                    cx={activeCoord.x}
                    cy={activeCoord.y}
                    r={4.5}
                    fill="var(--card)"
                    stroke={stroke}
                    strokeWidth={2.5}
                  />
                </>
              )}
            </svg>
          </div>
          <div className="chart-axis">
            <span>{formatDay(visible[0].date)}</span>
            <span>
              {visible.length > 2
                ? formatDay(visible[Math.floor(visible.length / 2)].date)
                : ""}
            </span>
            <span>{formatDay(visible[visible.length - 1].date)}</span>
          </div>
        </>
      ) : (
        <div
          style={{
            padding: "26px 18px",
            borderRadius: 16,
            background: "var(--bg)",
            border: "1px dashed var(--line-strong)",
            display: "flex",
            flexDirection: "column",
            alignItems: "flex-start",
            gap: 10,
          }}
        >
          <strong>No transactions yet</strong>
          <span className="muted">
            Record your first sale or channel order to bring the live curve to
            life.
          </span>
          <button
            type="button"
            className="btn btn-accent btn-sm"
            onClick={onNewSale}
          >
            Record first sale
          </button>
        </div>
      )}

      {channels.length > 0 && (
        <div
          className="stack"
          style={{
            gap: 10,
            paddingTop: 12,
            borderTop: "1px solid var(--line)",
          }}
        >
          <div className="between">
            <small className="muted" style={{ fontWeight: 600 }}>
              Sales channels
            </small>
            <small className="muted">
              {formatMoney(channelTotal, currency)}
            </small>
          </div>
          <div className="channel-bar">
            {channels.map(([ch, val]) => (
              <div
                key={ch}
                className="channel-seg"
                title={`${ch}: ${formatMoney(val, currency)}`}
                style={{
                  width: `${Math.max(4, (val / Math.max(1, channelTotal)) * 100)}%`,
                  background: CHANNEL_COLORS[ch] || CHANNEL_COLORS.Other,
                }}
              />
            ))}
          </div>
          <div className="strip" style={{ fontSize: 12, color: "var(--ink-2)" }}>
            {channels.map(([ch, val]) => (
              <span
                key={ch}
                style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
              >
                <i
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: "50%",
                    background: CHANNEL_COLORS[ch] || CHANNEL_COLORS.Other,
                  }}
                />
                {ch} · {Math.round((val / Math.max(1, channelTotal)) * 100)}%
              </span>
            ))}
          </div>
        </div>
      )}
    </section>
  );
});
