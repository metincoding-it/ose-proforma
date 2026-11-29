import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Service worker'a derleme kimliğini ve tüm çıktı dosyalarının listesini yazar.
 * Böylece lazy yüklenen sayfalar (teklif editörü, PDF üretici, servis formu...) ilk açılışta
 * önbelleğe alınır ve uygulama çevrimdışıyken de eksiksiz çalışır. Her derlemede sw.js değiştiği için
 * tarayıcı yeni sürümü otomatik kurar.
 */
function swPrecache(): Plugin {
  let files: string[] = [];
  let outDir = 'dist';
  return {
    name: 'ose-sw-precache',
    apply: 'build',
    configResolved(cfg) {
      outDir = resolve(cfg.root, cfg.build.outDir);
    },
    generateBundle(_opts, bundle) {
      files = Object.keys(bundle)
        .filter((f) => f.startsWith('assets/') && !f.endsWith('.map'))
        .map((f) => '/' + f);
    },
    closeBundle() {
      const sw = resolve(outDir, 'sw.js');
      if (!existsSync(sw)) return;
      const id = Date.now().toString(36);
      const src = readFileSync(sw, 'utf8')
        .replace("'__BUILD_ID__'", JSON.stringify(id))
        .replace('self.__PRECACHE__ || []', JSON.stringify(files.sort()));
      writeFileSync(sw, src);
    },
  };
}

// Geliştirme: `npm run dev` hem Vite'ı hem de Cloudflare Functions'ı (wrangler) birlikte çalıştırır.
// /api istekleri 8788 portundaki wrangler'a yönlendirilir.
export default defineConfig({
  plugins: [react(), swPrecache()],
  server: {
    host: '0.0.0.0',
    port: 5173,
    proxy: {
      '/api': { target: 'http://127.0.0.1:8788', changeOrigin: false },
    },
  },
  build: {
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/exceljs')) return 'excel';
          if (id.includes('node_modules/jspdf') || id.includes('node_modules/pdf-lib') || id.includes('node_modules/qrcode')) return 'pdf';
          if (id.includes('node_modules/react') || id.includes('node_modules/react-dom') || id.includes('node_modules/react-router')) return 'react';
          return undefined;
        },
      },
    },
  },
});
