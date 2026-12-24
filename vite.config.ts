import { createHash } from 'node:crypto';
import react from '@vitejs/plugin-react';
import { build, defineConfig, type Plugin } from 'vite';

/** Builds sw.js, which opens the app without a connection and checks the plan in the background. */
function serviceWorker(): Plugin {
  return {
    name: 'service-worker',
    apply: 'build',
    async generateBundle(_options, bundle) {
      const files = Object.keys(bundle).filter((f) =>
        /\.(js|css)$/.test(f) || /rubik-(latin|hebrew)-wght-normal.*\.woff2$/.test(f));
      const list = ['/', '/manifest.webmanifest', '/icon-192.png', '/badge-96.png', ...files.map((f) => `/${f}`)];
      const version = createHash('sha256').update(list.join()).digest('hex').slice(0, 12);
      // One plain file, because not every browser accepts imports here.
      const built = await build({
        configFile: false, logLevel: 'error', publicDir: false,
        define: { __CACHE__: JSON.stringify(`app-${version}`), __FILES__: JSON.stringify(list) },
        build: { write: false, lib: { entry: 'src/app/sw.ts', formats: ['iife'], name: 'sw', fileName: () => 'sw.js' } },
      });
      const [output] = (Array.isArray(built) ? built : [built]) as { output: { type: string; code: string }[] }[];
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: output!.output[0]!.code });
    },
  };
}

export default defineConfig({
  plugins: [react(), serviceWorker()],
  build: { assetsInlineLimit: 0 },
  test: { include: ['test/**/*.test.ts'] },
} as Parameters<typeof defineConfig>[0]);
