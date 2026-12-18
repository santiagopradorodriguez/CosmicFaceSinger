import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const REPO_ROOT = '/home/santiago/repositorios/CosmicFaceSinger';
const DIST_DIR = path.join(REPO_ROOT, 'dist');
const SUBPATH = '/CosmicFaceSinger/';
const OUT_DIR = process.env.OUT_DIR || '/home/santiago/.gemini/antigravity/brain/a2abde89-3161-40c6-9539-7a539c3d4f59';
const PW_MODULE = process.env.PW_MODULE || '/home/santiago/.gemini/antigravity/brain/a2abde89-3161-40c6-9539-7a539c3d4f59/scratch/pw/node_modules/playwright-core/index.mjs';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.bin': 'application/octet-stream',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

function startSubpathServer() {
  const requests = [];
  const server = http.createServer((req, res) => {
    const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
    const pathname = reqUrl.pathname;

    // Strictly enforce GitHub Pages subpath: anything outside /CosmicFaceSinger/ returns 404
    if (pathname === '/CosmicFaceSinger') {
      res.writeHead(301, { Location: '/CosmicFaceSinger/' });
      res.end();
      return;
    }
    if (!pathname.startsWith(SUBPATH)) {
      requests.push({ url: pathname, status: 404, note: 'outside-subpath' });
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not Found (outside /CosmicFaceSinger/)');
      return;
    }

    let rel = pathname.slice(SUBPATH.length);
    if (rel === '' || rel.endsWith('/')) rel += 'index.html';
    const filePath = path.resolve(DIST_DIR, rel);
    if (!filePath.startsWith(DIST_DIR) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      requests.push({ url: pathname, status: 404, note: 'missing-file' });
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not Found');
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME[ext] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': contentType });
    requests.push({ url: pathname, status: 200, contentType });
    fs.createReadStream(filePath).pipe(res);
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, port: addr.port, requests });
    });
  });
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const { chromium } = await import(pathToFileURL(PW_MODULE).href);
  const { server, port, requests } = await startSubpathServer();
  const baseUrl = `http://127.0.0.1:${port}${SUBPATH}`;

  const consoleErrors = [];
  const pageErrors = [];
  const failedResponses = [];

  const browser = await chromium.launch({
    executablePath: '/usr/bin/google-chrome',
    headless: true,
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage',
      '--autoplay-policy=no-user-gesture-required',
      '--use-gl=angle',
      '--use-angle=swiftshader-webgl',
      '--enable-unsafe-swiftshader',
    ],
  });

  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
    const page = await context.newPage();

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push(String(err));
    });
    page.on('response', (res) => {
      const url = res.url();
      if (res.status() >= 400 && url.startsWith(`http://127.0.0.1:${port}`)) {
        failedResponses.push({ url, status: res.status() });
      }
    });

    // Fulfill external Google Fonts cleanly so offline headless runs don't stall or emit fake net::ERR_FAILED
    await page.route('https://fonts.googleapis.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/css', body: '' }));
    await page.route('https://fonts.gstatic.com/**', (route) => route.fulfill({ status: 200, contentType: 'font/woff2', body: '' }));

    await page.goto(baseUrl, { waitUntil: 'domcontentloaded', timeout: 15000 });
    await page.waitForTimeout(1000);

    // 1. LaunchOverlay startup screen
    const s1 = path.join(OUT_DIR, '01_launch_overlay_1440x900.png');
    await page.screenshot({ path: s1, fullPage: false });

    // Click MODO DEMO SIN CAMARA
    const demoBtn = page.getByRole('button', { name: /MODO DEMO SIN CAMARA/i });
    await demoBtn.click();
    await page.waitForTimeout(1500);

    // Check hold button & vowel pad A
    const holdBtn = page.getByRole('button', { name: /SOSTENER|CANTAR/i }).first();
    if (await holdBtn.count()) {
      const pressed = await holdBtn.getAttribute('aria-pressed');
      if (pressed !== 'true') {
        await holdBtn.click();
      }
    }

    const padA = page.locator('.cfs-vowel-pad[data-vowel="A"]').first();
    await padA.click();
    await page.waitForTimeout(1200);

    const s2 = path.join(OUT_DIR, '02_demo_vowel_A_1440x900.png');
    await page.screenshot({ path: s2, fullPage: false });
    const stateA = await page.evaluate(() => {
      const canvases = Array.from(document.querySelectorAll('canvas'));
      const dataHashes = canvases.map((c) => {
        try { return c.toDataURL('image/png').slice(-64); } catch { return 'err'; }
      });
      return {
        textSample: document.body.innerText.slice(0, 600),
        canvasCount: canvases.length,
        dataHashes,
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
        scrollHeight: document.documentElement.scrollHeight,
        clientHeight: document.documentElement.clientHeight,
      };
    });

    // Switch to vowel O and hold
    const padO = page.locator('.cfs-vowel-pad[data-vowel="O"]').first();
    await padO.click();
    await page.waitForTimeout(1500);

    const s3 = path.join(OUT_DIR, '03_demo_vowel_O_1440x900.png');
    await page.screenshot({ path: s3, fullPage: false });
    const stateO = await page.evaluate(() => {
      const canvases = Array.from(document.querySelectorAll('canvas'));
      const dataHashes = canvases.map((c) => {
        try { return c.toDataURL('image/png').slice(-64); } catch { return 'err'; }
      });
      return {
        textSample: document.body.innerText.slice(0, 600),
        canvasCount: canvases.length,
        dataHashes,
      };
    });

    // Switch mode to GESTOS + TECLADO/MIDI
    const midiModeBtn = page.getByRole('button', { name: /GESTOS \+ TECLADO\/MIDI/i });
    await midiModeBtn.click();
    await page.waitForTimeout(600);
    // Click a piano key to trigger active note visual feedback
    const activeKey = page.locator('.cfs-key-white.is-in-scale').nth(3);
    if (await activeKey.count()) {
      await activeKey.dispatchEvent('pointerdown');
    }
    await page.waitForTimeout(400);

    const s4 = path.join(OUT_DIR, '04_mode_hybrid_midi_1440x900.png');
    await page.screenshot({ path: s4, fullPage: false });
    if (await activeKey.count()) {
      await activeKey.dispatchEvent('pointerup');
    }

    // Check 1024x768 layout & switch back to SOLO GESTOS: HOLD-CLIMB
    await page.setViewportSize({ width: 1024, height: 768 });
    const soloModeBtn = page.getByRole('button', { name: /SOLO GESTOS/i });
    await soloModeBtn.click();
    await page.waitForTimeout(600);

    const s5 = path.join(OUT_DIR, '05_responsive_1024x768.png');
    await page.screenshot({ path: s5, fullPage: false });
    const layout1024 = await page.evaluate(() => {
      const panels = Array.from(document.querySelectorAll('.cfs-panel'));
      const rects = panels.map((p) => {
        const r = p.getBoundingClientRect();
        return {
          title: (p.querySelector('.cfs-panel-title')?.textContent || '').trim().slice(0, 30),
          x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height),
        };
      });
      return {
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
        scrollHeight: document.documentElement.scrollHeight,
        clientHeight: document.documentElement.clientHeight,
        panels: rects,
      };
    });

    const assetRequests = requests.filter((r) => /\.(js|css|wasm|json|bin|svg)(\?|$)/.test(r.url));
    const report = {
      baseUrl,
      totalRequests: requests.length,
      failedServerRequests: requests.filter((r) => r.status >= 400),
      failedResponses,
      assetRequests,
      consoleErrors,
      pageErrors,
      canvasChangedAtoO: JSON.stringify(stateA.dataHashes) !== JSON.stringify(stateO.dataHashes),
      overflow1440: {
        scrollWidth: stateA.scrollWidth,
        clientWidth: stateA.clientWidth,
        scrollHeight: stateA.scrollHeight,
        clientHeight: stateA.clientHeight,
      },
      layout1024,
      screenshots: [s1, s2, s3, s4, s5],
    };

    console.log(JSON.stringify(report, null, 2));

    if (report.failedServerRequests.length > 0 || report.failedResponses.length > 0 || consoleErrors.length > 0 || pageErrors.length > 0) {
      process.exitCode = 1;
    }
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((err) => {
  console.error('FATAL:', err);
  process.exit(1);
});
