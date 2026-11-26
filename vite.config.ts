import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { viteStaticCopy } from 'vite-plugin-static-copy'

const cesiumSource = 'node_modules/cesium/Build/Cesium'

export default defineConfig({
  base: './',
  define: {
    CESIUM_BASE_URL: JSON.stringify('./cesium/'),
  },
  plugins: [
    react(),
    viteStaticCopy({
      targets: ['Workers', 'ThirdParty', 'Assets', 'Widgets'].map((directory) => ({
        src: `${cesiumSource}/${directory}`,
        dest: 'cesium',
        rename: { stripBase: cesiumSource.split('/').length },
      })),
    }),
  ],
})
