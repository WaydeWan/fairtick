import { useMemo, useState, type ReactNode } from 'react';
import { niceTicks, useWidth } from './useWidth';

export interface Pt {
  x: number;
  y: number | null;
}

export interface LineSeries {
  id: string;
  label: string;
  color: string;
  points: Pt[];
  /** Draw a filled end-dot at the last point. */
  endDot?: boolean;
}

export interface BandSeries {
  id: string;
  label: string;
  color: string;
  points: { x: number; lo: number | null; hi: number | null }[];
}

export interface RefLine {
  y: number;
  label: string;
}

export interface Marker {
  x: number;
  label: string;
}

interface Props {
  series: LineSeries[];
  band?: BandSeries;
  height?: number;
  yDomain?: [number, number];
  /** Pad an automatic y-domain by this fraction of its span. */
  yPad?: number;
  xDomain?: [number, number];
  yFormat: (v: number) => string;
  xFormat: (x: number) => string;
  xTickFormat?: (x: number) => string;
  refLines?: RefLine[];
  markers?: Marker[];
  /** Steps (hold value until the next point) instead of straight segments. */
  stepSeries?: string[];
  ariaLabel: string;
  legend?: ReactNode;
}

const M = { top: 10, right: 16, bottom: 26, left: 52 };

export function LineChart(props: Props) {
  const { series, band, height = 240, yFormat, xFormat, refLines = [], markers = [], stepSeries = [] } = props;
  const { ref, width } = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);

  const geo = useMemo(() => {
    const xs: number[] = [];
    const ys: number[] = [];
    for (const s of series) for (const p of s.points) {
      xs.push(p.x);
      if (p.y != null) ys.push(p.y);
    }
    if (band) for (const p of band.points) {
      xs.push(p.x);
      if (p.lo != null) ys.push(p.lo);
      if (p.hi != null) ys.push(p.hi);
    }
    for (const r of refLines) ys.push(r.y);
    const x0 = props.xDomain?.[0] ?? Math.min(...xs);
    const x1 = props.xDomain?.[1] ?? Math.max(...xs);
    let y0: number;
    let y1: number;
    if (props.yDomain) [y0, y1] = props.yDomain;
    else {
      y0 = Math.min(...ys);
      y1 = Math.max(...ys);
      const pad = (y1 - y0 || Math.abs(y1) * 0.001 || 1) * (props.yPad ?? 0.08);
      y0 -= pad;
      y1 += pad;
    }
    const iw = Math.max(10, width - M.left - M.right);
    const ih = Math.max(10, height - M.top - M.bottom);
    const sx = (x: number) => M.left + ((x - x0) / (x1 - x0 || 1)) * iw;
    const sy = (y: number) => M.top + (1 - (y - y0) / (y1 - y0 || 1)) * ih;
    return { x0, x1, y0, y1, iw, ih, sx, sy, valid: xs.length > 0 && Number.isFinite(x0) && Number.isFinite(y0) };
  }, [series, band, refLines, width, height, props.xDomain, props.yDomain, props.yPad]);

  // Crosshair: snap to the nearest x among all series points.
  const allX = useMemo(() => {
    const set = new Set<number>();
    for (const s of series) for (const p of s.points) if (p.y != null) set.add(p.x);
    return [...set].sort((a, b) => a - b);
  }, [series]);

  if (!geo.valid) {
    return (
      <div ref={ref} className="chart">
        <div className="empty">No data yet</div>
      </div>
    );
  }
  const { sx, sy, x0, x1, y0, y1 } = geo;
  const yTicks = niceTicks(y0, y1, 5).filter((v) => v >= y0 && v <= y1);
  const xTicks = niceTimeTicks(x0, x1, Math.max(2, Math.floor(geo.iw / 110)));

  const pathFor = (pts: Pt[], step: boolean) => {
    let d = '';
    let pen = false;
    let prevY: number | null = null;
    for (const p of pts) {
      if (p.y == null || p.x < x0 || p.x > x1) {
        pen = false;
        continue;
      }
      const X = sx(p.x).toFixed(1);
      const Y = sy(p.y).toFixed(1);
      if (!pen) d += `M${X},${Y}`;
      else if (step && prevY != null) d += `H${X}V${Y}`;
      else d += `L${X},${Y}`;
      pen = true;
      prevY = p.y;
    }
    return d;
  };

  const bandPath = (() => {
    if (!band) return '';
    const segs: { x: number; lo: number; hi: number }[][] = [];
    let cur: { x: number; lo: number; hi: number }[] = [];
    for (const p of band.points) {
      if (p.lo == null || p.hi == null || p.x < x0 || p.x > x1) {
        if (cur.length) segs.push(cur);
        cur = [];
      } else cur.push({ x: p.x, lo: p.lo, hi: p.hi });
    }
    if (cur.length) segs.push(cur);
    return segs
      .map((s) => {
        const top = s.map((p, i) => `${i ? 'L' : 'M'}${sx(p.x).toFixed(1)},${sy(p.hi).toFixed(1)}`).join('');
        const bot = [...s].reverse().map((p) => `L${sx(p.x).toFixed(1)},${sy(p.lo).toFixed(1)}`).join('');
        return `${top}${bot}Z`;
      })
      .join('');
  })();

  const valueAt = (pts: Pt[], x: number) => {
    let best: Pt | null = null;
    for (const p of pts) {
      if (p.x > x) break;
      best = p;
    }
    return best?.y ?? null;
  };
  const onMove = (e: React.PointerEvent<SVGRectElement>) => {
    const rect = (e.currentTarget as SVGRectElement).getBoundingClientRect();
    const px = e.clientX - rect.left;
    const x = x0 + (px / rect.width) * (x1 - x0);
    let lo = 0;
    let hi = allX.length - 1;
    if (hi < 0) return;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (allX[mid] < x) lo = mid;
      else hi = mid;
    }
    setHover(Math.abs(allX[lo] - x) <= Math.abs(allX[hi] - x) ? allX[lo] : allX[hi]);
  };

  const hoverX = hover != null ? sx(hover) : null;
  const tipLeft = hoverX != null ? (hoverX > width * 0.6 ? hoverX - 190 : hoverX + 14) : 0;

  return (
    <div ref={ref} className="chart">
      {props.legend}
      <svg width={width} height={height} role="img" aria-label={props.ariaLabel}>
        {yTicks.map((v) => (
          <g key={`y${v}`}>
            <line x1={M.left} x2={width - M.right} y1={sy(v)} y2={sy(v)} stroke="var(--grid)" strokeWidth={1} />
            <text x={M.left - 8} y={sy(v)} dy="0.32em" textAnchor="end" fill="var(--ink-2)" fontSize={11} className="num">
              {yFormat(v)}
            </text>
          </g>
        ))}
        <line x1={M.left} x2={width - M.right} y1={M.top + geo.ih} y2={M.top + geo.ih} stroke="var(--axis)" strokeWidth={1} />
        {xTicks.map((t) => (
          <text key={`x${t}`} x={sx(t)} y={height - 6} textAnchor="middle" fill="var(--ink-2)" fontSize={11} className="num">
            {(props.xTickFormat ?? xFormat)(t)}
          </text>
        ))}
        {refLines.map((r) => (
          <g key={`r${r.label}`}>
            <line x1={M.left} x2={width - M.right} y1={sy(r.y)} y2={sy(r.y)} stroke="var(--ink-2)" strokeWidth={1} />
            <text x={width - M.right} y={sy(r.y) - 5} textAnchor="end" fill="var(--ink-2)" fontSize={11}>
              {r.label}
            </text>
          </g>
        ))}
        {markers.map((m, i) =>
          m.x >= x0 && m.x <= x1 ? (
            <g key={`m${i}`}>
              <line x1={sx(m.x)} x2={sx(m.x)} y1={M.top} y2={M.top + geo.ih} stroke="var(--axis)" strokeWidth={1} />
              <title>{m.label}</title>
            </g>
          ) : null
        )}
        {band && bandPath && <path d={bandPath} fill={band.color} fillOpacity={0.14} stroke="none" />}
        {series.map((s) => (
          <path
            key={s.id}
            d={pathFor(s.points, stepSeries.includes(s.id))}
            fill="none"
            stroke={s.color}
            strokeWidth={2}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        ))}
        {series.map((s) => {
          if (!s.endDot) return null;
          const last = [...s.points].reverse().find((p) => p.y != null && p.x >= x0 && p.x <= x1);
          if (!last || last.y == null) return null;
          return <circle key={`e${s.id}`} cx={sx(last.x)} cy={sy(last.y)} r={4} fill={s.color} stroke="var(--surface)" strokeWidth={2} />;
        })}
        {hoverX != null && (
          <g>
            <line x1={hoverX} x2={hoverX} y1={M.top} y2={M.top + geo.ih} stroke="var(--ink-2)" strokeWidth={1} />
            {series.map((s) => {
              const v = valueAt(s.points, hover!);
              return v == null ? null : <circle key={`h${s.id}`} cx={hoverX} cy={sy(v)} r={4} fill={s.color} stroke="var(--surface)" strokeWidth={2} />;
            })}
          </g>
        )}
        <rect
          x={M.left}
          y={M.top}
          width={geo.iw}
          height={geo.ih}
          fill="transparent"
          onPointerMove={onMove}
          onPointerLeave={() => setHover(null)}
        />
      </svg>
      {hover != null && hoverX != null && (
        <div className="tooltip" style={{ left: tipLeft, top: 18 }}>
          <div className="t">{xFormat(hover)}</div>
          {series.map((s) => {
            const v = valueAt(s.points, hover);
            return (
              <div className="r" key={s.id}>
                <span>
                  <i className="key" style={{ background: s.color }} />
                  {s.label}
                </span>
                <b>{v == null ? '–' : yFormat(v)}</b>
              </div>
            );
          })}
          {band &&
            (() => {
              let p: BandSeries['points'][number] | null = null;
              for (const q of band.points) {
                if (q.x > hover) break;
                p = q;
              }
              return (
                <div className="r">
                  <span>
                    <i className="key" style={{ background: band.color, opacity: 0.5, height: 8 }} />
                    {band.label}
                  </span>
                  <b>{p && p.lo != null && p.hi != null ? `${yFormat(p.lo)} – ${yFormat(p.hi)}` : '–'}</b>
                </div>
              );
            })()}
        </div>
      )}
    </div>
  );
}

/** Ticks for a time axis (ms) at round second/minute steps; also works for plain numbers. */
function niceTimeTicks(x0: number, x1: number, count: number): number[] {
  const span = x1 - x0;
  if (span > 60_000 && x0 > 1e11) {
    const steps = [30_000, 60_000, 120_000, 300_000, 600_000, 900_000, 1_800_000, 3_600_000, 7_200_000];
    const step = steps.find((s) => span / s <= count) ?? 7_200_000;
    const out: number[] = [];
    for (let t = Math.ceil(x0 / step) * step; t <= x1; t += step) out.push(t);
    return out;
  }
  return niceTicks(x0, x1, count).filter((v) => v >= x0 && v <= x1);
}
