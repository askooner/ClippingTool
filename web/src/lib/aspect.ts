/** Width / height for a stored aspect string like "9:16". */
export function ratioOf(aspect: string | null | undefined): number {
  const m = /^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/.exec(aspect ?? "");
  if (!m) return 9 / 16;
  const r = Number(m[1]) / Number(m[2]);
  return Number.isFinite(r) && r > 0 ? r : 9 / 16;
}

/**
 * Justified-gallery sizing: every tile in a row ends up the same
 * height, and its width follows its own shape. `rowHeight` is the
 * target row height in px.
 */
export function justifiedStyle(ratio: number, rowHeight = 230): React.CSSProperties {
  return { flexGrow: ratio, flexBasis: `${Math.round(ratio * rowHeight)}px` };
}
