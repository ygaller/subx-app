import { createHash } from 'node:crypto';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

/** Writes sw.js with the list of built files, so the app opens without a connection. */
function serviceWorker(): Plugin {
  return {
    name: 'service-worker',
    apply: 'build',
    generateBundle(_options, bundle) {
      const files = Object.keys(bundle).filter((f) =>
        /\.(js|css)$/.test(f) || /rubik-(latin|hebrew)-wght-normal.*\.woff2$/.test(f));
      const list = ['/', '/manifest.webmanifest', '/icon-192.png', '/badge-96.png', ...files.map((f) => `/${f}`)];
      const version = createHash('sha256').update(list.join()).digest('hex').slice(0, 12);
      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: `const CACHE = 'app-${version}';
const FILES = ${JSON.stringify(list)};
self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys()
  .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
  .then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  if (e.request.mode === 'navigate') {
    // Fresh page when the network answers quickly, otherwise the saved one.
    e.respondWith(fetch(e.request, { signal: AbortSignal.timeout(3000) }).catch(() => caches.match('/')));
  } else {
    e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request)));
  }
});
`,
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), serviceWorker()],
  build: { assetsInlineLimit: 0 },
  test: { include: ['test/**/*.test.ts'] },
} as Parameters<typeof defineConfig>[0]);
