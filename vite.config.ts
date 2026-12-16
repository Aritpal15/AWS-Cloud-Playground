import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const r = (p: string) => fileURLToPath(new URL(p, import.meta.url));

/**
 * Static-hosting build (Amazon S3 + CloudFront).
 *
 * Constraints that shape this config:
 *  - The app is served from a CDN with long-lived immutable caching for hashed
 *    assets, so every filename must carry a content hash.
 *  - CloudFront rewrites SPA deep links to /index.html, therefore the build must
 *    not emit a service worker or rely on server routing.
 *  - Three.js and GSAP are large and are only needed by the immersive scenes, so
 *    they are split into their own chunks that load after first paint.
 */
export default defineConfig({
  /**
   * Absolute base: the site is served from the bucket root behind CloudFront, and
   * the SPA answer for a deep link such as `/labs/vpc` is `index.html`. A relative
   * base (`./`) would resolve `./assets/…` against `/labs/` and 404 every asset on
   * any nested route, which is exactly how a static SPA goes blank.
   */
  base: '/',
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: [
      // Exact barrel imports first, then subpaths. Rollup matches prefixes, so
      // `^@design$` must be a regex or `@design/foo` would resolve to the barrel.
      { find: /^@design$/, replacement: r('./src/design-system/index.ts') },
      { find: /^@motion$/, replacement: r('./src/motion/index.ts') },
      { find: /^@three$/, replacement: r('./src/three/index.ts') },
      { find: /^@components\/(.*)$/, replacement: `${r('./src/components')}/$1` },
      { find: /^@design\/(.*)$/, replacement: `${r('./src/design-system')}/$1` },
      { find: /^@app\/(.*)$/, replacement: `${r('./src/app')}/$1` },
      { find: /^@motion\/(.*)$/, replacement: `${r('./src/motion')}/$1` },
      { find: /^@three\/(.*)$/, replacement: `${r('./src/three')}/$1` },
      { find: /^@modules\/(.*)$/, replacement: `${r('./src/modules')}/$1` },
      { find: /^@simulation\/(.*)$/, replacement: `${r('./src/simulation')}/$1` },
      { find: /^@content\/(.*)$/, replacement: `${r('./src/content')}/$1` },
      { find: /^@lib\/(.*)$/, replacement: `${r('./src/lib')}/$1` },
    ],
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    assetsInlineLimit: 2048,
    chunkSizeWarningLimit: 720,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules')) {
            if (id.includes('three')) return 'vendor-three';
            if (id.includes('gsap')) return 'vendor-gsap';
            if (id.includes('lenis')) return 'vendor-lenis';
            if (id.includes('react')) return 'vendor-react';
          }
          return undefined;
        },
      },
    },
  },
  server: {
    port: 4321,
    strictPort: false,
  },
  preview: {
    port: 4321,
    strictPort: false,
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./tests/setup.ts'],
    css: false,
    // Worker threads rather than forked processes: identical isolation, no
    // child-process spawn, so the suite also runs in restricted environments.
    pool: 'threads',
    include: ['tests/unit/**/*.test.{ts,tsx}'],
    coverage: {
      provider: 'v8',
      reportsDirectory: './coverage',
      include: ['src/simulation/**', 'src/modules/simulators/**', 'src/lib/**', 'src/modules/scenarios/engine/**'],
      exclude: ['**/*.d.ts', '**/index.ts'],
    },
  },
});
