import { sparklinePath } from "@/lib/sparkline";

const W = 200;
const H = 40;

/** A small trend line under a stat. Decorative: the card's text carries the numbers. */
export function Sparkline({ values, color }: { values: (number | null)[]; color: string }) {
  const path = sparklinePath(values, W, H);
  return (
    <svg aria-hidden viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="draw-line h-10 w-full">
      {path && (
        <path
          d={path}
          fill="none"
          stroke={color}
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
      )}
    </svg>
  );
}
