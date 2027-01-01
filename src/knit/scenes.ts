import { Art, dither, grain, ramp } from './art';
import type { Lettering } from './lettering';
import { Y } from './palette';
import { ROW, SIZE, type Cells } from './loom';
import { BEAT, CUE, JUMPS, march, smooth, stitched } from './timeline';

export interface Words { name: Lettering; old: Lettering; year: Lettering }
export interface Front { col: number; row: number; row01: number; dir: 1 | -1; moving: boolean; color: number }

const NIGHT = [Y.night, Y.night, Y.navy, Y.navy] as const;
const DAWN = [Y.navy, Y.navy, Y.violet, Y.pink, Y.orange, Y.gold] as const;
const DAY = [Y.sky, Y.sky, Y.sky, Y.cream, Y.cream, Y.pink] as const;

export class Scenes {
  readonly art: Art;
  constructor(private readonly cells: Cells) { this.art = new Art(cells.want); }

  /** t 秒の編み図。戻り値は、いま編んでいる（ほどいている）場所 */
  film(t: number, cols: number, rows: number, w: Words): Front | null {
    const a = this.art, tick = Math.floor(t * 12) / 12;
    a.cols = cols; a.rows = rows;
    if (t < CUE.dawn) this.night(tick, t, w);
    else if (t < CUE.bare) this.dawn(tick, t);
    else if (t < CUE.name) a.fill(() => 0);
    else this.name(tick, t, w);

    const total = cols * rows;
    if (t < CUE.full) return this.cut(stitched(t, 0.1, CUE.full, 2.4, 6.4, total - cols * 7) + Math.round(cols * 7.3), true);
    if (t >= CUE.unravel && t < CUE.name) return this.cut(Math.round(total * (1 - Math.pow(smoothless(CUE.unravel, CUE.bare, t), 2.2))), false);
    if (t >= CUE.name && t < CUE.reveal) return this.cut(stitched(t, CUE.name, CUE.reveal - 0.12, 1.1, 12.8, total - cols * 7) + Math.round(cols * 7.36), true);
    return null;
  }

  /** 下の段から n 目だけを残す。段ごとに右へ、左へと折り返す */
  private cut(n: number, moving: boolean): Front {
    const { cols, rows } = this.art; n = Math.min(n, cols * rows); const done = Math.floor(n / cols), part = n - done * cols, row = rows - 1 - done, dir = done % 2 ? -1 : 1;
    const col = dir > 0 ? part : cols - part, color = this.cells.want[Math.max(0, row) * SIZE + Math.min(cols - 1, Math.max(0, col - (dir > 0 ? 1 : 0)))] || Y.red;
    for (let y = 0; y <= Math.min(row, rows - 1); y++) for (let x = 0; x < cols; x++) {
      const k = dir > 0 ? x : cols - 1 - x;
      if (y < row || k >= part) this.cells.want[y * SIZE + x] = 0;
    }
    return { col, row, row01: part / cols, dir, moving, color };
  }

  private night(tick: number, t: number, w: Words) {
    const a = this.art, { cols, rows } = a, k = Math.max(0.9, Math.min(cols, rows * 0.84) / 84), cx = Math.round(cols * (rows > cols ? 0.5 : 0.62)), ground = Math.round(rows * (rows > cols ? 0.69 : 0.76));
    const hill = (x: number) => ground + Math.round(2.4 * Math.sin(x * 0.055 + 1) + 1.2 * Math.sin(x * 0.13));
    const glow = smooth(12.6, 15.2, t);
    a.fill((x, y) => {
      if (y >= hill(x)) return y < hill(x) + 2 || grain(x, y) > 0.018 ? Y.white : Y.sky;
      const v = (y / ground) * 3.2;
      if (glow > 0 && y > ground * (1 - 0.6 * glow) && dither(x, y) < ((y / ground - 1 + 0.6 * glow) / 0.6) * 0.8) return Y.violet;
      return ramp(NIGHT, v, x, y);
    });
    // 星と、またたき
    for (let i = 0; i < (cols * rows) / 170; i++) {
      const x = Math.floor(grain(i, 1) * cols), y = Math.floor(grain(i, 2) * ground * 0.92), on = Math.sin(tick * 2.2 + i * 2.4);
      if (on > -0.5) a.set(x, y, grain(i, 3) > 0.75 ? Y.gold : Y.cream);
      if (on > 0.86 && i % 5 === 0) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) a.set(x + dx, y + dy, Y.cream);
    }
    const mx = cols * (rows > cols ? 0.78 : 0.86), my = rows * 0.13;
    a.disc(mx, my, 7.5 * k, Y.gold);
    for (let y = Math.floor(my - 11 * k); y < my + 11 * k; y++) for (let x = Math.floor(mx - 11 * k); x < mx + 11 * k; x++) if (((x - mx - 3.6 * k) ** 2 + ((y - my + 2 * k) * ROW) ** 2) < (6.6 * k) ** 2 && a) a.set(x, y, Y.night);
    // 年の数字。最後の羊がとびこえた瞬間に変わる
    const word = t < CUE.midnight ? w.old : w.year, wy = rows * (rows > cols ? 0.30 : 0.15);
    a.stamp(word, rows > cols ? cx - word.w / 2 : cols * 0.06, wy, t < CUE.midnight ? Y.cream : Math.floor((tick - CUE.midnight) * 4) % 2 && t < 14.7 ? Y.cream : Y.gold);
    // 雪をかぶった木
    for (const [u, s] of [[0.12, 1], [0.9, 1.25], [0.3, 0.7], [0.72, 0.62]] as const) a.tree(u * cols, hill(u * cols) + 3, s * k, t < CUE.midnight ? Y.green : Y.green, Y.white);
    // 柵
    const fy = hill(cx) + 2;
    for (const dx of [-5, 5]) { a.rect(cx + dx * k - 1, fy - 13 * k, Math.round(3 * k), Math.round(14 * k), Y.brown); a.rect(cx + dx * k - 1, fy - 14 * k, Math.round(3 * k), 1, Y.white); }
    for (const dy of [-10, -5]) a.rect(cx - 9 * k, fy + dy * k, Math.round(19 * k), Math.max(2, Math.round(2 * k)), Y.brown);
    // 羊の行列
    JUMPS.forEach((at, i) => {
      const big = i === JUMPS.length - 1, size = k * (big ? 1.45 : 1), gap = 34 * k, d = (march(at) - march(t)) / (2 * BEAT), x = cx + d * gap, span = (big ? 21 : 17) * k;
      if (x < -20 * k || x > cols + 24 * k) return;
      const u = (x - cx) / span, jump = Math.abs(u) < 1 ? (1 - u * u) * 24 * k : Math.abs(Math.sin(d * Math.PI * 2)) * 2 * k;
      a.sheep(x, hill(Math.min(cols - 1, Math.max(0, x))) + 3 - jump / ROW, size, d * 12, { dir: -1, scarf: big ? Y.red : [Y.red, Y.gold, Y.green][i % 3], sleepy: i % 3 === 1 && t < 13 });
    });
    // 雪
    for (let i = 0; i < (cols * rows) / 210; i++) {
      const speed = 9 + grain(i, 7) * 9, y = (grain(i, 5) * rows + tick * speed) % rows, x = (grain(i, 6) * cols + Math.sin(tick * 0.9 + i) * 3 + cols) % cols;
      if (y < hill(x)) a.set(x, y, Y.white);
    }
    this.hem(rows - ground > 40 * 1 ? 15 : 9, Y.red, Y.cream, Y.gold);
    if (rows - ground > 46) a.band(rows - 27, 9, Y.white, Y.navy, Y.red, 6);
  }

  private hem(h: number, ground: number, c1: number, c2: number) { this.art.band(this.art.rows - h, h, ground, c1, c2); }

  private dawn(tick: number, t: number) {
    const a = this.art, { cols, rows } = a, tall = rows > cols, k = Math.max(0.9, Math.min(cols, rows * 0.84) / 84), cx = Math.round(cols / 2);
    const base = Math.round(rows * 0.70), half = tall ? Math.min(cols * 0.62, 78 * k) : rows * 0.72, peak = base - half * (tall ? 0.78 : 0.62) / ROW * 0.8;
    const p1 = smooth(CUE.dawn, 17.4, t), p2 = smooth(17.4, CUE.day, t), rise = smooth(15.6, 19.6, t), r = 15 * k, sy = base - 6 + (Math.max(peak - 11 * k, (r * 1.3) / ROW) - base) * rise;
    a.fill((x, y) => {
      const v = (y / base) * 5.2, j = dither(x, y), d = Math.hypot(x - cx, (y - sy) * ROW) / (r * 4.2);
      if (j < p2 * 1.15 - 0.3 * (1 - y / base) - 0.05) return d < 0.62 && j > d * 1.3 ? Y.gold : ramp(DAY, v, x, y);
      const warm = d < 1 ? (1 - d) * 1.9 * p1 : 0;
      return j < p1 * 1.3 - 0.35 * (1 - y / base) ? ramp(DAWN, v + warm, x, y) : ramp(NIGHT, v * 0.62, x, y);
    });
    a.disc(cx, sy, r * 1.16, Y.gold); a.disc(cx, sy, r, Y.red);
    for (let i = 0; i < 4; i++) { const s = (0.75 + grain(i, 4) * 0.5) * k, x = ((grain(i, 8) + i * 0.27) * (cols + 40) + tick * (2 + i * 0.6)) % (cols + 40) - 20; if (p2 > 0.15 + i * 0.16) a.cloud(x, rows * (0.10 + 0.085 * ((i * 2) % 5)), s, Y.white); }
    a.fuji(cx, peak, base + 6, half, p2 > 0.5 ? Y.violet : Y.navy, p2 > 0.25 ? Y.navy : Y.night, p1 > 0.55 && p2 < 0.45 ? Y.pink : Y.white);
    // 手前の野原と、よろこぶ羊たち
    for (let y = base - 3; y < rows; y++) for (let x = 0; x < cols; x++) { const top = base + 2 * Math.sin(x * 0.07) + Math.sin(x * 0.21); if (y >= top) a.set(x, y, p1 < 0.6 ? Y.navy : grain(x, y) > 0.94 ? Y.cream : Y.green); }
    for (let i = 0; i < (cols * (rows - base)) / 120; i++) if (p2 > grain(i, 12) * 0.9 + 0.1) a.flower(grain(i, 10) * cols, base + 6 + grain(i, 11) * (rows - base - 24), 1, i % 3 ? Y.white : Y.pink, Y.gold);
    const n = Math.max(3, Math.floor(cols / (27 * k))), beat = t / BEAT;
    for (let i = 0; i < n; i++) { const hop = t > 17.5 ? Math.abs(Math.sin((beat + i * 0.5) * Math.PI)) * 5 * k : 0; a.sheep(((i + 0.5) / n) * cols, base + (tall ? 17 : 12) * k + (i % 2) * 3 - hop / ROW, k, hop ? 1 : 0, { dir: i % 2 ? 1 : -1, scarf: [Y.red, Y.gold, Y.orange][i % 3] }); }
    this.hem(tall ? 15 : 9, Y.red, Y.cream, Y.gold);
    if (rows - base > 62) a.band(rows - 27, 9, Y.cream, Y.green, Y.red, 6);
  }

  private name(tick: number, t: number, w: Words) {
    const a = this.art, { cols, rows } = a, since = t - CUE.reveal, tall = rows > cols;
    a.fill((x, y) => ((x + (y % 12 < 6 ? 0 : 6)) % 12 === 0 && y % 6 === 0 ? Y.wine : Y.red));
    const top = (rows - w.name.h) / 2 - rows * (tall ? 0.03 : 0.07);
    if (since > 0) this.confetti(tick, since, w);
    a.stamp(w.name, (cols - w.name.w) / 2, top, Y.white, Y.wine);
    if (since > 0) {
      const sweep = ((since - 0.5) % 4) * cols * 0.7 - 20;
      for (let y = 0; y < w.name.h; y++) for (let x = 0; x < w.name.w; x++) if (w.name.bits[y * w.name.w + x] === 1 && Math.abs(x + y * 0.5 - sweep) < 5) a.set((cols - w.name.w) / 2 + x, Math.round(top) + y, Y.gold);
    }
    const h = tall ? 15 : 9;
    a.band(0, h, Y.cream, Y.red, Y.navy); a.band(rows - h, h, Y.cream, Y.red, Y.navy);
    if (tall) { a.band(h + 1, 9, Y.red, Y.cream, Y.gold, 6); a.band(rows - h - 10, 9, Y.red, Y.cream, Y.gold, 6); }
  }

  private confetti(tick: number, since: number, w: Words) {
    const a = this.art, { cols, rows } = a, n = (cols * rows) / 260, out = 1 - Math.exp(-since * 2.2);
    const l = w.name, lx = Math.round((cols - l.w) / 2), ly = Math.round((rows - l.h) / 2 - rows * (rows > cols ? 0.03 : 0.07));
    // 花は、文字の読みやすさを邪魔しないところにだけ咲く
    const near = (x: number, y: number) => { for (let j = -4; j <= 4; j += 2) for (let i = -4; i <= 4; i += 2) { const u = Math.round(x + i) - lx, v = Math.round(y + j) - ly; if (u >= 0 && v >= 0 && u < l.w && v < l.h && l.bits[v * l.w + u]) return true; } return false; };
    for (let i = 0; i < n; i++) {
      const ang = grain(i, 20) * 6.283, d = (0.16 + 0.9 * grain(i, 21)) * Math.hypot(cols, rows) * 0.55 * out;
      const x = cols / 2 + Math.cos(ang) * d + Math.sin(tick + i) * 1.5, y = rows / 2 + Math.sin(ang) * d + since * (2 + 3 * grain(i, 22)), kind = i % 4;
      if (near(x, y)) continue;
      if (kind === 0) a.flower(x, y, 2.2, Y.pink, Y.gold); else if (kind === 1) a.flower(x, y, 1, Y.cream, Y.gold); else if (kind === 2) a.set(x, y, Y.gold); else a.flower(x, y, 1.9, Y.white, Y.orange);
    }
  }

  /** 壁に掛かる小さな編み地。name がなければ羊と 2027 */
  card(t: number, cols: number, rows: number, year: Lettering, name: Lettering | null) {
    const a = this.art, tick = Math.floor(t * 12) / 12, h = rows > 52 ? 9 : 7, beat = t / BEAT;
    a.cols = cols; a.rows = rows;
    if (name) {
      a.fill((x, y) => ((x + (y % 12 < 6 ? 0 : 6)) % 12 === 0 && y % 6 === 0 ? Y.wine : Y.red));
      const room = rows - h * 2, top = h + Math.max(1, (room - name.h) / 2);
      a.stamp(name, (cols - name.w) / 2, top, Y.white, Y.wine);
      a.band(0, h, Y.cream, Y.red, Y.navy); a.band(rows - h, h, Y.cream, Y.red, Y.navy);
      return;
    }
    const ground = rows - h - Math.round(rows * 0.13);
    a.fill((_, y) => (y > ground ? Y.white : Y.navy));
    for (let i = 0; i < (cols * rows) / 90; i++) { const x = (grain(i, 31) * cols + Math.sin(tick * 0.8 + i) * 2 + cols) % cols, y = (grain(i, 30) * ground + tick * (3 + 3 * grain(i, 32))) % ground; a.set(x, y, Y.white); }
    a.stamp(year, (cols - year.w) / 2, h + Math.max(2, (ground - h - year.h - 20) * 0.45), Y.cream);
    const k = Math.min(1.25, rows / 62);
    (cols > 78 ? [0.17, 0.5, 0.83] : [0.27, 0.75]).forEach((u, i, all) => a.sheep(u * cols, ground + 4 + (i % 2) * 2 - (Math.abs(Math.sin((beat * 0.5 + i / 3) * Math.PI)) * 3.4 * k) / ROW, k * 0.84, 0, { dir: i === all.length - 1 ? -1 : 1, scarf: [Y.red, Y.gold, Y.red][i] }));
    a.band(0, h, Y.red, Y.cream, Y.gold); a.band(rows - h, h, Y.red, Y.cream, Y.gold);
  }
}
const smoothless = (a: number, b: number, x: number) => Math.min(1, Math.max(0, (x - a) / (b - a)));
