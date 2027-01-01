import { RGB, HEX } from './palette';
import { FRAG, VERT } from './shader';

/** 編み地のデータ。色が変わった目は、ぷくっとふくらんでから落ち着く */
export const SIZE = 256;
export const ROW = 0.82;
const REST = 0.7;

export class Cells {
  readonly want = new Uint8Array(SIZE * SIZE);
  readonly have = new Uint8Array(SIZE * SIZE);
  private readonly lift = new Float32Array(SIZE * SIZE);
  readonly bytes = new Uint8Array(SIZE * SIZE * 4);

  clear() { this.want.fill(0); }

  /** その場で入れ替える（動きをつけない） */
  settle() {
    for (let i = 0; i < this.want.length; i++) { this.have[i] = this.want[i]; this.lift[i] = this.want[i] ? REST : 0; this.write(i); }
  }

  /** まわりの目を軽く持ち上げる */
  nudge(cx: number, cy: number, r: number, power = 1) {
    for (let y = Math.max(0, Math.floor(cy - r)); y <= Math.min(SIZE - 1, cy + r); y++)
      for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(SIZE - 1, cx + r); x++) {
        const d = Math.hypot(x - cx, (y - cy) * ROW), i = y * SIZE + x;
        if (d < r && this.have[i]) this.lift[i] = Math.max(this.lift[i], REST + 0.3 * power * (1 - d / r));
      }
  }

  lifted(i: number, v: number) { if (this.have[i]) this.lift[i] = Math.max(this.lift[i], REST + 0.3 * v); }

  step(dt: number, cols: number, rows: number) {
    const up = dt * 7.5, down = Math.exp(-dt * 7);
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
      const i = y * SIZE + x, inside = x < cols && y < rows, want = inside ? this.want[i] : 0;
      let l = this.lift[i];
      if (want !== this.have[i]) {
        if (!want) { l -= up * 1.4; if (l <= 0) { l = 0; this.have[i] = 0; } }
        else if (!this.have[i]) { this.have[i] = want; l = Math.min(REST, up); }
        else { this.have[i] = want; l = Math.max(l, 0.88); }
      } else if (want) l = l < REST ? Math.min(REST, l + up) : REST + (l - REST) * down;
      this.lift[i] = l;
      this.write(i);
    }
  }

  private write(i: number) {
    const c = RGB[this.have[i]], j = i * 4, b = this.bytes;
    b[j] = c[0]; b[j + 1] = c[1]; b[j + 2] = c[2]; b[j + 3] = this.have[i] ? Math.max(6, Math.min(1, this.lift[i]) * 255) : 0;
  }
}

export interface View {
  /** 左上の目の位置と、1目の幅（CSS px） */
  x: number; y: number; s: number;
  cols: number; rows: number;
  needle?: [x: number, y: number, tilt: number, width: number, length?: number];
  yarn?: { a: [number, number]; b: [number, number]; c: [number, number]; w: number; shake: number; color?: number };
  ball?: [x: number, y: number, r: number, turn: number];
  glow: number;
}
export interface Poke { x: number; y: number; at: number; w: number }

export interface Loom {
  readonly lost: boolean;
  resize(w: number, h: number, dpr: number): void;
  ready(): boolean;
  draw(cells: Cells, view: View, time: number, pokes: Poke[]): void;
}

export class GlLoom implements Loom {
  private gl: WebGL2RenderingContext;
  private program!: WebGLProgram;
  private at = new Map<string, WebGLUniformLocation | null>();
  private shaders: WebGLShader[] = [];
  private parallel: { COMPLETION_STATUS_KHR: number } | null = null;
  private linked = false;
  private w = 1; private h = 1; private dpr = 1;
  scale = 1;

  constructor(private canvas: HTMLCanvasElement, private calm: boolean) {
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('webgl2');
    this.gl = gl;
    this.setup();
  }

  setup() {
    const gl = this.gl;
    this.at.clear(); this.linked = false;
    this.parallel = gl.getExtension('KHR_parallel_shader_compile');
    this.program = gl.createProgram()!;
    this.shaders = ([[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]] as const).map(([type, src]) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(this.program, s);
      return s;
    });
    gl.linkProgram(this.program);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, SIZE, SIZE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.bindVertexArray(gl.createVertexArray());
  }

  get lost() { return this.gl.isContextLost(); }

  ready() {
    const gl = this.gl;
    if (this.linked) return true;
    if (this.lost) return false;
    if (this.parallel && !gl.getProgramParameter(this.program, this.parallel.COMPLETION_STATUS_KHR)) return false;
    if (!gl.getProgramParameter(this.program, gl.LINK_STATUS)) throw new Error(this.shaders.map((s) => gl.getShaderInfoLog(s)).join('\n'));
    gl.useProgram(this.program);
    return (this.linked = true);
  }

  resize(w: number, h: number, dpr: number) { this.w = w; this.h = h; this.dpr = dpr; }

  private u(name: string) {
    if (!this.at.has(name)) this.at.set(name, this.gl.getUniformLocation(this.program, name));
    return this.at.get(name)!;
  }

  draw(cells: Cells, v: View, time: number, pokes: Poke[]) {
    const gl = this.gl, d = this.dpr * this.scale, W = Math.max(1, Math.round(this.w * d)), H = Math.max(1, Math.round(this.h * d));
    if (this.canvas.width !== W || this.canvas.height !== H) { this.canvas.width = W; this.canvas.height = H; }
    gl.viewport(0, 0, W, H);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, SIZE, SIZE, gl.RGBA, gl.UNSIGNED_BYTE, cells.bytes);
    gl.uniform2f(this.u('uRes'), W, H);
    gl.uniform1f(this.u('uDpr'), W / this.w);
    gl.uniform1f(this.u('uTime'), time % 1000);
    gl.uniform1f(this.u('uCalm'), this.calm ? 0 : 1);
    gl.uniform1f(this.u('uS'), v.s);
    gl.uniform1f(this.u('uGlow'), v.glow);
    gl.uniform2f(this.u('uOrg'), v.x, v.y);
    gl.uniform2f(this.u('uDims'), v.cols, v.rows);
    const p = new Float32Array(16).fill(-1);
    pokes.slice(-4).forEach((k, i) => p.set([k.x, k.y, time - k.at, k.w], i * 4));
    gl.uniform4fv(this.u('uPoke'), p);
    const n = v.needle;
    gl.uniform4f(this.u('uNeedle'), n?.[0] ?? 0, n?.[1] ?? 0, n?.[2] ?? 0, n?.[3] ?? 0);
    gl.uniform1f(this.u('uRod'), n?.[4] ?? 1e5);
    const y = v.yarn, c = RGB[y?.color ?? 2];
    gl.uniform4f(this.u('uYarnA'), y?.a[0] ?? 0, y?.a[1] ?? 0, y?.b[0] ?? 0, y?.b[1] ?? 0);
    gl.uniform4f(this.u('uYarnB'), y?.c[0] ?? 0, y?.c[1] ?? 0, y?.shake ?? 0, y?.w ?? 0);
    gl.uniform3f(this.u('uYarnCol'), c[0] / 255, c[1] / 255, c[2] / 255);
    gl.uniform4f(this.u('uBall'), ...(v.ball ?? [0, 0, 0, 0]) as [number, number, number, number]);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}

/** WebGL2 が使えない端末のための、平らな編み地。変わった目だけを描き直す */
export class FlatLoom implements Loom {
  readonly lost = false;
  private c: CanvasRenderingContext2D;
  private key = '';
  private drawn = new Uint8Array(SIZE * SIZE);
  private stamps: HTMLCanvasElement[] = [];
  private w = 1; private h = 1; private dpr = 1;

  constructor(private canvas: HTMLCanvasElement) { this.c = canvas.getContext('2d')!; }
  ready() { return true; }
  resize(w: number, h: number, dpr: number) { this.w = w; this.h = h; this.dpr = Math.min(1.5, dpr); this.key = ''; }

  draw(cells: Cells, v: View) {
    const { c, dpr } = this, s = v.s * dpr, x0 = v.x * dpr, y0 = v.y * dpr;
    const key = [v.x, v.y, v.s, v.cols, v.rows].map((n) => n.toFixed(1)).join();
    if (key !== this.key) {
      this.key = key;
      const W = Math.round(this.w * dpr), H = Math.round(this.h * dpr);
      if (this.canvas.width !== W || this.canvas.height !== H) { this.canvas.width = W; this.canvas.height = H; }
      c.fillStyle = '#f6ead6'; c.fillRect(0, 0, this.canvas.width, this.canvas.height);
      this.drawn.fill(0);
      this.stamps = HEX.map((hex) => this.stamp(hex, s));
    }
    for (let y = 0; y < v.rows; y++) for (let x = 0; x < v.cols; x++) {
      const i = y * SIZE + x, k = cells.have[i];
      if (k === this.drawn[i]) continue;
      this.drawn[i] = k;
      const px = Math.round(x0 + x * s), py = Math.round(y0 + y * s * ROW), pw = Math.round(x0 + (x + 1) * s) - px, ph = Math.round(y0 + (y + 1) * s * ROW) - py;
      if (k) c.drawImage(this.stamps[k], px, py, pw, ph);
      else { c.fillStyle = '#f6ead6'; c.fillRect(px, py, pw, ph); }
    }
  }

  private stamp(hex: string, s: number) {
    const e = document.createElement('canvas'), n = 2;
    e.width = Math.max(2, Math.ceil(s * n)); e.height = Math.max(2, Math.ceil(s * ROW * n));
    const c = e.getContext('2d')!, w = e.width, h = e.height;
    c.fillStyle = hex; c.fillRect(0, 0, w, h); c.fillStyle = 'rgba(30,8,8,.42)'; c.fillRect(0, 0, w, h);
    c.strokeStyle = hex; c.lineCap = 'round'; c.lineWidth = w * 0.4;
    for (const k of [-1, 1]) { c.beginPath(); c.moveTo(w / 2 + k * w * 0.34, -h * 0.05); c.lineTo(w / 2 + k * w * 0.16, h * 1.05); c.stroke(); }
    return e;
  }
}
