import { useState } from 'react';
import { niceTicks, useWidth } from './useWidth';

export interface Bar {
  key: string;
  label: string;
  value: number;
  /** Longer text for the tooltip. */
  detail?: string;
}

interface Props {
  bars: Bar[];
  color: string;
  height?: number;
  ariaLabel: string;
  valueFormat?: (v: number) => string;
  /** Label only the tallest bar (keeps the chart quiet). */
  labelMax?: boolean;
}

const M = { top: 18, right: 8, bottom: 30, left: 40 };

/** Columns from one baseline: at most 24px wide, 4px rounded tops, square at the base. */
export function BarChart({ bars, color, height = 220, ariaLabel, valueFormat = (v) => String(v), labelMax = true }: Props) {
  const { ref, width } = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...bars.map((b) => b.value));
  const ticks = niceTicks(0, max, 4).filter((v) => v <= max * 1.0001);
  const top = Math.max(max, ticks[ticks.length - 1] ?? max);
  const iw = Math.max(10, width - M.left - M.right);
  const ih = height - M.top - M.bottom;
  const band = iw / Math.max(1, bars.length);
  const bw = Math.min(24, band * 0.62);
  const sy = (v: number) => M.top + (1 - v / top) * ih;
  const maxIdx = bars.reduce((bi, b, i, arr) => (b.value > arr[bi].value ? i : bi), 0);
  const r = 4;

  return (
    <div ref={ref} className="chart">
      <svg width={width} height={height} role="img" aria-label={ariaLabel}>
        {ticks.map((v) => (
          <g key={v}>
            <line x1={M.left} x2={width - M.right} y1={sy(v)} y2={sy(v)} stroke="var(--grid)" strokeWidth={1} />
            <text x={M.left - 8} y={sy(v)} dy="0.32em" textAnchor="end" fill="var(--ink-2)" fontSize={11} className="num">
              {valueFormat(v)}
            </text>
          </g>
        ))}
        <line x1={M.left} x2={width - M.right} y1={M.top + ih} y2={M.top + ih} stroke="var(--axis)" strokeWidth={1} />
        {bars.map((b, i) => {
          const cx = M.left + band * i + band / 2;
          const x = cx - bw / 2;
          const y = sy(b.value);
          const h = M.top + ih - y;
          const rr = Math.min(r, h, bw / 2);
          const d =
            h <= 0
              ? ''
              : `M${x},${M.top + ih}V${y + rr}Q${x},${y} ${x + rr},${y}H${x + bw - rr}Q${x + bw},${y} ${x + bw},${y + rr}V${M.top + ih}Z`;
          return (
            <g key={b.key}>
              {d && <path d={d} fill={color} opacity={hover == null || hover === i ? 1 : 0.55} />}
              <text x={cx} y={height - 10} textAnchor="middle" fill="var(--ink-2)" fontSize={11} className="num">
                {b.label}
              </text>
              {labelMax && i === maxIdx && b.value > 0 && (
                <text x={cx} y={y - 6} textAnchor="middle" fill="var(--ink)" fontSize={11} fontWeight={600} className="num">
                  {valueFormat(b.value)}
                </text>
              )}
              <rect
                x={M.left + band * i}
                y={M.top}
                width={band}
                height={ih}
                fill="transparent"
                tabIndex={0}
                onPointerEnter={() => setHover(i)}
                onPointerLeave={() => setHover(null)}
                onFocus={() => setHover(i)}
                onBlur={() => setHover(null)}
              />
            </g>
          );
        })}
      </svg>
      {hover != null && bars[hover] && (
        <div
          className="tooltip"
          style={{ left: Math.min(width - 170, Math.max(0, M.left + band * hover + band / 2 - 80)), top: 0 }}
        >
          <div className="t">{bars[hover].detail ?? bars[hover].label}</div>
          <div className="r">
            <span>Count</span>
            <b>{valueFormat(bars[hover].value)}</b>
          </div>
        </div>
      )}
    </div>
  );
}
