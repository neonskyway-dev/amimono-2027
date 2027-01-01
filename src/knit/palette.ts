/** 毛糸の色見本。0 は「まだ編まれていない」 */
export const Y = { none: 0, cream: 1, red: 2, navy: 3, white: 4, gold: 5, pink: 6, sky: 7, green: 8, brown: 9, wine: 10, orange: 11, night: 12, grey: 13, violet: 14, ink: 15 } as const;

export const HEX = ['#000000', '#f3e3c8', '#cf3527', '#27376b', '#fffaf0', '#eeb33c', '#f2a79b', '#9fd3d8', '#4f8062', '#7a4b33', '#93202a', '#f0793c', '#161d40', '#c9c0b4', '#7f83bd', '#3b2a2c'];
export const RGB = HEX.map((h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number]);

export function nearest(r: number, g: number, b: number): number {
  let best = 1, d = Infinity;
  for (let i = 1; i < RGB.length; i++) {
    const [a, c, e] = RGB[i], n = (a - r) ** 2 * 0.3 + (c - g) ** 2 * 0.59 + (e - b) ** 2 * 0.2;
    if (n < d) { d = n; best = i; }
  }
  return best;
}
