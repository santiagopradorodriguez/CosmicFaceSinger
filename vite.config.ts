import fs from 'node:fs';
import path from 'node:path';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

function mediapipeWasmPlugin(): Plugin {
  const srcDir = path.resolve(__dirname, 'node_modules/@mediapipe/tasks-vision/wasm');
  const distDir = path.resolve(__dirname, 'dist/mediapipe/wasm');

  const mimeFor = (filePath: string): string => {
    if (filePath.endsWith('.wasm')) return 'application/wasm';
    if (filePath.endsWith('.js') || filePath.endsWith('.mjs')) return 'application/javascript';
    return 'application/octet-stream';
  };

  return {
    name: 'mediapipe-wasm-assets',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = (req.url ?? '').split('?')[0];
        const marker = '/mediapipe/wasm/';
        const idx = url.indexOf(marker);
        if (idx === -1) return next();
        const fileName = path.basename(url.slice(idx + marker.length));
        const fullPath = path.join(srcDir, fileName);
        if (!fullPath.startsWith(srcDir) || !fs.existsSync(fullPath)) return next();
        res.setHeader('Content-Type', mimeFor(fullPath));
        res.setHeader('Cache-Control', 'no-cache');
        fs.createReadStream(fullPath).pipe(res);
      });
    },
    closeBundle() {
      if (!fs.existsSync(srcDir)) return;
      fs.mkdirSync(distDir, { recursive: true });
      for (const entry of fs.readdirSync(srcDir)) {
        const srcFile = path.join(srcDir, entry);
        if (fs.statSync(srcFile).isFile()) {
          fs.copyFileSync(srcFile, path.join(distDir, entry));
        }
      }
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), mediapipeWasmPlugin()],
  assetsInclude: ['**/*.wasm'],
  server: {
    port: 5173,
    host: true,
    fs: {
      allow: ['.'],
    },
  },
  worker: {
    format: 'es',
  },
  build: {
    target: 'es2022',
    assetsInlineLimit: 0,
  },
  test: {
    environment: 'jsdom',
    globals: true,
    include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx'],
  },
});
