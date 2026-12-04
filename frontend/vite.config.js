import { defineConfig } from 'vite'
import { resolve } from 'node:path'

export default defineConfig({
  server: {
    port: 5173,
    host: true,
    allowedHosts: true,
    // 前端与后端同机：target 使用 http://127.0.0.1:8008
    // 当前 B/C 热点联调：使用 C 提供的临时地址 http://10.182.145.251:8008
    proxy: {
      '/api': {
        target: 'http://10.182.145.251:8008',
        changeOrigin: true,
      },
      '/health': {
        target: 'http://10.182.145.251:8008',
        changeOrigin: true,
      },
      '/docs': {
        target: 'http://10.182.145.251:8008',
        changeOrigin: true,
      },
      '/openapi.json': {
        target: 'http://10.182.145.251:8008',
        changeOrigin: true,
      },
      '/demo': {
        target: 'http://10.182.145.251:8008',
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: 'dist',
    rollupOptions: {
      input: {
        main: resolve(process.cwd(), 'index.html'),
        errorLab: resolve(process.cwd(), 'error-lab.html'),
      },
    },
  },
})
