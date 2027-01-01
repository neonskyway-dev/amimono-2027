/** 台本。テンポ 96（1拍 = 0.625秒、1小節 = 2.5秒）。音楽と同じ時計で動く */
export const BEAT = 0.625;
export const CUE = {
  knit: 0, full: 5.3,
  night: 5.0, midnight: 13.75,
  dawn: 15, day: 20,
  unravel: 22.5, bare: 24.55,
  name: 25, reveal: 30,
  card: 37.5, end: 40,
  music: 45,
} as const;

/** 羊が柵をとびこえる瞬間。数えるほどに速くなる */
export const JUMPS = [6.25, 7.5, 8.75, 10, 10.625, 11.25, 11.875, 12.5, 13.75];
/** 羊の列の進み（柵からの距離の単位） */
export const march = (t: number) => (t < 10 ? t : 10 + (t - 10) * 2);

/** 編み進んだ目の数。最初は一目ずつ、やがて一気に */
export function stitched(t: number, at: number, full: number, slow: number, perSecond: number, total: number): number {
  const u = t - at;
  if (u <= 0) return 0;
  if (u < slow) return Math.floor(u * perSecond);
  const first = slow * perSecond, k = Math.min(1, (u - slow) / (full - at - slow));
  return Math.min(total, first + (total - first) * ((Math.pow(2, 10 * k) - 1) / 1023));
}
export const smooth = (a: number, b: number, t: number) => { const k = Math.min(1, Math.max(0, (t - a) / (b - a))); return k * k * (3 - 2 * k); };
