import inertia from '@inertiajs/vite'
import solid from '@solidjs/vite-plugin'
import inertiaSolid from 'inertia-solidjs/vite'
import { defineConfig } from 'vite'

export default defineConfig({
  build: {
    minify: false,
    emptyOutDir: false,
  },
  resolve: {
    alias: {
      '@': __dirname,
    },
  },
  plugins: [
    inertia({
      frameworks: inertiaSolid,
      ssr: {
        port: 13722,
      },
    }),
    solid({ ssr: true }),
  ],
})
