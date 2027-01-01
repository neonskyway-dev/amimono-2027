import '@fontsource/zen-maru-gothic/700.css';
import { Director } from './director';
import { addressee } from './lib/name';
const d = new Director(), c = document.querySelector('canvas')!;
d.mount(c, location.search.includes('flat'));
Object.assign(window, { icon: async () => {
  const { GlLoom, Cells } = await import('./knit/loom'), { Art } = await import('./knit/art'), { Y } = await import('./knit/palette');
  cancelAnimationFrame((d as unknown as { raf: number }).raf);
  const cells = new Cells(), a = new Art(cells.want), loom = new GlLoom(c, true); a.cols = 34; a.rows = 42; loom.resize(innerWidth, innerHeight, devicePixelRatio);
  a.fill((_, y) => (y > 31 ? Y.white : Y.red)); a.sheep(15.5, 33, 1.16, 0, { dir: 1, scarf: Y.gold });
  cells.settle(); while (!loom.ready()) await new Promise((r) => setTimeout(r, 50));
  const s = innerWidth / 31; loom.draw(cells, { x: -s * 1.5, y: -s * 1.5, s, cols: 34, rows: 42, glow: 0 }, 0, []);
}, shot: async (name: string, t: number) => { await d.loadFont(name + 'さんへ2026 7'); d.cast(addressee(name)); d.still(t); } });
