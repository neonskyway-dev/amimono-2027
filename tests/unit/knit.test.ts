import { describe, expect, it } from 'vitest';
import { CAPTIONS } from '../../src/copy';
import { Art } from '../../src/knit/art';
import { Cells, SIZE } from '../../src/knit/loom';
import { HEX, nearest } from '../../src/knit/palette';
import { CUE, JUMPS, march, stitched } from '../../src/knit/timeline';

describe('台本', () => {
  it('字幕は時間順で、重ならない', () => {
    CAPTIONS.forEach((c, i) => { expect(c.to).toBeGreaterThan(c.from); if (i) expect(c.from).toBeGreaterThanOrEqual(CAPTIONS[i - 1].to); });
    expect(CAPTIONS.at(-1)!.to).toBeLessThanOrEqual(CUE.card);
  });
  it('羊は一匹ずつ順に柵をとびこえる', () => {
    const at = JUMPS.map(march);
    at.forEach((v, i) => i && expect(v - at[i - 1]).toBeCloseTo(i === JUMPS.length - 1 ? 2.5 : 1.25));
    expect(JUMPS.at(-1)).toBe(CUE.midnight);
  });
  it('編み進みは後戻りせず、時間どおりに編みあがる', () => {
    let last = 0;
    for (let t = 0; t <= 5.4; t += 0.02) { const n = stitched(t, 0.1, 5.3, 2.4, 6.4, 12000); expect(n).toBeGreaterThanOrEqual(last); last = n; }
    expect(last).toBe(12000);
  });
});

describe('編み地', () => {
  it('範囲の外に描いても、隣の段へはみ出さない', () => {
    const c = new Cells(), a = new Art(c.want); a.cols = 20; a.rows = 20;
    a.sheep(-3, 4, 1, 0); a.disc(21, 21, 9, 2);
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) if (x >= 20 || y >= 20) expect(c.want[y * SIZE + x]).toBe(0);
  });
  it('目は編まれ、色が変わり、ほどける', () => {
    const c = new Cells();
    c.want[5] = 2; for (let i = 0; i < 30; i++) c.step(1 / 60, 20, 20);
    expect(c.have[5]).toBe(2); expect(c.bytes[23]).toBe(178);
    c.want[5] = 3; c.step(1 / 60, 20, 20); expect(c.have[5]).toBe(3); expect(c.bytes[23]).toBeGreaterThan(200);
    c.want[5] = 0; for (let i = 0; i < 30; i++) c.step(1 / 60, 20, 20);
    expect(c.have[5]).toBe(0); expect(c.bytes[23]).toBe(0);
  });
  it('強く持ち上げても、値があふれて欠けない', () => {
    const c = new Cells(); c.want.fill(1, 0, 20); c.settle(); c.nudge(5, 0, 400, 3); c.step(0.001, 20, 20);
    expect(c.bytes[23]).toBe(255);
  });
  it('絵文字の色は、いちばん近い毛糸になる', () => {
    HEX.forEach((h, i) => { if (i) expect(nearest(...([1, 3, 5].map((k) => parseInt(h.slice(k, k + 2), 16)) as [number, number, number]))).toBe(i); });
  });
});
