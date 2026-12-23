import { defineConfig } from 'vite'
import { resolve } from 'node:path'

const proxyTarget = process.env.VITE_PROXY_TARGET || 'http://10.182.145.251:8008'

export default defineConfig({
  server: {
    port: 5173,
    host: true,
    allowedHosts: true,
    watch: {
      ignored: [
        '**/.layout-check-*',
        '**/.layout-check-*/**',
        '**/.screenshot-profile-*',
        '**/.screenshot-profile-*/**',
      ],
    },
    // 前端与后端同机：target 使用 http://127.0.0.1:8008
    // 当前 B/C 热点联调默认使用 C 的局域网地址；临时联调可设置 VITE_PROXY_TARGET。
    proxy: {
      '/api': {
        target: proxyTarget,
        changeOrigin: true,
      },
      '/health': {
        target: proxyTarget,
        changeOrigin: true,
      },
      '/docs': {
        target: proxyTarget,
        changeOrigin: true,
      },
      '/openapi.json': {
        target: proxyTarget,
        changeOrigin: true,
      },
      '/demo': {
        target: proxyTarget,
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
