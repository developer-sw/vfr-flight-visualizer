import { basename, resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'
import { viteStaticCopy } from 'vite-plugin-static-copy'

const cesiumSource = 'node_modules/cesium/Build/Cesium'

export default defineConfig(({ mode }) => {
  const key = loadEnv(mode, import.meta.dirname, 'VITE_VWORLD_API_KEY').VITE_VWORLD_API_KEY?.trim()
  return {
    base: './',
    define: {
      CESIUM_BASE_URL: JSON.stringify('./cesium/'),
      __VWORLD_KEY_CONFIGURED__: JSON.stringify(Boolean(key)),
    },
    build: {
      rolldownOptions: {
        input: ['index.html', 'vworld.html', 'vworld-map.html'].map((file) =>
          resolve(import.meta.dirname, file),
        ),
      },
    },
    plugins: [
      react(),
      {
        name: 'vworld-sdk-entry',
        transformIndexHtml: {
          order: 'pre',
          handler(_html, { filename }) {
            if (!key || basename(filename) !== 'vworld-map.html') return
            const sdk = new URL('https://map.vworld.kr/js/webglMapInit.js.do')
            sdk.searchParams.set('version', '3.0')
            sdk.searchParams.set('apiKey', key)
            // The official SDK example uses a parser-inserted classic script.
            return [{ tag: 'script', attrs: { src: sdk.href }, injectTo: 'head' }]
          },
        },
      },
      viteStaticCopy({
        targets: ['Workers', 'ThirdParty', 'Assets', 'Widgets'].map((directory) => ({
          src: `${cesiumSource}/${directory}`,
          dest: 'cesium',
          rename: { stripBase: cesiumSource.split('/').length },
        })),
      }),
    ],
  }
})
