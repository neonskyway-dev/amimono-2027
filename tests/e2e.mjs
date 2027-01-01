// 本番ビルドを実際のブラウザで動かし、検証12項目と、贈る・受け取る流れを確かめる。
//   npm run build && npm run e2e            すべて
//   npm run e2e -- film share               一部だけ
// Playwright が必要（npm i -D playwright、または環境に用意されたもの）。
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = fileURLToPath(new URL('..', import.meta.url));
const shots = process.env.SHOTS || `${root}/test-results`;
mkdirSync(shots, { recursive: true });

const PORT = Number(process.env.PORT || 4189);
const BASE = process.env.BASE_URL || `http://localhost:${PORT}/`;
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1';
const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? '  ✓' : '  ✗'} ${name}${detail ? `  … ${detail}` : ''}`);
};
/** その人の名前で始まる URL */
const gift = (name) => `${BASE}#to=${Buffer.from(name).toString('base64url')}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let browser;
const problems = [];

/** iPhone 相当の画面を開く。出力される音を測れるように、最終出力の手前へ計測器をはさむ */
async function open({ width = 393, height = 852, dpr = 1, ua = IPHONE, init, slow, permissions, to } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: dpr, isMobile: true, hasTouch: true, locale: 'ja-JP', userAgent: ua, permissions });
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  page.on('console', (m) => {
    // ソフトウェア描画の性能通知はアプリの誤りではないので除く
    if ((m.type() === 'error' || m.type() === 'warning') && !/GPU stall|GL Driver Message|Automatic fallback to software WebGL/.test(m.text())) problems.push(`${m.type()}: ${m.text().slice(0, 300)}`);
  });
  page.on('pageerror', (e) => problems.push(`pageerror: ${String(e).slice(0, 300)}`));
  page.on('response', (r) => r.status() >= 400 && problems.push(`HTTP ${r.status()}: ${r.url()}`));
  await page.addInitScript(() => {
    const connect = AudioNode.prototype.connect;
    AudioNode.prototype.connect = function (target, ...rest) {
      if (target === this.context.destination && !(this instanceof AnalyserNode)) {
        const meter = this.context.createAnalyser();
        meter.fftSize = 8192;
        connect.call(this, meter);
        window.__meter = meter;
        window.__audio = this.context;
      }
      return connect.call(this, target, ...rest);
    };
    window.__level = () => {
      if (!window.__meter) return 0;
      const d = new Float32Array(window.__meter.fftSize);
      window.__meter.getFloatTimeDomainData(d);
      return Math.sqrt(d.reduce((s, x) => s + x * x, 0) / d.length);
    };
  });
  if (init) await page.addInitScript(init);
  if (slow) {
    const cdp = await context.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: slow.latency, downloadThroughput: slow.down / 8, uploadThroughput: slow.down / 16 });
  }
  const started = Date.now();
  await page.goto(to === undefined ? BASE : gift(to), { waitUntil: 'commit' });
  return { context, page, started };
}

const toName = async (page) => {
  await page.locator('.opening button:enabled').click();
  await page.locator('input[name=recipient]').waitFor();
};
const play = async (page, name) => {
  await toName(page);
  await page.locator('input[name=recipient]').fill(name);
  await page.locator('form button:enabled').click();
  await page.locator('.phase-film').waitFor({ state: 'attached' });
  return Date.now();
};

/** 描かれた絵の色の内訳 */
const picture = async (page, clip) => {
  const png = await page.screenshot({ clip, timeout: 30000 });
  return page.evaluate(async (b64) => {
    const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
    const c = new OffscreenCanvas(img.width, img.height).getContext('2d');
    c.drawImage(img, 0, 0);
    const d = c.getImageData(0, 0, img.width, img.height).data, n = d.length / 4, r = { red: 0, white: 0, navy: 0, green: 0, wall: 0 };
    for (let i = 0; i < d.length; i += 4) {
      const [a, b, e] = [d[i], d[i + 1], d[i + 2]];
      if (a > 90 && b < a * 0.42 && e < a * 0.42) r.red++;
      else if (a > 232 && b > 215 && e > 190) r.wall++;
      else if (a > 145 && b > 135 && e > 115) r.white++;
      else if (e > a * 1.5 && a < 90) r.navy++;
      else if (b > a * 1.12 && b > e * 1.05) r.green++;
    }
    return Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v / n]));
  }, png.toString('base64'));
};
const pct = (r) => Object.entries(r).map(([k, v]) => `${k} ${(v * 100).toFixed(0)}%`).join(' ');
/** 赤い地に白い文字が編まれているか */
// 平らな編み地には陰影がなく、白い毛糸は wall に数えられる（何も編まれていなければ red が足りず不合格になる）
const named = (p) => p.red > 0.3 && p.white + p.wall > 0.06;

/** 画面からはみ出した・重なった文字とボタンを列挙する */
const spill = (page) =>
  page.evaluate(() => {
    const bad = [], w = innerWidth, h = innerHeight;
    for (const e of document.querySelectorAll('main h1, main h1 span, main p, main button, main a, main input, .tag, .volume-button')) {
      const s = getComputedStyle(e);
      if (e.closest('.sr, .toast, .volume-panel') || s.display === 'none' || (!e.textContent.trim() && e.tagName !== 'INPUT')) continue;
      const r = e.getBoundingClientRect();
      if (r.width && (r.left < -1 || r.top < -1 || r.right > w + 1 || r.bottom > h + 1)) bad.push(`${e.className || e.tagName}(${[r.left, r.top, r.right, r.bottom].map(Math.round)})`);
    }
    const slot = document.querySelector('.slot')?.getBoundingClientRect(), panel = document.querySelector('.panel')?.getBoundingClientRect();
    if (slot && (slot.height < 58 || slot.top < 0)) bad.push(`編み地が小さすぎる ${Math.round(slot.height)}`);
    if (slot && panel && panel.top < slot.bottom - 1 && panel.left < slot.right - 1) bad.push('編み地と文字が重なる');
    return bad.concat(document.documentElement.scrollWidth > w ? ['横スクロール'] : []);
  });
const caption = (page) => page.locator('.tag').textContent({ timeout: 1500 }).catch(() => '');

/** 映像を通しで流し、各場面の文字とボタンが画面からはみ出さないことを確かめる */
async function stages(cases, title, tag) {
  await Promise.all(cases.map(async ([width, height, name], i) => {
    await sleep(i * 300);
    const { context, page } = await open({ width, height });
    const begun = await play(page, name), at = (t) => sleep(Math.max(0, begun + t * 1000 - Date.now())), found = [];
    for (const t of [4, 12, 19]) { await at(t); found.push(...(await spill(page))); }
    await at(32.5);
    await page.screenshot({ path: `${shots}/${tag}-name-${width}x${height}.png` });
    const mid = await picture(page, { x: width * 0.06, y: height * 0.12, width: width * 0.88, height: height * 0.7 });
    await at(35.5); found.push(...(await spill(page)));
    await page.locator('.phase-end').waitFor({ state: 'attached', timeout: 40000 });
    await sleep(1800); found.push(...(await spill(page)));
    await page.screenshot({ path: `${shots}/${tag}-end-${width}x${height}.png` });
    check(`${title}「${name}」(${width}×${height}) で崩れない`, !found.length && mid.red > 0.25 && mid.white > 0.03, [...new Set(found)].join(' ') || pct(mid));
    await context.close();
  }));
}

const suites = {
  /** 1, 2, 9 */
  async opening() {
    const { context, page, started } = await open();
    await page.locator('.opening button:enabled').waitFor();
    check('1. オープニングが表示される', (await page.locator('.opening h1').textContent()) === 'あなたに、編みたての年賀状が届いています。', `ボタンが押せるまで ${((Date.now() - started) / 1000).toFixed(1)} 秒`);
    await page.locator('canvas[data-ready]').waitFor();
    await sleep(2200);
    const pic = await picture(page);
    check('1. 編み地（羊と 2027）が描かれている', pic.navy > 0.1 && pic.red > 0.03 && pic.white > 0.05, pct(pic));
    await page.screenshot({ path: `${shots}/1-opening.png` });

    await toName(page);
    const input = page.locator('input[name=recipient]'), button = page.locator('form button[type=submit]');
    check('2. 空欄では始められない', await button.isDisabled());
    await input.fill('　  ');
    check('2. 空白だけでも始められない', await button.isDisabled());
    await input.press('Enter');
    check('2. 空白で Enter を押しても始まらない', await page.locator('.phase-name').count());
    await input.fill('翔太');
    check('2. 名前を入れると押せる', await button.isEnabled());
    check('2. 編まれる形を先に見せる', await page.getByText('「翔太さんへ」と編みます').isVisible());
    await sleep(1800);
    const box = await page.locator('.slot').boundingBox(), knit = await picture(page, box);
    check('2. 打った名前が、その場で編まれる', named(knit), pct(knit));
    const size = await input.evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
    check('2. iPhone で勝手に拡大されない文字サイズ', size >= 16, `${size}px`);
    await page.screenshot({ path: `${shots}/2-name.png` });
    await page.reload();
    await page.locator('.opening button:enabled').waitFor();
    const kept = await page.evaluate(() => ({ url: location.href, local: localStorage.length, session: sessionStorage.length, cookie: document.cookie }));
    check('9. 再読み込みで最初に戻り、名前は URL にも端末にも残らない', kept.url === BASE && !kept.local && !kept.session && !kept.cookie, JSON.stringify(kept));
    await context.close();
  },

  /** 2, 4: 日本語入力と、キーボードが出た狭い画面 */
  async ime() {
    const { context, page } = await open();
    await toName(page);
    const input = page.locator('input[name=recipient]');
    await input.focus();
    const cdp = await context.newCDPSession(page);
    for (const text of ['s', 'しょ', 'しょうt', 'しょうた']) await cdp.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length });
    check('2. 変換中の文字がそのまま見える', (await input.inputValue()) === 'しょうた', await input.inputValue());
    await cdp.send('Input.insertText', { text: '翔太' });
    check('2. 変換を確定した名前が入る', (await input.inputValue()) === '翔太', await input.inputValue());
    await input.fill('あ'.repeat(60));
    check('4. 長すぎる入力は20文字で止まる', (await input.inputValue()).length === 20 && (await page.getByText('20文字までです').isVisible()));
    await input.fill('ゆい');
    // キーボードが画面の下側を覆った状態をまねる
    await page.evaluate(() => { const v = visualViewport; Object.defineProperty(v, 'height', { value: 385, configurable: true }); v.dispatchEvent(new Event('resize')); });
    await sleep(1500);
    const rects = await page.evaluate(() => ['.slot', 'input[name=recipient]', '.naming .btn'].map((q) => { const r = document.querySelector(q).getBoundingClientRect(); return [Math.round(r.top), Math.round(r.bottom)]; }));
    check('2. キーボードが出ても、編み地・入力欄・ボタンが見えている', rects.every(([a, b]) => a >= 0 && b <= 385) && rects[0][1] - rects[0][0] >= 90, JSON.stringify(rects));
    await page.screenshot({ path: `${shots}/2-keyboard.png`, clip: { x: 0, y: 0, width: 393, height: 385 } });
    await context.close();
  },

  /** 3, 5, 6, 7, 11, 12: 通しで一本見る */
  async film() {
    const { context, page } = await open();
    const begun = await play(page, '翔太'), until = (t) => sleep(Math.max(0, begun + t * 1000 - Date.now())), levels = {};
    const level = async (k) => { levels[k] = await page.evaluate(() => window.__level()); };
    await until(1.6); await level('knit');
    check('5. 0–5秒「ひと目、ひと目。」', (await caption(page)) === 'ひと目、ひと目。');
    await until(9.2); await level('night');
    check('5. 5–15秒 羊を数える夜', (await caption(page)) === '羊が三匹');
    const night = await picture(page);
    check('5. 夜空・雪・羊が編まれている', night.navy > 0.3 && night.white + night.wall > 0.25, pct(night));
    await until(14.5); await level('midnight');
    check('5. 2027年になる', (await caption(page)) === '年が、明けました。');
    await until(20.5); await level('dawn');
    const dawn = await picture(page);
    check('5. 15–22秒 初日の出「編みまして、おめでとうございます。」', (await caption(page)) === '編みまして、おめでとうございます。' && dawn.green > 0.1 && dawn.navy < night.navy / 2, pct(dawn));
    await until(24.5); // 撮影に0.2秒ほどかかる。編みなおしが始まる25秒より前に撮る
    const bare = await picture(page);
    check('5. 22–25秒 編み地がすべてほどける', bare.red < 0.02 && bare.navy < 0.02, pct(bare));
    await until(26.4); await level('name1');
    check('3. 名前が明かされるまでは、読み上げも先に言わない', (await page.locator('.captions .sr').textContent()) === '');
    await until(31.5); await level('name');
    const nm = await picture(page, { x: 20, y: 90, width: 353, height: 620 });
    check('3. 30秒 日本語の名前が編みあがる', named(nm), pct(nm));
    check('3. 読み上げにも「翔太さんへ」と伝わる', (await page.locator('.captions .sr').textContent()) === '翔太さんへ');
    await page.screenshot({ path: `${shots}/3-name.png` });
    const loud = levels.name;
    await page.getByRole('button', { name: '音量' }).click();
    const slider = page.getByRole('slider', { name: '音量' });
    await slider.fill('30'); await sleep(700);
    const soft = await page.evaluate(() => window.__level());
    check('7. つまみを下げると音が小さくなる', soft < loud * 0.45 && soft > 0, `${loud.toFixed(3)} → ${soft.toFixed(3)}`);
    await page.getByRole('button', { name: '消音' }).click(); await sleep(600);
    const mute = await page.evaluate(() => window.__level());
    check('7. 消音にできる', mute < 0.0005, mute.toFixed(5));
    await page.getByRole('button', { name: '音を出す' }).click(); await slider.fill('85'); await sleep(400);
    const back = await page.evaluate(() => window.__level());
    check('7. 音を戻せる', back > soft, back.toFixed(3));
    await until(36);
    check('5. 願いの言葉', (await caption(page)) === 'あなたの一年が、ぽかぽかでありますように。');
    await page.screenshot({ path: `${shots}/5-wish.png` });
    await page.locator('.phase-end').waitFor({ state: 'attached', timeout: 30000 });
    const length = (Date.now() - begun) / 1000;
    check('12. 映像が最後まで再生される', length > 38.5 && length < 43, `${length.toFixed(1)} 秒`);
    check('6. 音楽が全編で鳴っている', Object.values(levels).every((v) => v > 0.004), Object.entries(levels).map(([k, v]) => `${k} ${v.toFixed(3)}`).join(' / '));
    await sleep(1800);
    check('5. 名前の壁掛けと共有画面', (await page.getByText('翔太さんの年賀状が、').isVisible()) && named(await picture(page, await page.locator('.slot').boundingBox())));
    for (const label of ['LINEで贈る', 'URLをコピー', 'その他の方法で共有', 'もう一度見る', '別の人にも編む']) {
      const box = await page.getByText(label, { exact: true }).locator('xpath=ancestor-or-self::*[self::a or self::button]').boundingBox();
      check(`8. 「${label}」が押せる大きさで見えている`, box && box.height >= 43.5 && box.y >= 0 && box.y + box.height <= 852, box && `高さ ${Math.round(box.height)}px`);
    }
    await page.screenshot({ path: `${shots}/8-share.png` });
    await sleep(7000);
    check('6. 見終えたあとも、静かな曲が続く', (await page.evaluate(() => window.__level())) > 0.001);
    await page.getByRole('button', { name: '別の人にも編む' }).click();
    await page.locator('input[name=recipient]').waitFor();
    check('9. 続けて別の名前を入れられる（前の名前は残らない）', (await page.locator('input[name=recipient]').inputValue()) === '');
    await context.close();
  },

  /** 8 */
  async share() {
    const run = async (init, permissions) => { const o = await open({ init, permissions }); await play(o.page, 'さくら'); return o; };
    const message = ['あけましておめでとう！', 'あなたにも特別な新年の贈り物を用意しました。', 'ここから開いてみてね！', gift('さくら')].join('\n');
    const [a, b] = await Promise.all([
      run(() => { window.__shared = []; navigator.share = async (d) => { window.__shared.push(d); }; }, ['clipboard-read', 'clipboard-write']),
      run(() => {
        delete Navigator.prototype.share;
        Object.defineProperty(navigator, 'clipboard', { value: { writeText: async () => { throw new Error('denied'); } } });
        document.execCommand = (c) => { window.__copied = document.activeElement.value; return c === 'copy'; };
      }),
    ]);
    await Promise.all([a, b].map((o) => o.page.locator('.phase-end').waitFor({ state: 'attached', timeout: 60000 })));
    const href = await a.page.getByRole('link', { name: 'LINEで贈る' }).getAttribute('href');
    check('8. LINE: 送る相手を本人が選ぶ画面へ、本文とURLを渡す', href === `https://line.me/R/share?text=${encodeURIComponent(message)}`);
    check('8. 名前は URL の # より後ろにだけ入る（サーバーに送られない）', !decodeURIComponent(href).split('#')[0].includes('さくら'));
    await a.page.getByRole('button', { name: 'URLをコピー' }).click();
    check('8. URL をコピーできる', (await a.page.evaluate(() => navigator.clipboard.readText())) === gift('さくら') && (await a.page.getByText('URLをコピーしました').isVisible()));
    await a.page.getByRole('button', { name: 'その他の方法で共有' }).click();
    check('8. 端末の共有メニューに本文とURLを渡す', (await a.page.evaluate(() => JSON.stringify(window.__shared))) === JSON.stringify([{ text: message }]));
    await b.page.getByRole('button', { name: 'その他の方法で共有' }).click();
    check('8. 共有メニューのない環境では本文とURLをコピーする', (await b.page.evaluate(() => window.__copied)) === message && (await b.page.getByText('文章とURLをコピーしました').isVisible()));
    await Promise.all([a.context.close(), b.context.close()]);
  },

  /** 受け取った人の体験: 自分の名前で始まり、見終えてから次の人へ贈る */
  async gift() {
    const whole = async () => {
      const { context, page } = await open({ to: '翔太', height: 659 });
      await page.locator('.opening button:enabled').waitFor();
      check('贈り物: 開いた瞬間に受け取った人の名前が出る', await page.getByText('翔太さんに、').isVisible());
      await sleep(1500);
      await page.screenshot({ path: `${shots}/g1-opening.png` });
      await page.locator('.opening button').click();
      await page.locator('.phase-film').waitFor({ state: 'attached' });
      const begun = Date.now();
      check('贈り物: 名前を聞かずに映像が始まる', !(await page.locator('input[name=recipient]').count()));
      await sleep(begun + 32000 - Date.now());
      check('贈り物: 映像にその人の名前が編まれる', (await page.locator('.captions .sr').textContent()) === '翔太さんへ' && named(await picture(page, { x: 20, y: 70, width: 353, height: 480 })));
      check('贈り物: 音楽が鳴っている', (await page.evaluate(() => window.__level())) > 0.004);
      const next = page.getByRole('button', { name: '次の人に編む' });
      await page.locator('.phase-end').waitFor({ state: 'attached', timeout: 20000 });
      await sleep(1500);
      check('贈り物: 見終えてから、次の人へ誘う', (await next.isVisible()) && !(await page.getByText('LINEで贈る').count()));
      await page.screenshot({ path: `${shots}/g2-invite.png` });
      await next.click();
      await page.locator('input[name=recipient]').fill('美咲');
      await sleep(1800);
      await page.screenshot({ path: `${shots}/g3-name.png` });
      await page.getByRole('button', { name: '年賀状を編む' }).click();
      const link = page.getByRole('link', { name: 'LINEで贈る' });
      await link.waitFor();
      await sleep(1800);
      await page.screenshot({ path: `${shots}/g4-share.png` });
      const text = new URL(await link.getAttribute('href')).searchParams.get('text'), url = text.split('\n').pop();
      check('贈り物: 次の人の名前の URL ができる（自分の名前は渡らない）', url === gift('美咲') && (await page.getByText('美咲さんの年賀状が、').isVisible()), url);
      await page.goto('about:blank');
      await page.goto(url);
      await page.locator('.opening button:enabled').waitFor();
      check('贈り物: その URL を開くと、次の人の名前で始まる', await page.getByText('美咲さんに、').isVisible());
      await context.close();
    };
    const edge = async (to, width, height, label) => {
      const { context, page } = await open({ to, width, height });
      await page.locator('.opening button:enabled').waitFor({ timeout: 40000 });
      await sleep(1300);
      const bad = await spill(page);
      await page.screenshot({ path: `${shots}/g-${width}x${height}.png` });
      check(`贈り物: ${label}`, !bad.length && (await page.locator('.opening h1').textContent()).startsWith(to.slice(0, 4)), bad.join(' '));
      await context.close();
    };
    const broken = async () => {
      const { context, page } = await open({ to: '' });
      await toName(page);
      check('贈り物: 名前が読めない URL では、名前の入力から始まる', true);
      await context.close();
    };
    await Promise.all([whole(), broken(), edge('長谷川小太郎之助衛門ひかりのみこと', 320, 454, '長い名前でも小さな画面に収まる'), edge('WWWWWWWWWWWWWWWWWWWW', 667, 331, '長い英字の名前でも横向きに収まる')]);
  },

  /** 10: いろいろな大きさの画面（Safari のアドレスバーを除いた、実際に見えている大きさ） */
  async sizes() {
    const list = [[320, 454, 'iPhone SE 初代'], [375, 553, 'iPhone SE'], [375, 629, 'iPhone mini'], [393, 659, 'iPhone 16'], [440, 763, 'iPhone Pro Max'], [844, 342, '横向き'], [667, 331, 'SE 横向き'], [430, 932, 'ホーム画面から全画面']];
    const one = async ([width, height, label]) => {
      const { context, page } = await open({ width, height }), found = [];
      await page.locator('.opening button:enabled').waitFor({ timeout: 40000 });
      await sleep(900); found.push(...(await spill(page)));
      await toName(page); await sleep(900); found.push(...(await spill(page)));
      await page.screenshot({ path: `${shots}/size-${width}x${height}.png` });
      await context.close();
      check(`10. ${label} ${width}×${height} でオープニングと名前入力が収まる`, !found.length, found.join(' '));
    };
    await Promise.all([0, 1, 2, 3].map(async (k) => { for (const item of list.filter((_, i) => i % 4 === k)) await one(item); }));
  },
  async longest() { await stages([[320, 454, '長谷川小太郎之助衛門ひかりのみこと'], [844, 342, 'Maximilian Alexander'], [375, 553, 'WWWWWWWWWWWWWWWWWWWW']], '4. 長い名前', 'long'); },
  async stages() { await stages([[393, 659, '翔太'], [440, 763, '佐々木 花子'], [667, 331, 'Emma 2027']], '10. 映像から共有まで', 'stage'); },

  /** 遅い回線（3G 相当） */
  async slow() {
    const { context, page, started } = await open({ slow: { latency: 300, down: 1_600_000 } });
    await page.locator('.opening button:enabled').waitFor({ timeout: 40000 });
    check('遅い回線: オープニングが使えるまで', (Date.now() - started) / 1000 < 8, `${((Date.now() - started) / 1000).toFixed(1)} 秒（1.6Mbps・遅延300ms）`);
    await toName(page);
    await page.locator('input[name=recipient]').fill('翔太');
    const pressed = Date.now();
    await page.locator('form button:enabled').click();
    await page.locator('.phase-film').waitFor({ state: 'attached', timeout: 40000 });
    check('遅い回線: 押してから始まるまで', (Date.now() - pressed) / 1000 < 8, `${((Date.now() - pressed) / 1000).toFixed(1)} 秒`);
    await sleep(9000);
    check('遅い回線: 音楽が合流している', (await page.evaluate(() => window.__level())) > 0.004);
    await context.close();
  },

  /** 途中で描画機能が失われたり、壊れていたりする端末 */
  async rescue() {
    const center = { x: 20, y: 90, width: 353, height: 620 };
    const broken = async () => {
      const { context, page } = await open({ init: () => { const g = WebGL2RenderingContext.prototype.getProgramParameter; WebGL2RenderingContext.prototype.getProgramParameter = function (p, k) { return k === 0x8b82 ? false : g.call(this, p, k); }; } });
      await page.locator('.app.is-flat canvas[data-ready]').waitFor({ timeout: 15000 });
      check('描画が壊れている端末: 平らな編み地に切り替わる', true);
      await context.close();
    };
    const lose = async (restore) => {
      const { context, page } = await open();
      const begun = await play(page, '翔太');
      await sleep(4000);
      await page.evaluate((r) => { const e = document.querySelector('canvas.fabric').getContext('webgl2').getExtension('WEBGL_lose_context'); e.loseContext(); if (r) setTimeout(() => e.restoreContext(), 700); }, restore);
      await sleep(Math.max(0, begun + 32000 - Date.now()));
      const pic = await picture(page, center), flat = await page.locator('.app.is-flat').count();
      check(restore ? '途中で描画機能が失われても、復帰して名前が編みあがる' : '描画機能が戻らなくても、平らな編み地で名前が編みあがる', named(pic) && !!flat !== restore, pct(pic));
      await context.close();
    };
    const call = async () => {
      const { context, page } = await open();
      const begun = await play(page, '翔太');
      await sleep(5000);
      // 着信のように、外から音を止める
      await page.evaluate(() => { const a = window.__audio; const resume = a.resume.bind(a); a.resume = async () => undefined; void a.suspend(); window.__release = () => { a.resume = resume; return resume(); }; });
      await page.locator('.resume').waitFor({ timeout: 6000 });
      check('着信などで音が止まると、映像も待つ', await page.getByText('タップして続ける').isVisible());
      await page.evaluate(() => { window.__release(); });
      await page.locator('.phase-end').waitFor({ state: 'attached', timeout: 55000 });
      const took = (Date.now() - begun) / 1000;
      check('再開すると、続きから最後まで見られる', took > 40 && !(await page.locator('.resume').count()), `${took.toFixed(1)} 秒で完了`);
      await context.close();
    };
    await Promise.all([broken(), lose(true), lose(false), call()]);
  },

  /** WebGL2 が使えない端末 */
  async nogl() {
    const { context, page } = await open({ init: () => { const g = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (k, ...a) { return /webgl/.test(k) ? null : g.call(this, k, ...a); }; } });
    await page.locator('canvas[data-ready]').waitFor();
    await sleep(800); await page.screenshot({ path: `${shots}/x-nogl-opening.png` });
    const begun = await play(page, '翔太');
    await sleep(Math.max(0, begun + 32000 - Date.now()));
    const pic = await picture(page, { x: 20, y: 90, width: 353, height: 620 });
    check('WebGL2 なし: 名前が編みあがる', named(pic), pct(pic));
    await page.screenshot({ path: `${shots}/x-nogl.png` });
    await page.locator('.phase-end').waitFor({ state: 'attached', timeout: 30000 });
    await sleep(1500);
    check('WebGL2 なし: 最後まで届き、共有できる', await page.getByRole('link', { name: 'LINEで贈る' }).isVisible());
    await context.close();
  },

  /** 布に触れる・動きを減らす設定・とばす */
  async touch() {
    const calm = async () => {
      const { context, page } = await open({ init: () => { const m = window.matchMedia.bind(window); window.matchMedia = (q) => (/reduced-motion/.test(q) ? { ...m(q), matches: true } : m(q)); } });
      const begun = await play(page, '翔太');
      await sleep(Math.max(0, begun + 32000 - Date.now()));
      check('動きを減らす設定でも、名前が編みあがる', named(await picture(page, { x: 20, y: 90, width: 353, height: 620 })));
      await context.close();
    };
    const skip = async () => {
      const { context, page } = await open({ to: '翔太' });
      await page.locator('.opening button:enabled').click();
      await page.locator('.phase-end').waitFor({ state: 'attached', timeout: 60000 });
      for (let i = 0; i < 12; i++) await page.touchscreen.tap(60 + i * 24, 200 + (i % 4) * 40);
      await sleep(600);
      await page.getByRole('button', { name: 'もう一度見る' }).click();
      await page.locator('.phase-film').waitFor({ state: 'attached' });
      await sleep(1000);
      const t = Date.now();
      await page.getByRole('button', { name: 'とばす' }).click();
      await page.locator('.phase-end').waitFor({ state: 'attached', timeout: 15000 });
      check('二度目はとばせる（触っても壊れない）', Date.now() - t < 6000, `${((Date.now() - t) / 1000).toFixed(1)} 秒`);
      await context.close();
    };
    await Promise.all([calm(), skip()]);
  },
};

const wanted = process.argv.slice(2).filter((a) => suites[a]);
const names = wanted.length ? wanted : Object.keys(suites);
let server;
if (!process.env.BASE_URL) {
  server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { cwd: root, stdio: 'ignore', detached: true });
  for (let i = 0; i < 60; i++) {
    if (await fetch(BASE).then((r) => r.ok, () => false)) break;
    await sleep(150);
  }
}
browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
try {
  for (const name of names) {
    console.log(`\n[${name}]`);
    await suites[name]().catch((e) => check(`${name} を最後まで実行できる`, false, String(e).slice(0, 400)));
  }
} finally {
  await browser.close();
  if (server) process.kill(-server.pid);
}
check('11. コンソールエラーなし', !problems.length, [...new Set(problems)].slice(0, 6).join(' | '));
const failed = results.filter((r) => !r.ok);
writeFileSync(`${shots}/results-${names.join('-')}.json`, JSON.stringify({ at: new Date().toISOString(), base: BASE, results }, null, 1));
console.log(`\n${results.length - failed.length} / ${results.length} 合格`);
process.exit(failed.length ? 1 : 0);
