/** The Fairtick mark: a tick whose short stroke is the market (orange) and long stroke the fair line (blue). */
export function Logo({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="8" fill="#191919" stroke="rgba(255,255,255,0.12)" />
      <path d="M7 17.5l5.5 5.5" stroke="var(--market)" strokeWidth="3.5" strokeLinecap="round" />
      <path d="M12.5 23L25 9" stroke="var(--fair)" strokeWidth="3.5" strokeLinecap="round" />
    </svg>
  );
}
