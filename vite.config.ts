import { defineConfig } from 'vite';
import { execSync } from 'node:child_process';

/** 画面に出す版：コミットの短い番号と、ビルドした日時（パース時間） */
const buildVersion = (() => {
  let hash = 'dev';
  try {
    hash = execSync('git rev-parse --short HEAD').toString().trim();
  } catch {
    /* git がなければ dev */
  }
  const t = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(5, 16).replace('T', ' ');
  return `${hash} ${t}`;
})();
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import type { Plugin } from 'vite';

/** TD試作（td.html）は、ホーム画面に追加したとき td.html が開くよう、専用の manifest を使う */
const tdManifest = (): Plugin => ({
  name: 'td-manifest',
  enforce: 'post',
  transformIndexHtml: {
    order: 'post',
    handler(html, ctx) {
      if (!ctx.path.endsWith('td.html')) return html;
      return html.replace(/href="[^"]*manifest\.webmanifest"/, 'href="./td.webmanifest"');
    },
  },
});

export default defineConfig({
  define: { __BUILD__: JSON.stringify(buildVersion) },
  base: './',
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg', 'td.webmanifest'],
      manifest: {
        name: 'OFFSHORE',
        short_name: 'OFFSHORE',
        description: '傭兵が海上に独立国家を築く基地経営シム',
        theme_color: '#0B1E2D',
        background_color: '#0B1E2D',
        display: 'fullscreen',
        orientation: 'landscape',
        id: './',
        start_url: './',
        icons: [{ src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,woff2,woff}'],
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
      },
    }),
    tdManifest(),
  ],
  build: {
    chunkSizeWarningLimit: 2000,
    rollupOptions: { input: { main: 'index.html', td: 'td.html' } },
  },
});
