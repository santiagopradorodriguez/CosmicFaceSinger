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

async function runScenario(browser, baseUrl, port, requests, cfg) {
  const consoleErrors = [];
  const consoleWarnings = [];
  const pageErrors = [];
  const failedResponses = [];
  const startReqIdx = requests.length;

  const context = await browser.newContext({
    viewport: cfg.viewport,
    deviceScaleFactor: 1,
    isMobile: cfg.isMobile,
    hasTouch: cfg.hasTouch,
    userAgent: cfg.userAgent,
    permissions: ['camera'],
  });
  const page = await context.newPage();

  page.on('console', (msg) => {
    const text = msg.text();
    if (msg.type() === 'error') consoleErrors.push(text);
    else if (msg.type() === 'warning') consoleWarnings.push(text);
  });
  page.on('pageerror', (err) => pageErrors.push(String(err)));
  page.on('response', (res) => {
    const url = res.url();
    if (res.status() >= 400 && url.startsWith(`http://127.0.0.1:${port}`)) {
      failedResponses.push({ url, status: res.status() });
    }
  });

  // Fulfill external Google Fonts cleanly so offline headless runs don't stall
  await page.route('https://fonts.googleapis.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  await page.route('https://fonts.gstatic.com/**', (route) => route.fulfill({ status: 200, contentType: 'font/woff2', body: '' }));
  // Note: MediaPipe .task model may be fetched from storage.googleapis.com in real browsers;
  // allow real network if available, otherwise return 503 cleanly only if needed? Let it run normally first.

  await page.goto(baseUrl, { waitUntil: 'domcontentloaded', timeout: 20000 });
  await page.waitForTimeout(800);

  const launchOverflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
    scrollHeight: document.documentElement.scrollHeight,
    innerHeight: window.innerHeight,
  }));

  const shots = [];
  if (cfg.launchShot) {
    const p = path.join(OUT_DIR, cfg.launchShot);
    await page.screenshot({ path: p, fullPage: false });
    shots.push(p);
  }

  // Click INICIAR CON CAMARA + AUDIO
  const camBtn = page.getByRole('button', { name: /INICIAR CON CAMARA \+ AUDIO/i });
  await camBtn.click();
  await page.waitForTimeout(cfg.waitAfterCameraMs);

  const activeMetrics = await page.evaluate(() => {
    const video = document.querySelector('video');
    const errEl = document.querySelector('.cfs-cam-error, [role="alert"]');
    return {
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      scrollHeight: document.documentElement.scrollHeight,
      innerHeight: window.innerHeight,
      hasVideo: !!video,
      videoWidth: video?.videoWidth ?? 0,
      videoHeight: video?.videoHeight ?? 0,
      videoPaused: video?.paused ?? null,
      videoPlaysInline: video?.playsInline ?? null,
      hasErrorBanner: !!errEl,
      errorBannerText: errEl?.textContent?.trim() || null,
      bodyTextHead: document.body.innerText.slice(0, 400),
    };
  });

  if (cfg.activeTopShot) {
    const p = path.join(OUT_DIR, cfg.activeTopShot);
    await page.screenshot({ path: p, fullPage: false });
    shots.push(p);
  }

  if (cfg.activeScrolledShot) {
    await page.evaluate(() => window.scrollTo(0, 460));
    await page.waitForTimeout(400);
    const p = path.join(OUT_DIR, cfg.activeScrolledShot);
    await page.screenshot({ path: p, fullPage: false });
    shots.push(p);
  }

  const reqs = requests.slice(startReqIdx);
  const failedServerRequests = reqs.filter((r) => r.status >= 400);
  const wasmAndModelReqs = reqs.filter((r) => /wasm|mediapipe|models/.test(r.url));

  await context.close();

  return {
    name: cfg.name,
    launchOverflow,
    activeMetrics,
    failedServerRequests,
    failedResponses,
    wasmAndModelReqs,
    consoleErrors,
    consoleWarningsCount: consoleWarnings.length,
    pageErrors,
    shots,
  };
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const { chromium } = await import(pathToFileURL(PW_MODULE).href);
  const { server, port, requests } = await startSubpathServer();
  const baseUrl = `http://127.0.0.1:${port}${SUBPATH}`;

  const browser = await chromium.launch({
    executablePath: '/usr/bin/google-chrome',
    headless: true,
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage',
      '--autoplay-policy=no-user-gesture-required',
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      '--use-gl=angle',
      '--use-angle=swiftshader-webgl',
      '--enable-unsafe-swiftshader',
    ],
  });

  try {
    const mobile = await runScenario(browser, baseUrl, port, requests, {
      name: 'mobile-portrait-390x844',
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      userAgent: 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36',
      waitAfterCameraMs: 4500,
      launchShot: 'm1_launch_mobile_390x844.png',
      activeTopShot: 'm2_mobile_camera_top_390x844.png',
      activeScrolledShot: 'm3_mobile_camera_scrolled_390x844.png',
    });

    const desktop = await runScenario(browser, baseUrl, port, requests, {
      name: 'desktop-camera-1440x900',
      viewport: { width: 1440, height: 900 },
      isMobile: false,
      hasTouch: false,
      userAgent: undefined,
      waitAfterCameraMs: 3500,
      launchShot: null,
      activeTopShot: 'm4_desktop_camera_1440x900.png',
      activeScrolledShot: null,
    });

    console.log(JSON.stringify({ baseUrl, mobile, desktop }, null, 2));

    const bad =
      mobile.failedServerRequests.length > 0 ||
      mobile.failedResponses.length > 0 ||
      mobile.pageErrors.length > 0 ||
      mobile.consoleErrors.length > 0 ||
      mobile.launchOverflow.scrollWidth > mobile.launchOverflow.innerWidth ||
      mobile.activeMetrics.scrollWidth > mobile.activeMetrics.innerWidth ||
      desktop.failedServerRequests.length > 0 ||
      desktop.failedResponses.length > 0 ||
      desktop.pageErrors.length > 0 ||
      desktop.consoleErrors.length > 0;

    if (bad) process.exitCode = 1;
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((err) => {
  console.error('FATAL:', err);
  process.exit(1);
});
