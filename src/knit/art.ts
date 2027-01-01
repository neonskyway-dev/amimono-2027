import type { Lettering } from './lettering';
import { ROW, SIZE } from './loom';
import { Y } from './palette';

/** 編み図。1マスが1目。すべての絵はここに目の色を置いて作る */
export class Art {
  cols = 1; rows = 1;
  constructor(private readonly a: Uint8Array) {}

  set(x: number, y: number, c: number) {
    x = Math.round(x); y = Math.round(y);
    if (x >= 0 && y >= 0 && x < this.cols && y < this.rows) this.a[y * SIZE + x] = c;
  }
  rect(x: number, y: number, w: number, h: number, c: number) { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.set(x + i, y + j, c); }
  fill(f: (x: number, y: number) => number) { for (let y = 0; y < this.rows; y++) for (let x = 0; x < this.cols; x++) this.a[y * SIZE + x] = f(x, y); }

  /** 見た目が真円になる円（段の高さは目の幅より低い） */
  disc(cx: number, cy: number, r: number, c: number, ry = r) {
    for (let y = Math.floor(cy - ry / ROW); y <= cy + ry / ROW; y++) for (let x = Math.floor(cx - r); x <= cx + r; x++)
      if (((x - cx) / r) ** 2 + (((y - cy) * ROW) / ry) ** 2 <= 1) this.set(x, y, c);
  }

  stamp(l: Lettering, x: number, y: number, c: number, edge = 0) {
    x = Math.round(x); y = Math.round(y);
    if (edge) for (let j = 0; j < l.h; j++) for (let i = 0; i < l.w; i++) if (l.bits[j * l.w + i]) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1]]) this.set(x + i + dx, y + j + dy, edge);
    for (let j = 0; j < l.h; j++) for (let i = 0; i < l.w; i++) { const b = l.bits[j * l.w + i]; if (b) this.set(x + i, y + j, b === 1 ? c : b - 1); }
  }

  /** ひつじ。(x, y) は足もとの中央、k は大きさ、step は足の運び */
  sheep(x: number, y: number, k: number, step: number, o: { dir?: 1 | -1; scarf?: number; wool?: number; sleepy?: boolean } = {}) {
    const d = o.dir ?? -1, wool = o.wool ?? Y.white, v = k / ROW, leg = Math.max(2, Math.round(2 * k));
    const by = y - 9.2 * v;
    for (const [lx, ph] of [[-4.2, 0], [-1.6, Math.PI], [2.4, Math.PI], [5, 0]] as const) this.rect(x - d * lx * k - leg / 2, by + 3 * v, leg, 6.4 * v - Math.max(0, Math.sin(step + ph)) * 2.2 * v, Y.ink);
    for (const [cx, cy, r] of [[-5, .6, 3.6], [-2, 2, 4.2], [2.4, 2, 4.2], [5.6, .4, 3.7], [-3.6, -2.4, 3.9], [.4, -3.4, 4.3], [4, -2.2, 3.8]] as const) this.disc(x - d * cx * k, by + cy * v, r * k, wool);
    this.disc(x - d * 9.4 * k, by + 1.2 * v, 1.6 * k, wool);
    const hx = x + d * 8.6 * k, hy = by - 2.6 * v;
    if (o.scarf) { this.disc(hx - d * 2.4 * k, hy + 3.6 * v, 3 * k, o.scarf, 1.7 * k); this.rect(hx - d * 3.4 * k - k, hy + 4 * v, Math.round(2.2 * k), 4.6 * v, o.scarf); }
    this.disc(hx, hy, 3.3 * k, Y.ink, 3.9 * k);
    this.disc(hx - d * 3.7 * k, hy - 1.2 * v, 1.9 * k, Y.ink, 1 * k);
    this.disc(hx - d * 1.1 * k, hy - 3.3 * v, 2.9 * k, wool, 2.1 * k);
    const e = Math.max(1, Math.round(k));
    if (o.sleepy) this.rect(hx + d * 1.1 * k - 1, hy + .2 * v, 2 * e, 1, Y.cream); else this.rect(hx + d * 1.2 * k, hy - .6 * v, e, e, Y.cream);
    this.rect(hx + d * 1.4 * k - e / 2, hy + 1.5 * v, e + 1, e, Y.pink);
  }

  fuji(cx: number, peak: number, base: number, half: number, body: number, shade: number, snow: number) {
    const h = base - peak;
    for (let y = Math.round(peak); y < base; y++) {
      const t = (y - peak) / h, w = half * (0.075 + 0.925 * Math.pow(t, 1.32));
      for (let x = Math.round(cx - w); x <= cx + w; x++) {
        const u = (x - cx) / half, line = 0.27 + 0.07 * Math.abs(((u * 9 + 50) % 1) * 2 - 1) + 0.05 * Math.sin(u * 31);
        this.set(x, y, t < line ? snow : u > 0.05 + 0.1 * Math.sin(y * 0.6) * t ? shade : body);
      }
    }
  }

  tree(x: number, y: number, k: number, c: number, snow: number) {
    this.rect(x - k, y - 4 * k, Math.max(2, 2 * k), 4 * k + 1, Y.brown);
    for (let i = 0; i < 3; i++) for (let j = 0, n = Math.round(9 * k); j < n; j++) { const w = (j / n) * (8.5 - i * 1.7) * k + 0.6, yy = y - 4 * k - i * 6 * k - n + j; for (let q = -w; q <= w; q++) this.set(x + q, yy, j > n - 2 - (Math.round(x + q) % 2) ? snow : c); }
  }

  cloud(x: number, y: number, k: number, c: number) {
    this.disc(x - 6 * k, y, 4 * k, c, 2.6 * k); this.disc(x, y - 2.2 * k, 5.4 * k, c, 4 * k); this.disc(x + 7 * k, y, 4.4 * k, c, 2.8 * k); this.rect(x - 9 * k, y, 19 * k, Math.round(2.6 * k / ROW), c);
  }

  /** 梅の花 */
  flower(x: number, y: number, r: number, c: number, core: number) {
    if (r < 1.3) { this.set(x, y - 1, c); this.set(x - 1, y, c); this.set(x + 1, y, c); this.set(x, y + 1, c); this.set(x, y, core); return; }
    for (let i = 0; i < 5; i++) this.disc(x + Math.sin(i * 1.2566) * r, y - (Math.cos(i * 1.2566) * r) / ROW, r * 0.68, c);
    this.disc(x, y, Math.max(0.8, r * 0.36), core);
  }

  /** 編み込み模様の帯。上端の段から h 段ぶん */
  band(y0: number, h: number, ground: number, c1: number, c2: number, shift = 0) {
    const mid = (h - 1) / 2, cx = Math.floor(this.cols / 2) + shift;
    for (let j = 0; j < h; j++) for (let x = 0; x < this.cols; x++) {
      const u = ((x - cx) % 12 + 12) % 12, m = Math.min(u, 12 - u), v = Math.abs(j - mid);
      let c = ground;
      if (j === 0 || j === h - 1) c = c1;
      else if (j === 1 || j === h - 2) c = x % 2 ? c1 : ground;
      else if (m + v < mid - 1.2) c = m + v < 1.2 ? c2 : c1;
      else if (Math.abs(m - 6) + v < 1.6) c = c2;
      this.set(x, y0 + j, c);
    }
  }
}

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);
/** 目の並びで色をなじませる（編み込みのぼかし） */
export const dither = (x: number, y: number) => BAYER[(y & 3) * 4 + (x & 3)];
export const ramp = (colors: readonly number[], v: number, x: number, y: number) => colors[Math.max(0, Math.min(colors.length - 1, Math.floor(v + dither(x, y))))];
export const grain = (x: number, y: number) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
