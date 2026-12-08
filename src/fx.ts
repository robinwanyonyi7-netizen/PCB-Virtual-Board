// Helpers for the 3D look (drawing itself lives in main.ts).
const BAND = ['#111', '#7a4a21', '#d62828', '#f77f00', '#f2d600', '#2a9d4b', '#2f6fdb', '#8e44ad', '#888', '#f5f5f5']; // black, brown, red, orange, yellow, green, blue, violet, grey, white

/** Resistor colour code for a value in ohms: [digit 1, digit 2, multiplier, gold tolerance]; null if it can't be shown (under 10 ohm or 100 G or more). */
export function bands(v: number): string[] | null {
  if (!(v >= 10 && v < 1e11)) return null;
  let e = Math.floor(Math.log10(v)) - 1, d = Math.round(v / 10 ** e);
  if (d >= 100) { d /= 10; e += 1; }
  return e < 0 || e > 9 ? null : [BAND[Math.floor(d / 10)], BAND[d % 10], BAND[e], '#d4af37'];
}
export const BAND_COLORS = BAND;
