import { resolve } from 'path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'
import { noticesPlugin } from './scripts/third-party-notices.mjs'

const shared = resolve(__dirname, 'src/shared')

export default defineConfig({
  main: {
    resolve: { alias: { '@shared': shared } },
    plugins: [noticesPlugin('main')],
    build: { externalizeDeps: true }
  },
  preload: {
    resolve: { alias: { '@shared': shared } },
    plugins: [noticesPlugin('preload')],
    build: { externalizeDeps: true }
  },
  renderer: {
    resolve: {
      alias: {
        '@shared': shared,
        '@renderer': resolve(__dirname, 'src/renderer')
      }
    },
    plugins: [react(), noticesPlugin('renderer')],
    define: process.env.PB_DEV_REACT ? { 'process.env.NODE_ENV': JSON.stringify('development') } : {},
    build: { chunkSizeWarningLimit: 8000, minify: !process.env.PB_DEV_REACT },
    worker: { format: 'es', plugins: () => [noticesPlugin('renderer-worker')] }
  }
})
