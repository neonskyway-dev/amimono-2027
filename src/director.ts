import { Sound } from './audio/sound';
import { Cells, FlatLoom, GlLoom, ROW, SIZE, type Loom, type Poke, type View } from './knit/loom';
import { FONT, letter, word, type Lettering } from './knit/lettering';
import { Scenes, type Front, type Words } from './knit/scenes';
import { CUE, smooth } from './knit/timeline';
import type { Addressee } from './lib/name';

type Listener = (t: number) => void;
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const PULL = 1.15;
/** 編みあがった布が針から外れて落ちるまで */
const DROP = 0.8;

/** 時計・音・編み地をまとめて進める。film が null の間は、壁に掛けた小さな編み地を見せる */
export class Director {
  readonly sound = new Sound();
  readonly calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  onEnd: () => void = () => undefined;
  onWait: (waiting: boolean) => void = () => undefined;
  /** 立体の編み地を描けないとき。平らな編み地用の canvas を用意してもらう */
  onFlat: () => void = () => undefined;

  private canvas!: HTMLCanvasElement;
  private loom: Loom | null = null;
  private flat = false;
  private readonly cells = new Cells();
  private readonly scenes = new Scenes(this.cells);
  private raf = 0;
  private last = 0;
  private clock = 0;
  private w = 1; private h = 1; private dpr = 1;
  private trouble = 0;
  private film: number | null = null;
  private pull: number | null = null;
  private ended = false;
  private audioClock = false;
  private lastAudio = -1;
  private stalled = 0;
  private quiet = false;
  private pokes: Poke[] = [];
  private readonly listeners = new Set<Listener>();
  private view: View = { x: 0, y: 0, s: 4, cols: 1, rows: 1, glow: 0 };

  private who: Addressee | null = null;
  private words: Words | null = null;
  private layout = { key: '', s: 4, cols: 1, rows: 1 };
  private tag: Addressee | null = null;
  private cardText: { key: string; name: Lettering | null; year: Lettering } | null = null;
  private camera = { x: 0, y: 0 };
  private fonts = 0;
  private placed: { x: number; y: number; w: number } | null = null;

  // ------------------------------------------------------------ 準備

  mount(canvas: HTMLCanvasElement, flat: boolean) {
    this.canvas = canvas; this.flat = flat; this.trouble = 0;
    if (flat) this.loom = new FlatLoom(canvas);
    else try { this.loom = new GlLoom(canvas, this.calm); } catch { this.loom = null; this.onFlat(); return () => undefined; }
    const lost = (e: Event) => e.preventDefault();
    const back = () => { try { (this.loom as GlLoom).setup(); } catch { this.onFlat(); } };
    const poke = (e: PointerEvent) => this.poke(e.clientX, e.clientY);
    canvas.addEventListener('webglcontextlost', lost);
    canvas.addEventListener('webglcontextrestored', back);
    canvas.addEventListener('pointerdown', poke);
    canvas.addEventListener('pointermove', poke);
    window.addEventListener('resize', this.fit);
    document.addEventListener('visibilitychange', this.visible);
    this.fit();
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
    return () => {
      cancelAnimationFrame(this.raf);
      canvas.removeEventListener('webglcontextlost', lost);
      canvas.removeEventListener('webglcontextrestored', back);
      canvas.removeEventListener('pointerdown', poke);
      canvas.removeEventListener('pointermove', poke);
      window.removeEventListener('resize', this.fit);
      document.removeEventListener('visibilitychange', this.visible);
    };
  }

  private fit = () => {
    const w = (this.w = this.canvas.clientWidth || innerWidth), h = (this.h = this.canvas.clientHeight || innerHeight);
    this.dpr = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(2_200_000 / (w * h)));
    this.loom?.resize(w, h, this.dpr);
    this.layout.key = ''; this.cardText = null;
  };

  private visible = () => {
    if (document.hidden) this.sound.suspend();
    else { this.last = performance.now(); this.stalled = 0; void this.sound.resume(); }
  };

  /** 書体が届いたら、文字の編み図を作り直す */
  loadFont(text: string): Promise<void> {
    return import('./nameFont').then(() => document.fonts.load(`700 60px ${FONT}`, text)).then((f) => { if (f.length) this.fonts++; }, () => undefined);
  }

  refresh() { this.fonts++; }

  // ------------------------------------------------------------ 進行

  subscribe(l: Listener) { this.listeners.add(l); if (this.film !== null) l(this.film); return () => { this.listeners.delete(l); }; }

  /** 壁の編み地に編み込む名前。null なら羊 */
  hang(tag: Addressee | null) { this.tag = tag?.name ? tag : null; if (tag) void this.loadFont(tag.name + tag.suffix).then(() => { this.cardText = null; }); }

  async prepare(a: Addressee) {
    this.who = a;
    this.pull = 0;
    await Promise.all([
      wait(PULL * 1000 + 150),
      Promise.race([this.loadFont(a.name + a.suffix + '2026'), wait(3000)]),
      Promise.race([this.sound.wait('film'), wait(5000)]),
    ]);
    this.words = null; this.layout.key = '';
  }

  play() {
    this.sound.stopAmbient(); this.sound.startFilm(0);
    this.cells.clear(); this.cells.settle();
    this.film = 0; this.pull = null; this.ended = false; this.quiet = false; this.stalled = 0; this.lastAudio = -1; this.audioClock = this.sound.running; this.pokes = []; this.hold = 0.6;
    void this.awake();
  }

  /** 映像を離れて、壁の編み地へ戻る */
  rest() {
    if (this.film !== null) this.sound.stopFilm(1);
    this.film = null; this.pull = null;
    this.sound.startAmbient();
  }

  skip() { if (this.film !== null && this.film < CUE.card) { this.sound.startFilm(CUE.card); this.film = CUE.card; this.lastAudio = -1; } }

  private lock: WakeLockSentinel | null = null;
  private async awake() {
    if (window.self !== window.top) return;
    try { this.lock ??= (await navigator.wakeLock?.request('screen')) ?? null; this.lock?.addEventListener('release', () => { this.lock = null; }); } catch { /* 未対応 */ }
  }

  private advance(dt: number) {
    let t = this.film! + dt;
    const audio = this.sound.filmTime();
    if (audio !== null && this.audioClock) {
      this.stalled = audio !== this.lastAudio ? 0 : this.stalled + dt;
      this.lastAudio = audio;
      if (this.stalled > 0.35 && this.film! < CUE.end) {
        if (this.stalled > 0.9) this.onWait(true);
        void this.sound.resume();
        return;
      }
      if (!this.stalled) this.onWait(false);
      const gap = audio - t;
      t = Math.abs(gap) > 0.12 ? Math.max(audio, 0) : t + gap * Math.min(1, dt * 4);
    } else if (audio !== null && this.sound.running && audio > 0) this.audioClock = true;
    const was = this.film!;
    this.film = Math.max(0, t);
    if (was < CUE.reveal && this.film >= CUE.reveal) this.burst();
    if (!this.ended && this.film >= CUE.end) { this.ended = true; void this.lock?.release().catch(() => undefined); this.onEnd(); }
    if (!this.quiet && this.film >= CUE.music) { this.quiet = true; this.sound.stopFilm(0.1); this.audioClock = false; this.sound.startAmbient(4); }
  }

  /** 名前が編み上がった瞬間。中心から波がひろがる */
  private burst() {
    const w = this.w, h = this.h;
    this.pokes.push({ x: w / 2, y: h / 2, at: this.clock, w: 60 }, { x: w / 2, y: h / 2, at: this.clock + 0.16, w: 40 });
    this.cells.nudge(this.layout.cols / 2, this.layout.rows / 2, 400, 3);
  }

  private lastPoke = 0;
  private poke(x: number, y: number) {
    if (this.clock - this.lastPoke < 0.09) return;
    this.lastPoke = this.clock;
    const v = this.view, cx = (x - v.x) / v.s, cy = (y - v.y) / (v.s * ROW);
    if (cx < -3 || cy < -3 || cx > v.cols + 3 || cy > v.rows + 3) return;
    this.cells.nudge(cx, cy, Math.max(3, 26 / v.s), 1.1);
    this.pokes = [...this.pokes.filter((p) => this.clock - p.at < 1.6), { x, y, at: this.clock, w: 26 }].slice(-4);
  }

  // ------------------------------------------------------------ 見せ方

  /** 画面いっぱいの編み地。長い名前のときは目を細かくして、字をつぶさない */
  private cover() {
    const w = this.w, h = this.h, key = `${w}x${h}/${this.who?.name}/${this.fonts}`;
    if (key !== this.layout.key) {
      const fit = (d: number) => {
        const s = Math.max(Math.sqrt(w * h) / 124 / d, (w + 2) / (SIZE - 2), h / ROW / (SIZE - 2));
        const cols = Math.ceil(w / s) + 2, rows = Math.ceil(h / (s * ROW)) + 2, tall = rows > cols;
        const name = this.who && letter(this.who, Math.floor(cols * (tall ? 0.86 : 0.8)), Math.floor(rows - (tall ? 64 : 48)));
        return { s, cols, rows, name };
      };
      let f = fit(1);
      if (f.name && f.name.size < 27) f = fit(Math.min(1.5, 27 / f.name.size));
      this.layout = { key, s: f.s, cols: f.cols, rows: f.rows };
      const size = Math.round(Math.min(f.cols * (f.rows > f.cols ? 0.62 : 0.34), f.rows * 0.62));
      this.words = f.name && { name: f.name, old: word('2026', size), year: word('2027', size) };
    }
    return this.layout;
  }

  private slot() {
    const r = document.querySelector('.slot')?.getBoundingClientRect();
    if (!r || r.width < 20 || r.height < 20) return null;
    // 名前が長いほど、画数の多い漢字ほど、目を細かくする
    const name = this.tag?.name ?? '', kanji = (name.match(/\p{Script=Han}/gu) ?? []).length;
    const dense = Math.min(1.65, Math.max(1, (name.length - 5) / 12 + 1, kanji ? 1.22 + kanji * 0.07 : 1)), cols = Math.round(Math.min(150, Math.max(48, (r.width / r.height) * 50) * dense * (r.height < 120 ? 0.8 : 1))), s = r.width / cols;
    return { x: r.left, y: r.top, s, cols, rows: Math.max(20, Math.floor(r.height / (s * ROW))) };
  }

  private drawCard(slot: { cols: number; rows: number }) {
    const key = `${slot.cols}x${slot.rows}/${this.tag?.name}${this.tag?.suffix}/${this.fonts}`, h = slot.rows > 52 ? 9 : 7;
    if (this.cardText?.key !== key) this.cardText = { key, name: this.tag && letter(this.tag, Math.floor(slot.cols * 0.86), slot.rows - h * 2 - 4), year: word('2027', Math.round(Math.min(slot.cols * 0.6, slot.rows * 0.8))) };
    this.scenes.card(this.clock, slot.cols, slot.rows, this.cardText.year, this.cardText.name);
  }

  private compose(dt: number): void {
    const w = this.w, h = this.h;
    if (this.film === null || this.film >= CUE.card + DROP) {
      const slot = this.slot();
      if (!slot) { if (this.film === null) this.cells.clear(); return; }
      this.drawCard(slot);
      const v: View = { ...slot, glow: 0 }, k0 = this.film === null ? 1 : Math.min(1, (this.film - CUE.card - DROP) / 1.5);
      // 前の位置からなめらかに移る
      if (this.film === null && this.placed) {
        const e = this.calm ? 1 : 1 - Math.exp(-dt * 9), p = this.placed, width = mix(p.w, slot.s * slot.cols, e);
        v.x = mix(p.x, slot.x, e); v.y = mix(p.y, slot.y, e); v.s = width / slot.cols;
      }
      this.placed = { x: v.x, y: v.y, w: v.s * v.cols };
      if (k0 < 1) v.y -= (slot.y + slot.rows * slot.s * ROW + 60) * (this.calm ? 0 : Math.exp(-k0 * 5) * Math.cos(k0 * 7) * (1 - k0));
      const bottom = v.y + v.rows * v.s * ROW, right = v.x + v.cols * v.s, r = Math.min(27, Math.max(15, slot.cols * slot.s * 0.075));
      if (this.pull !== null) {
        this.pull += dt;
        const k = Math.min(1, this.pull / PULL), rows = Math.ceil(v.rows * (1 - k * k)), y = v.y + (v.rows - rows) * v.s * ROW;
        for (let j = 0; j < v.rows - rows; j++) this.cells.want.fill(0, j * SIZE, j * SIZE + v.cols);
        if (k < 1) { const x = v.x + (Math.sin(this.pull * 26) * 0.5 + 0.5) * v.cols * v.s; v.yarn = { a: [x, y], b: [mix(x, w, 0.5), y - 90], c: [w + 60, h * 0.35], w: Math.max(2.4, v.s * 0.34), shake: 5 }; }
      } else {
        v.needle = [v.x - 20, v.y + v.s * ROW * 0.9, 0, Math.max(3.2, Math.min(5, v.s * 0.62)), v.cols * v.s + 36];
        const a = this.film === null ? 1 : smooth(0.75, 1, k0), bx = right - r * 1.1, by = bottom + r * 0.5;
        if (a > 0) {
          v.ball = [bx, by, r * a, this.calm ? 0 : Math.sin(this.clock * 0.8) * 0.12];
          v.yarn = { a: [bx - r * 0.5 * a, by + r * 0.8 * a], b: [bx - r * 3.4, by + r * 1.5], c: [bx - r * 5.2 * a, bottom - 2], w: Math.max(1.8, r * 0.085) * a, shake: this.calm ? 0 : 0.5 };
        }
      }
      this.view = v;
      return;
    }
    // ---- 映像
    const t = this.film, c = this.cover();
    const front = this.scenes.film(t, c.cols, c.rows, this.words!);
    const v: View = { x: -c.s, y: -c.s * ROW, s: c.s, cols: c.cols, rows: c.rows, glow: 0 };
    if (!this.calm && !this.flat) this.follow(t, v, front);
    if (front && !this.flat) this.tools(t, v, front, w, h);
    if (t > CUE.reveal) v.glow = Math.exp(-(t - CUE.reveal) * 3) * 0.55;
    if (t > CUE.midnight && t < CUE.dawn) v.glow = Math.exp(-(t - CUE.midnight) * 4) * 0.3;
    if (t > CUE.card) { const u = (t - CUE.card) / DROP; v.y += h * 1.12 * u * u; this.placed = null; }
    this.view = v;
  }

  /** 編み針の先を追い、やがて全体が見えるところまで引く */
  private follow(t: number, v: View, f: Front | null) {
    const w = this.w, h = this.h;
    let z = 1, wide = 1, at = 0;
    if (t < CUE.full + 0.4) { at = 0; z = Math.exp(mix(Math.log(Math.min(w, h) / (6.4 * v.s)), 0, smooth(1.9, CUE.full + 0.2, t))); wide = smooth(2.5, 3.6, t); }
    else if (t >= CUE.name && t < CUE.reveal + 0.1) { at = CUE.name; z = Math.exp(mix(Math.log(Math.min(w, h) / (17 * v.s)), 0, smooth(26.4, CUE.reveal, t))); wide = smooth(26.1, 27.2, t); }
    else { z = 1 + 0.03 * Math.sin((t - 5) * 0.35) ** 2; }
    if (z < 1.001) return;
    const s = v.s * z;
    if (f && f.moving) {
      const col = mix(f.col, v.cols / 2, wide), row = f.row + 0.5;
      const fresh = t - at < 0.15;
      this.camera.x = fresh ? col : this.camera.x + (col - this.camera.x) * 0.22;
      this.camera.y = fresh ? row : this.camera.y + (row - this.camera.y) * 0.16;
      const k = Math.min(1, (1 - 1 / z) * 1.25);
      const cx = mix(v.cols / 2, this.camera.x, k), cy = mix(v.rows / 2, this.camera.y, k);
      v.x = w / 2 - cx * s; v.y = h * mix(0.5, 0.40, k) - cy * s * ROW;
    } else { v.x = w / 2 - (v.cols / 2) * s; v.y = h / 2 - (v.rows / 2) * s * ROW; }
    v.s = s;
  }

  private tools(t: number, v: View, f: Front, w: number, h: number) {
    const x = v.x + f.col * v.s, y = v.y + (f.row + 0.5) * v.s * ROW, yw = Math.min(17, Math.max(2.4, v.s * 0.25));
    if (y < -40 || y > h + 80) return;
    if (f.moving) {
      const start = t < CUE.full ? 0 : CUE.name, fast = smooth(2.4, 2.9, t - start + (start ? 1.3 : 0));
      v.needle = [mix(x - v.s * 0.1, -w * 0.2, fast), y - v.s * 0.16, -0.055 * (1 - fast * 0.7), Math.min(26, Math.max(3.4, v.s * 0.36))];
      v.yarn = { a: [x, y + v.s * 0.2], b: [x + w * 0.16, y + h * 0.10], c: [w + 50, y - h * 0.26], w: yw, shake: 0.6, color: fast < 0.5 ? f.color : 2 };
    } else v.yarn = { a: [x, y], b: [mix(x, w, 0.35), y - h * 0.14], c: [w * 0.72, -40], w: 2.8, shake: 7 };
  }

  // ------------------------------------------------------------ 毎フレーム

  private average = 0; private hold = 0.6; private lowered = 0;
  /** 重い端末では、絵はそのままに描く細かさだけを下げる */
  private pace(raw: number) {
    const loom = this.loom;
    if (!(loom instanceof GlLoom) || raw > 0.5) return;
    if (this.hold > 0) { this.hold -= raw; return; }
    const floor = Math.max(0.5, Math.min(1, 1.25 / this.dpr)); // これより粗いと、編み目が縞模様になってしまう
    this.average = this.average ? this.average * 0.92 + raw * 0.08 : raw;
    if (this.average > 0.0225 && loom.scale > floor) { loom.scale = Math.max(floor, loom.scale * Math.max(0.7, Math.sqrt(0.018 / this.average))); this.lowered++; this.average = 0; this.hold = 0.5; }
    else if (this.average < 0.0174 && loom.scale < 1 && this.lowered < 3) { loom.scale = Math.min(1, loom.scale * 1.06); this.average = 0; this.hold = 2.5; }
  }

  private frame = (now: number) => {
    this.raf = requestAnimationFrame(this.frame);
    const raw = (now - this.last) / 1000;
    const idle = this.film === null ? this.pull === null : this.film > CUE.card + 4;
    if (raw < (idle ? 0.028 : 0.0105)) return;
    this.last = now;
    const dt = Math.min(0.1, raw);
    this.clock += dt;
    if (this.film !== null) { this.advance(dt); this.listeners.forEach((l) => l(this.film!)); }
    try {
      this.compose(dt);
      this.cells.step(dt, this.view.cols, this.view.rows);
      const loom = this.loom!;
      if (loom.lost || !loom.ready()) { this.trouble += dt; if (this.trouble > 6) throw new Error('描画の準備が終わらない'); return; }
      this.trouble = 0;
      if (!idle) this.pace(raw);
      loom.draw(this.cells, this.view, this.clock, this.pokes);
      if (!this.canvas.dataset.ready) this.canvas.dataset.ready = '1';
    } catch (e) {
      if (import.meta.env.DEV) console.warn(e);
      cancelAnimationFrame(this.raf);
      if (!this.flat) this.onFlat();
    }
  };

  /** 制作・検査用: 指定した時刻の1枚を描く */
  still(t: number, before = 0.9) {
    cancelAnimationFrame(this.raf);
    if (this.loom instanceof GlLoom) this.loom.scale = 1;
    const from = Math.max(0, t - before);
    this.cells.clear(); this.cells.settle();
    for (let x = from; x <= t + 1e-6; x += 1 / 30) { this.film = x; this.clock += 1 / 30; if (x - 1 / 30 < CUE.reveal && x >= CUE.reveal) this.burst(); this.compose(1 / 30); if (x === from) this.cells.settle(); this.cells.step(1 / 30, this.view.cols, this.view.rows); }
    this.listeners.forEach((l) => l(t));
    this.loom!.draw(this.cells, this.view, this.clock, this.pokes);
  }
  cast(a: Addressee) { this.who = a; this.layout.key = ''; }
}
