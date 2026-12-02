/**
 * Hand-drawn pencil mark for "kept" and "key line". Decorative only:
 * the state it marks is always also said in words.
 */
const PATHS = {
  circle:
    "M18 9 C38 1 74 2 88 12 C99 22 98 72 92 88 C86 98 30 99 14 92 C3 86 2 30 7 16 C10 9 20 5 34 4",
  strike: "M4 58 C30 52 62 47 96 40",
  underline: "M2 50 C20 44 36 56 52 50 C68 44 84 55 98 48",
} as const;

export function PencilMark({
  kind = "circle",
  className = "",
}: {
  kind?: keyof typeof PATHS;
  className?: string;
}) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      className={`pointer-events-none overflow-visible ${className}`}
    >
      <path
        d={PATHS[kind]}
        pathLength={400}
        className="ce-draw"
        fill="none"
        stroke="currentColor"
        strokeWidth={2.5}
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}
