// 共有画像（og.jpg）とホーム画面用アイコンを、作品の描画エンジンそのもので作る。
// npm run dev -- --port 5200 を起動してから: node tools/dev/render_assets.cjs
const { chromium } = require('playwright');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const pub = path.join(__dirname, '../../public'), base = process.env.BASE || 'http://localhost:5200';
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const icon = await b.newPage({ viewport: { width: 180, height: 180 }, deviceScaleFactor: 2 });
  await icon.goto(`${base}/dev.html`); await icon.waitForFunction(() => window.icon); await icon.evaluate(() => window.icon());
  await icon.screenshot({ path: '/tmp/icon.png' });
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', '/tmp/icon.png', '-vf', 'scale=180:180:flags=lanczos', `${pub}/apple-touch-icon.png`]);
  const p = await b.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
  await p.goto(`${base}/`); await p.waitForSelector('canvas[data-ready]'); await p.locator('.opening button').click();
  await p.fill('input[name=recipient]', 'あなた'); await p.locator('.naming .btn').click(); await p.waitForSelector('.phase-film', { state: 'attached' });
  await p.evaluate(() => window.director.still(21)); await p.addStyleTag({ content: '.volume{display:none}.tag{font-size:40px!important;left:27%!important;top:25%!important}' });
  await p.waitForTimeout(900); await p.screenshot({ path: '/tmp/og.png' });
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', '/tmp/og.png', '-q:v', '3', `${pub}/og.jpg`]);
  await b.close();
})();
