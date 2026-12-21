/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

// Astro y Vite deben precargar los mismos recursos sin almacenar respuestas de la API.
export const pwaAcma = {
  registerType: 'autoUpdate' as const,
  includeAssets: ['icono.svg'],
  manifest: {
    name: 'ACMA — Gestión de mantenimiento',
    short_name: 'ACMA',
    description: 'Plataforma de gestión de mantenimiento para empresas y prestadores de servicio',
    lang: 'es-MX',
    theme_color: '#680E21',
    background_color: '#F9F7FA',
    display: 'standalone' as const,
    start_url: '/',
    icons: [
      { src: 'icono-192.png', sizes: '192x192', type: 'image/png' },
      { src: 'icono-512.png', sizes: '512x512', type: 'image/png' },
      { src: 'icono-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' as const },
    ],
  },
  workbox: {
    importScripts: ['sw-push.js'],
    // Solo shell público; datos de campo se almacenan en IndexedDB por cuenta.
    maximumFileSizeToCacheInBytes: 15 * 1024 * 1024,
    globPatterns: ['**/*.{js,css,html,svg,png,webp,woff2,ico,webmanifest}'],
    navigateFallback: '/index.html',
    navigateFallbackDenylist: [/^\/api(?:[/?]|$)/, /^\/ws(?:[/?]|$)/, /^\/restablecer\/seguro(?:[/?]|$)/],
    runtimeCaching: [],
  },
}

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA(pwaAcma),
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
