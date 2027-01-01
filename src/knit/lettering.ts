import { graphemes, isVerticalFriendly, type Addressee } from '../lib/name';
import { nearest } from './palette';
import { ROW } from './loom';

export const FONT = '"Maru UI", "Zen Maru Gothic", "Hiragino Maru Gothic ProN", "Hiragino Sans", "Noto Sans JP", sans-serif';
/** 文字を目の集まりにしたもの。1 = 文字色、2 以上 = 絵文字などの色番号 */
export interface Lettering { w: number; h: number; bits: Uint8Array; size: number }

let pad: CanvasRenderingContext2D | null = null;
const context = () => (pad ??= document.createElement('canvas').getContext('2d', { willReadFrequently: true })!);
const wide = (g: string) => /\p{Extended_Pictographic}/u.test(g);
const measure = (text: string) => { const c = context(); c.font = `700 100px ${FONT}`; return c.measureText(text).width / 100; };

interface Piece { text: string; x: number; y: number; size: number }
interface Plan { size: number; w: number; h: number; pieces: Piece[] }

/** 空白や真ん中で、なるべく同じ幅に分ける */
function split(name: string, n: number): string[] {
  if (n === 1) return [name];
  const words = name.split(/[ \u3000]+/);
  const units = words.length >= n ? words : graphemes(name.replace(/\u3000/g, ' '));
  const glue = words.length >= n ? ' ' : '';
  const total = measure(units.join(glue)), lines: string[] = [];
  let line = '';
  units.forEach((u, i) => {
    const next = line ? line + glue + u : u;
    const rest = units.length - i, need = n - lines.length - 1;
    if (line && lines.length < n - 1 && (measure(next) > (total / n) * 1.08 || rest <= need)) { lines.push(line.trim()); line = u; } else line = next;
  });
  lines.push(line.trim());
  return lines.filter(Boolean);
}

function horizontal(a: Addressee, n: number, W: number, H: number): Plan {
  const lines = split(a.name, n), widths = lines.map(measure), widest = Math.max(...widths), small = a.suffix ? 0.52 : 0;
  const tail = measure(a.suffix) * small, high = lines.length * 1.08 + (a.suffix ? small * 1.3 : 0);
  const size = Math.min(W / Math.max(widest, tail), H / high);
  const pieces = lines.map((text, i) => ({ text, size, x: W / 2 - (widths[i] * size) / 2, y: (i + 0.54) * 1.08 * size }));
  if (a.suffix) pieces.push({ text: a.suffix, size: size * small, x: W / 2 - (tail * size) / 2, y: (lines.length * 1.08 + small * 0.75) * size });
  return { size, w: W, h: high * size, pieces };
}

/** 横長の画面向け。敬称まで1行に並べる */
function inline(a: Addressee, W: number, H: number): Plan {
  const m = measure(a.name), small = 0.56, tail = measure(a.suffix) * small, size = Math.min(W / (m + tail + 0.12), H / 1.08), x = W / 2 - ((m + tail + 0.12) * size) / 2;
  return { size, w: W, h: 1.08 * size, pieces: [{ text: a.name, size, x, y: 0.56 * size }, { text: a.suffix, size: size * small, x: x + (m + 0.12) * size, y: 0.74 * size }] };
}

function vertical(a: Addressee, n: number, W: number, H: number): Plan {
  const cols = split(a.name, n).map((c) => graphemes(c)), small = a.suffix ? 0.56 : 0, tail = graphemes(a.suffix);
  const last = cols[cols.length - 1].length, high = Math.max(...cols.map((c) => c.length), last + tail.length * small * 1.02 + (tail.length ? 0.1 : 0));
  const size = Math.min(W / (cols.length * 1.12), H / (high * 1.02));
  const left = W / 2 + ((cols.length * 1.12) / 2) * size, pieces: Piece[] = [];
  const column = (list: string[], x: number, y0: number, s: number) => list.forEach((g, i) => pieces.push({ text: g, size: s, x: x - s / 2, y: y0 + (i + 0.5) * s * 1.02 }));
  cols.forEach((c, k) => column(c, left - (k + 0.5) * 1.12 * size, 0, size));
  column(tail, left - (cols.length - 0.5) * 1.12 * size, last * 1.02 * size + 0.1 * size, size * small);
  return { size, w: W, h: high * 1.02 * size, pieces };
}

/** n 行に分けて読みやすいか。英単語の途中や、3文字以下の名前は切らない */
function breakable(name: string, n: number): boolean {
  const words = name.split(/[ \u3000]+/).length;
  return n === 1 || words >= n || (words === 1 && graphemes(name).length >= Math.max(4, n * 2) && !/^[\p{Script=Latin}\p{M}\d'’.-]{1,11}$/u.test(name));
}

/** 幅 cols 目 × 高さ rows 段の中で、いちばん大きく組める形を選ぶ */
export function letter(a: Addressee, cols: number, rows: number): Lettering {
  const H = rows * ROW, count = graphemes(a.name).length, plans: Plan[] = [];
  if (a.suffix) plans.push(inline(a, cols, H));
  for (let n = 1; n <= Math.min(5, count); n++) if (breakable(a.name, n)) plans.push(horizontal(a, n, cols, H));
  if (isVerticalFriendly(a.name) && !/ー/.test(a.name + a.suffix)) for (let n = 1; n <= Math.min(4, count); n++) if (breakable(a.name, n)) plans.push(vertical(a, n, cols, H));
  // 大きさがほぼ同じなら、行の少ないほう（先に並べたほう）を選ぶ
  const best = plans.reduce((m, p) => (p.size > m.size * 1.12 ? p : m));
  return raster(best, cols, Math.min(rows, Math.ceil(best.h / ROW) + 1));
}

/** 1行の文字（2027 など） */
export function word(text: string, cols: number): Lettering {
  const size = cols / measure(text);
  return raster({ size, w: cols, h: size * 0.86, pieces: [{ text, size, x: 0, y: size * 0.42 }] }, cols, Math.ceil((size * 0.86) / ROW));
}

const FINE = 5;
function raster(plan: Plan, w: number, h: number): Lettering {
  const c = context(), fy = FINE / 1, W = w * FINE, H = Math.ceil(h * ROW * fy);
  c.canvas.width = W; c.canvas.height = H;
  c.textBaseline = 'alphabetic';
  let color = false;
  for (const p of plan.pieces) {
    c.font = `700 ${p.size * FINE}px ${FONT}`;
    c.fillStyle = '#f00';
    c.fillText(p.text, p.x * FINE, (p.y + p.size * 0.37) * FINE);
    color ||= graphemes(p.text).some(wide);
  }
  const d = c.getImageData(0, 0, W, H).data, bits = new Uint8Array(w * h);
  // 細い線は太めに、込み入った字はつぶれないように
  const need = plan.size < 30 ? 0.5 : 0.44;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let a = 0, r = 0, g = 0, b = 0, n = 0;
    for (let j = Math.floor(y * ROW * FINE); j < Math.floor((y + 1) * ROW * FINE) && j < H; j++) for (let i = x * FINE; i < (x + 1) * FINE; i++) {
      const k = (j * W + i) * 4, v = d[k + 3] / 255;
      a += v; n++; r += d[k] * v; g += d[k + 1] * v; b += d[k + 2] * v;
    }
    if (!n || a / n < need) continue;
    bits[y * w + x] = color && (g / a > 24 || b / a > 24 || r / a < 200) ? nearest(r / a, g / a, b / a) + 1 : 1;
  }
  return { w, h, bits, size: plan.size };
}
