/** Tiny two-line trace (fair vs market mid) for table rows. Values are in the row's own cells. */
export function Sparkline({
  a,
  b,
  colorA,
  colorB,
  width = 96,
  height = 28,
}: {
  a: (number | null)[];
  b: (number | null)[];
  colorA: string;
  colorB: string;
  width?: number;
  height?: number;
}) {
  const n = Math.max(a.length, b.length);
  if (n < 2) return <svg width={width} height={height} aria-hidden="true" />;
  const vals = [...a, ...b].filter((v): v is number => v != null);
  const lo = Math.min(0, ...vals);
  const hi = Math.max(1, ...vals);
  const sx = (i: number) => (i / (n - 1)) * (width - 4) + 2;
  const sy = (v: number) => 2 + (1 - (v - lo) / (hi - lo || 1)) * (height - 4);
  const path = (xs: (number | null)[]) => {
    let d = '';
    let pen = false;
    xs.forEach((v, i) => {
      if (v == null) {
        pen = false;
        return;
      }
      d += `${pen ? 'L' : 'M'}${sx(i).toFixed(1)},${sy(v).toFixed(1)}`;
      pen = true;
    });
    return d;
  };
  return (
    <svg width={width} height={height} aria-hidden="true">
      <line x1={0} x2={width} y1={sy(0.5)} y2={sy(0.5)} stroke="var(--grid)" strokeWidth={1} />
      <path d={path(b)} fill="none" stroke={colorB} strokeWidth={1.5} strokeLinejoin="round" />
      <path d={path(a)} fill="none" stroke={colorA} strokeWidth={1.5} strokeLinejoin="round" />
    </svg>
  );
}
