import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { fileURLToPath } from 'url';
import { defineConfig, loadEnv } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const workspaceRoot = path.resolve(__dirname, '..');

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, __dirname, '');
  const sharedBackendTarget =
    env.VITE_BACKEND_URL ||
    env.VITE_API_BASE_URL ||
    process.env.BACKEND_URL ||
    'http://localhost:3000';

  return {
    root: __dirname,
    publicDir: path.resolve(workspaceRoot, 'public'),
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: [
          'icon.svg',
          'apple-touch-icon.png',
          'pwa-192x192.png',
          'pwa-512x512.png',
          'pwa-maskable-512x512.png',
          'splash-screen.png',
        ],
        manifest: {
          id: '/',
          lang: 'zh-CN',
          name: '番茄响铃器',
          short_name: '番茄响铃器',
          description: '支持离线访问、开机启动画面与桌面图标全屏启动的番茄钟与 Webhook 响铃应用',
          theme_color: '#E74C3C',
          background_color: '#FFF8F0',
          display: 'fullscreen',
          display_override: ['fullscreen', 'standalone'],
          orientation: 'portrait',
          start_url: '/',
          scope: '/',
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,ico,png,svg,mp3,woff,woff2}'],
          navigateFallback: '/index.html',
          navigateFallbackDenylist: [/^\/api\//, /^\/webhook\//, /^\/health$/],
          runtimeCaching: [
            {
              urlPattern: /\.(?:png|jpg|jpeg|svg|gif|webp|mp3|wav)$/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'pomodoro-media-cache',
                expiration: {
                  maxEntries: 60,
                  maxAgeSeconds: 60 * 60 * 24 * 30,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: true,
          type: 'module',
        },
      }),
    ],
    resolve: {
      alias: {
        '@': path.resolve(workspaceRoot, 'src'),
        '@tarojs/taro': path.resolve(workspaceRoot, 'src/services/taro-shim.js'),
        assets: path.resolve(workspaceRoot, 'src/assets'),
        components: path.resolve(workspaceRoot, 'src/components'),
        pages: path.resolve(workspaceRoot, 'src/pages'),
      },
    },
    build: {
      outDir: path.resolve(__dirname, 'dist'),
      emptyOutDir: true,
    },
    server: {
      port: 3002,
      host: '0.0.0.0',
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
      fs: {
        allow: [workspaceRoot],
      },
      // 独立 Mobile 纯前端在开发态透明将请求与 WebSocket 转发至「Web+后端」共用后端
      proxy: {
        '/api': {
          target: sharedBackendTarget,
          changeOrigin: true,
        },
        '/webhook': {
          target: sharedBackendTarget,
          changeOrigin: true,
        },
        '/health': {
          target: sharedBackendTarget,
          changeOrigin: true,
        },
        '/ws': {
          target: sharedBackendTarget,
          ws: true,
          changeOrigin: true,
        },
      },
    },
    preview: {
      port: 3002,
      host: '0.0.0.0',
    },
  };
});
