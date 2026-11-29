import { defineConfig, type Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const BASE = '/paperplane/';
const root = import.meta.dirname;

/**
 * One build serves every trip. After the build, each trip gets its own entry
 * page at /paperplane/<slug>/ with a manifest named and coloured after the trip,
 * so it installs as "Pesaro" rather than as a generic app.
 */
function tripPages(): Plugin {
  return {
    name: 'paperplane-trip-pages',
    apply: 'build',
    enforce: 'post',
    generateBundle(_opts, bundle) {
      const entry = bundle['index.html'];
      if (!entry || entry.type !== 'asset') return;
      const html = String(entry.source);
      const trips = readdirSync(join(root, 'trips'), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
      for (const slug of trips) {
        const trip = JSON.parse(readFileSync(join(root, 'trips', slug, 'trip.json'), 'utf8'));
        const theme = JSON.parse(readFileSync(join(root, 'trips', slug, 'theme.json'), 'utf8'));
        const manifest = {
          name: `${trip.title} · Paperplane`,
          short_name: trip.title,
          description: trip.subtitle ?? '',
          lang: 'it',
          start_url: `${BASE}${slug}/`,
          scope: BASE,
          id: `${BASE}${slug}/`,
          display: 'standalone',
          orientation: 'portrait',
          background_color: '#1f1712',
          theme_color: '#1f1712',
          icons: [
            { src: `${BASE}icons/icon-192.png`, sizes: '192x192', type: 'image/png' },
            { src: `${BASE}icons/icon-512.png`, sizes: '512x512', type: 'image/png' },
            { src: `${BASE}icons/maskable-512.png`, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
        };
        this.emitFile({ type: 'asset', fileName: `${slug}/manifest.webmanifest`, source: JSON.stringify(manifest, null, 2) });
        const page = html
          .replace('<title>Paperplane</title>', `<title>${trip.title} · Paperplane</title>`)
          .replace('</head>', `  <link rel="manifest" href="${BASE}${slug}/manifest.webmanifest" />\n    <meta name="description" content="${(trip.subtitle ?? '').replace(/"/g, '&quot;')}" />\n  </head>`);
        this.emitFile({ type: 'asset', fileName: `${slug}/index.html`, source: page });
        void theme;
      }
      // GitHub Pages: unknown paths fall back to the library page
      this.emitFile({ type: 'asset', fileName: '404.html', source: html });
    },
  };
}

export default defineConfig({
  base: BASE,
  build: { target: 'es2022', chunkSizeWarningLimit: 900 },
  plugins: [
    tripPages(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: 'script-defer',
      manifest: false, // per-trip manifests are written by tripPages()
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,webmanifest}'],
        // Offline: /paperplane/<slug>/?now=… still hits the precached trip page, and a URL the
        // precache does not know (e.g. no trailing slash) gets the app shell, which reads the
        // trip from the pathname.
        ignoreURLParametersMatching: [/.*/],
        navigateFallback: 'index.html',
        navigateFallbackAllowlist: [/^\/paperplane\//],
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        skipWaiting: true,
        // Only real CORS responses (200): an opaque (status 0) font answers @font-face's CORS
        // request with a network error, so the font silently fell back offline. The new cache
        // names stop the opaque entries already stored on devices from being served.
        runtimeCaching: [
          { urlPattern: /^https:\/\/fonts\.googleapis\.com\//, handler: 'StaleWhileRevalidate', options: { cacheName: 'google-fonts-css-v2', cacheableResponse: { statuses: [200] } } },
          { urlPattern: /^https:\/\/fonts\.gstatic\.com\//, handler: 'CacheFirst', options: { cacheName: 'google-fonts-v2', expiration: { maxEntries: 30, maxAgeSeconds: 60 * 60 * 24 * 365 }, cacheableResponse: { statuses: [200] } } },
        ],
      },
    }),
  ],
});
