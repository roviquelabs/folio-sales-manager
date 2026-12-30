import { memo, useId, useMemo, useState, type CSSProperties } from "react";
import { ArrowUpRight } from "lucide-react";
import { formatMoney } from "../core/money.ts";
import type { Channel } from "../core/types.ts";
import type { DayPoint } from "../core/ledger.ts";
import { AnimatedNumber, SegmentedControl } from "./UI.tsx";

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

function prevDayISO(iso: string): string {
  const d = new Date(`${iso}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return iso;
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

function smoothCurve(pts: { x: number; y: number }[]): string {
  if (!pts.length) return "";
  if (pts.length === 1) return `M ${pts[0].x} ${pts[0].y}`;
  if (pts.length === 2) {
    const [p0, p1] = pts;
    const dx = p1.x - p0.x;
    const cp1x = p0.x + dx * 0.48;
    const cp2x = p1.x - dx * 0.48;
    return `M ${p0.x.toFixed(1)} ${p0.y.toFixed(1)} C ${cp1x.toFixed(1)} ${p0.y.toFixed(1)}, ${cp2x.toFixed(1)} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
  }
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

  const rawVisible = useMemo(() => series.slice(-24), [series]);
  // Anchor single-day histories from ₹0 the previous day so the curve rises smoothly instead of drawing a flat line
  const visible = useMemo(() => {
    if (rawVisible.length !== 1) return rawVisible;
    const only = rawVisible[0];
    return [
      {
        date: prevDayISO(only.date),
        revenueMinor: 0,
        profitMinor: 0,
        expensesMinor: 0,
        cashFlowMinor: 0,
        txCount: 0,
      },
      only,
    ];
  }, [rawVisible]);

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
  const H = 180;
  const PAD_X = 16;
  const PAD_TOP = 16;
  const PAD_BOTTOM = 22;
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

  const lineD = useMemo(() => smoothCurve(coords), [coords]);

  const areaD = useMemo(() => {
    if (coords.length > 1) {
      return `${lineD} L ${coords[coords.length - 1].x.toFixed(1)} ${H - 4} L ${coords[0].x.toFixed(1)} ${H - 4} Z`;
    }
    return "";
  }, [coords, lineD]);

  const active = hoverIdx !== null && visible[hoverIdx] ? visible[hoverIdx] : null;
  const activeCoord = hoverIdx !== null && coords[hoverIdx] ? coords[hoverIdx] : null;

  const shownAmount = active ? pointValue(active) : headlineTotal;
  const stroke = shownAmount < 0 ? "var(--red)" : "var(--ink)";

  const axisLabels = useMemo(() => {
    if (!visible.length) return [];
    if (visible.length <= 7) return visible.map((p, i) => ({ idx: i, date: p.date }));
    const count = 7;
    const picked: { idx: number; date: string }[] = [];
    for (let k = 0; k < count; k++) {
      const idx = Math.round((k / (count - 1)) * (visible.length - 1));
      if (!picked.some((x) => x.idx === idx)) {
        picked.push({ idx, date: visible[idx].date });
      }
    }
    return picked;
  }, [visible]);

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
              <AnimatedNumber
                value={shownAmount}
                format={(n) => formatMoney(n, currency)}
                duration={active ? 140 : 320}
              />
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
                ? `${active.txCount} ${active.txCount === 1 ? "entry" : "entries"}`
                : `Gross profit ${formatMoney(totals.grossProfitMinor, currency)} · ${totals.txCount} ${totals.txCount === 1 ? "entry" : "entries"}`}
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
              <>
                <span
                  className="chart-dot"
                  style={{
                    left: `${(activeCoord.x / W) * 100}%`,
                    top: `${(activeCoord.y / H) * 100}%`,
                    background: stroke,
                  }}
                  aria-hidden="true"
                />
                <div
                  className="chart-tooltip"
                  style={{
                    left: `${
                      activeCoord.x > W * 0.52
                        ? Math.max(28, (activeCoord.x / W) * 100 - 20)
                        : Math.min(72, (activeCoord.x / W) * 100 + 20)
                    }%`,
                    top: `${Math.min(72, Math.max(26, (activeCoord.y / H) * 100))}%`,
                  }}
                >
                  <div className="chart-tooltip-row">
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 7, color: "var(--ink-2)" }}>
                      <span
                        className="chart-tooltip-swatch"
                        style={{ background: stroke }}
                        aria-hidden="true"
                      />
                      {metric}
                    </span>
                    <strong style={{ fontSize: 13, fontVariantNumeric: "tabular-nums" }}>
                      {formatMoney(pointValue(active), currency)}
                    </strong>
                  </div>
                  <small style={{ fontSize: 11, color: "var(--ink-3)" }}>
                    {formatDay(active.date)} · {active.txCount} {active.txCount === 1 ? "entry" : "entries"}
                  </small>
                </div>
              </>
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
                  <stop offset="0%" stopColor={stroke} stopOpacity="0.14" />
                  <stop offset="100%" stopColor={stroke} stopOpacity="0" />
                </linearGradient>
              </defs>

              {activeCoord && (
                <rect
                  className="chart-hover-band"
                  x={Math.max(4, activeCoord.x - 22)}
                  y={8}
                  width={44}
                  height={H - 14}
                  rx={10}
                />
              )}

              {areaD && (
                <path className="chart-area" d={areaD} fill={`url(#${gradId})`} />
              )}

              {lineD && (
                <path
                  className="chart-line"
                  d={lineD}
                  stroke={stroke}
                  vectorEffect="non-scaling-stroke"
                  style={{ "--path-len": 1600 } as CSSProperties}
                />
              )}
            </svg>
          </div>
          <div className="chart-axis">
            {axisLabels.map((item) => (
              <span
                key={item.date}
                style={{
                  color: hoverIdx === item.idx ? "var(--ink)" : undefined,
                  fontWeight: hoverIdx === item.idx ? 600 : undefined,
                }}
              >
                {formatDay(item.date)}
              </span>
            ))}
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
            Add your first sale to bring the chart to life.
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
