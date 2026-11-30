/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icono.svg'],
      manifest: {
        name: 'ACMA — Gestión de mantenimiento',
        short_name: 'ACMA',
        description: 'Plataforma de gestión de mantenimiento para empresas y prestadores de servicio',
        lang: 'es-MX',
        theme_color: '#24242C',
        background_color: '#F9F7FA',
        display: 'standalone',
        start_url: '/',
        icons: [
          { src: 'icono-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icono-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icono-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        importScripts: ['sw-push.js'],
        // Precache del shell y de los módulos de campo; la API va NetworkFirst con respaldo a caché solo en lecturas (P05).
        globPatterns: ['**/*.{js,css,html,svg,png,ico,webmanifest}'],
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//, /^\/ws\//, /^\/restablecer\/seguro(?:\/|$)/],
        runtimeCaching: [
          {
            urlPattern: ({ url, request }) => url.pathname.startsWith('/api/') && !url.pathname.startsWith('/api/auth/') && !url.pathname.startsWith('/api/folios') && !url.pathname.startsWith('/api/chats') && !url.pathname.startsWith('/api/sync/') && request.method === 'GET' && !url.pathname.endsWith('/stream'),
            handler: 'NetworkFirst',
            options: { cacheName: 'acma-api', networkTimeoutSeconds: 8, expiration: { maxEntries: 500, maxAgeSeconds: 7 * 24 * 3600 }, cacheableResponse: { statuses: [200] } },
          },
        ],
      },
    }),
  ],
  server: {
    port: 5173,
    proxy: {
      '/api': { target: 'http://127.0.0.1:8000', changeOrigin: false },
      '/ws': { target: 'ws://127.0.0.1:8000', ws: true, changeOrigin: false }, // P05: WebSocket del chat
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./tests/setup.ts'],
    testTimeout: 30000, // pruebas de interacción en jsdom con IndexedDB simulada
    fileParallelism: false, // P07: los archivos corren en serie; en paralelo las pruebas largas de formularios agotan el tiempo
    include: ['tests/**/*.test.{ts,tsx}'],
  },
})
