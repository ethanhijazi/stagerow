/** The brand palette from assets/brand/README.md. `mid` is where violet hands over to cyan. */
export const STAGEROW_BRAND = {
  base: "#0A0E17",
  violet: "#7C3AED",
  mid: "#4F46E5",
  cyan: "#06B6D4",
  slate: "#64748B",
  white: "#F8FAFC",
} as const;

/** The ink's box on a 24 grid. The mark reads the same turned 180 degrees about (12, 12). */
export const STAGEROW_MARK_VIEWBOX = { x: 2, y: 2.7, width: 20, height: 18.6 } as const;

/** Clockwise, so the overlapping parts still fill as one shape. */
const bar = (x: number, y: number, width: number, height: number) => {
  const r = 0.85;
  const across = +(width - 2 * r).toFixed(2);
  const down = +(height - 2 * r).toFixed(2);
  return `M${+(x + r).toFixed(2)} ${y}h${across}a${r} ${r} 0 0 1 ${r} ${r}v${down}a${r} ${r} 0 0 1 -${r} ${r}h-${across}a${r} ${r} 0 0 1 -${r} -${r}v-${down}a${r} ${r} 0 0 1 ${r} -${r}z`;
};

/** Three rows joined into an S, back to front: plan hands to staff, staff hands to run. */
export const STAGEROW_MARK_PARTS: ReadonlyArray<{ readonly d: string; readonly fill: string }> = [
  { d: "M6 9.8h12v4.4h-12z", fill: STAGEROW_BRAND.mid },
  {
    d: `${bar(9.6, 2.7, 12.4, 4.5)}M10.6 5.42h1.75l-4.45 4.45h-1.75z${bar(2, 9.2, 5.9, 5)}`,
    fill: STAGEROW_BRAND.violet,
  },
  {
    d: `${bar(16.1, 9.8, 5.9, 5)}M16.1 14.13h1.75l-4.45 4.45h-1.75z${bar(2, 16.8, 12.4, 4.5)}`,
    fill: STAGEROW_BRAND.cyan,
  },
];

/** The one-colour mark. Shared with canvas renderers. */
export const STAGEROW_MARK_PATH = STAGEROW_MARK_PARTS.map((part) => part.d).join("");
