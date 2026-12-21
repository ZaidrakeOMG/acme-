import { readFile, writeFile } from 'node:fs/promises'
import { defineConfig } from 'astro/config'
import tailwindcss from '@tailwindcss/vite'
import { AstroPWAIntegration } from '@vite-pwa/astro'
import { pwaAcma } from './vite.config'

// Los documentos de Astro son públicos. La sesión y los datos se resuelven en
// el cliente y la API. Solo se necesita una entrada HTML para la PWA offline.
const { workbox, ...pwa } = pwaAcma
const { maximumFileSizeToCacheInBytes, importScripts, ...recursos } = workbox
export default defineConfig({
  srcDir: './astro',
  output: 'static',
  build: { assets: 'assets', format: 'file' },
  integrations: [
    AstroPWAIntegration({
      ...pwa,
      swType: 'classic',
      includeAssets: [],
      includeManifest: false,
      includeManifestIcons: false, // Ya incluidos en los patrones de precaché.
      injectRegister: false, // main.tsx ya registra el worker.
      maximumFileSizeToCacheInBytes,
      // La integración de Astro guarda el documento index.html con la URL "/".
      generateSW: {
        ...recursos,
        globPatterns: ['index.html', ...recursos.globPatterns.map(p => p.replace('html,', ''))],
        navigateFallback: '/', skipWaiting: true, clientsClaim: true,
      },
    }),
    {
      name: 'acma-push',
      hooks: {
        // Workbox 8 ya no acepta importScripts como opción de generateSW.
        'astro:build:done': async ({ dir }) => {
          const archivos = importScripts.map(ruta => JSON.stringify(ruta)).join(',')
          const ruta = new URL('sw.js', dir)
          const worker = await readFile(ruta, 'utf8')
          if (!worker.trim()) throw Error('El service worker de ACMA está vacío')
          await writeFile(ruta, worker + '\nimportScripts(' + archivos + ');\n')
        },
      },
    },
  ],
  vite: {
    envPrefix: ['PUBLIC_', 'VITE_'],
    plugins: [tailwindcss()],
    build: { assetsInlineLimit: 0 }, // La CSP de ACMA solo acepta scripts externos.
  },
})
