import { pts } from '../format';

/** Signed edge as a small diverging bar (blue right = positive, red left = negative) plus the number. */
export function EdgeBar({ edge, scale = 0.2 }: { edge: number | null; scale?: number }) {
  if (edge == null) {
    return (
      <span className="edge">
        <span className="edge-track" />
        <span className="edge-val faint">–</span>
      </span>
    );
  }
  const w = Math.min(1, Math.abs(edge) / scale) * 50;
  return (
    <span className="edge" title={`${pts(edge)} after the estimated fee`}>
      <span className="edge-track">
        <span className={`edge-fill ${edge >= 0 ? 'pos' : 'neg'}`} style={{ width: `${w}%` }} />
      </span>
      <span className="edge-val">{pts(edge)}</span>
    </span>
  );
}
