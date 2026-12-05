import type { YieldSnapshot } from "../../hooks/useYieldHistory";

interface YieldSparklineProps {
  snapshots: YieldSnapshot[];
  /** Width of the SVG viewport. Defaults to 120. */
  width?: number;
  /** Height of the SVG viewport. Defaults to 32. */
  height?: number;
  className?: string;
}

/**
 * Renders a minimal SVG sparkline of on-chain position value over time.
 * Uses no external charting library — just a polyline derived from the
 * normalised snapshot values.
 *
 * Returns null when fewer than two snapshots exist: a single point carries no
 * trend information and would render as an invisible dot.
 */
export function YieldSparkline({
  snapshots,
  width = 120,
  height = 32,
  className,
}: YieldSparklineProps) {
  if (snapshots.length < 2) return null;

  const values = snapshots.map((s) => s.value);
  const minV = Math.min(...values);
  const maxV = Math.max(...values);
  const range = maxV - minV || 1; // avoid division by zero when all points equal

  const pad = 2; // pixel padding so the line never clips the SVG edge
  const usableW = width - pad * 2;
  const usableH = height - pad * 2;

  const points = snapshots
    .map((s, i) => {
      const x = pad + (i / (snapshots.length - 1)) * usableW;
      // Invert Y: SVG 0 is top, we want higher value at top.
      const y = pad + usableH - ((s.value - minV) / range) * usableH;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");

  // Determine trend colour: green if the last value exceeds the first, amber
  // if equal or decreasing. Never red — this is a yield chart, not PnL.
  const isPositive = values[values.length - 1]! >= values[0]!;
  const strokeColor = isPositive
    ? "rgb(52 211 153)" // emerald-400
    : "rgb(251 191 36)"; // amber-400

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      width={width}
      height={height}
      className={className}
      aria-hidden="true"
    >
      <polyline
        points={points}
        fill="none"
        stroke={strokeColor}
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        opacity="0.85"
      />
    </svg>
  );
}
