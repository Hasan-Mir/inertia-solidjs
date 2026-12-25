import { resolve } from 'path'
import inertia from '@inertiajs/vite'
import solid from '@solidjs/vite-plugin'
import inertiaSolid from 'inertia-solidjs/vite'
import { defineConfig } from 'vite'

const isSSR = process.argv.includes('--ssr')

export default defineConfig({
  build: {
    minify: false,
    emptyOutDir: !isSSR,
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        unified: resolve(__dirname, 'index-unified.html'),
        auto: resolve(__dirname, 'index-auto.html'),
      },
    },
  },
  resolve: {
    alias: {
      '@': __dirname,
    },
  },
  plugins: [inertia({ frameworks: inertiaSolid }), solid({ ssr: true })],
})
