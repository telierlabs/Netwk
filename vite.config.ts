import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

// 🔒 PENGAMAN KUNCI AI: variabel berawalan VITE_GEMINI / VITE_GNEWS DIBUANG sebelum build,
// jadi kunci itu tidak akan pernah ikut tertanam di kode yang diunduh browser, apa pun isi kodenya.
// (Kunci AI sekarang hanya dibaca oleh server: api/ai.ts.)
for (const k of Object.keys(process.env)) {
  if (/^VITE_(GEMINI|GNEWS)/i.test(k)) delete process.env[k];
}

export default defineConfig(() => {
  return {
    base: '/',
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['android-chrome-192x192.png', 'android-chrome-512x512.png'],
        workbox: {
          maximumFileSizeToCacheInBytes: 5000000,
          // Langsung aktif & ambil alih tab yang terbuka, biar HP nggak nyangkut di bundle lama
          skipWaiting: true,
          clientsClaim: true,
          cleanupOutdatedCaches: true,
          // Jangan tangkap path auth Firebase & API, biarin lewat ke server
          navigateFallbackDenylist: [/^\/__\//, /^\/api\//],
          // Berkas bahasa (satu per bahasa) tidak ikut diunduh di awal: hanya bahasa yang dipakai yang disimpan
          globIgnores: ['**/assets/loc-*.js'],
          runtimeCaching: [
            { urlPattern: /\/assets\/loc-.*\.js$/, handler: 'CacheFirst' as const, options: { cacheName: 'cylen-locales', expiration: { maxEntries: 40 } } },
          ],
        },
        manifest: {
          short_name: 'Cylen',
          name: 'Cylen AI',
          description: 'Asisten AI Futuristik',
          icons: [
            {
              src: '/android-chrome-192x192.png',
              type: 'image/png',
              sizes: '192x192'
            },
            {
              src: '/android-chrome-512x512.png',
              type: 'image/png',
              sizes: '512x512',
              purpose: 'any maskable'
            }
          ],
          start_url: '/',
          display: 'standalone',
          theme_color: '#000000',
          background_color: '#000000'
        }
      })
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      hmr: process.env.DISABLE_HMR !== 'true',
    },
    // Buang console.log / console.debug di versi produksi (console.error tetap ada)
    esbuild: {
      pure: ['console.log', 'console.debug'],
    },
    build: {
      // false = kode sumber asli TIDAK bisa diunduh orang dari cylenai.com.
      sourcemap: false,
      cssCodeSplit: true,
      chunkSizeWarningLimit: 1000,
      rollupOptions: {
        output: {
          // Berkas bahasa diberi awalan "loc-" supaya gampang dikenali pengaturan cache di atas
          chunkFileNames: (chunk: { facadeModuleId?: string | null }) =>
            (chunk.facadeModuleId || '').replace(/\\/g, '/').includes('/src/lib/loc/') ? 'assets/loc-[name]-[hash].js' : 'assets/[name]-[hash].js',
          manualChunks: {
            'vendor-react': ['react', 'react-dom'],
            'vendor-firebase': ['firebase/app', 'firebase/auth', 'firebase/firestore'],
            'vendor-pdf': ['jspdf'],
            'vendor-docx': ['docx'],
            'vendor-xlsx': ['xlsx'],
            'vendor-pptx': ['pptxgenjs'],
          }
        }
      }
    },
  };
});
