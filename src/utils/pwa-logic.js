/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * 判断当前是否运行于从桌面图标打开的全屏 / 独立应用模式
 * @param {object} [params]
 * @param {boolean} [params.matchMediaFullscreen] window.matchMedia('(display-mode: fullscreen)').matches
 * @param {boolean} [params.matchMediaStandalone] window.matchMedia('(display-mode: standalone)').matches
 * @param {boolean} [params.navigatorStandalone] iOS Safari navigator.standalone
 * @returns {{ isInstalled: boolean, isFullscreen: boolean, displayMode: 'fullscreen' | 'standalone' | 'browser' }}
 */
export function resolvePWADisplayMode({
  matchMediaFullscreen = false,
  matchMediaStandalone = false,
  navigatorStandalone = false,
} = {}) {
  if (matchMediaFullscreen) {
    return {
      isInstalled: true,
      isFullscreen: true,
      displayMode: 'fullscreen',
    };
  }
  if (matchMediaStandalone || navigatorStandalone) {
    return {
      isInstalled: true,
      isFullscreen: true,
      displayMode: 'standalone',
    };
  }
  return {
    isInstalled: false,
    isFullscreen: false,
    displayMode: 'browser',
  };
}

/**
 * 识别移动端平台安装指引类型
 * @param {string} [userAgent]
 * @returns {{ isIOS: boolean, isAndroid: boolean, platform: 'ios' | 'android' | 'desktop' }}
 */
export function detectInstallPlatform(userAgent = '') {
  const ua = String(userAgent).toLowerCase();
  const isIOS = /iphone|ipad|ipod/.test(ua);
  const isAndroid = /android/.test(ua);
  const platform = isIOS ? 'ios' : isAndroid ? 'android' : 'desktop';
  return { isIOS, isAndroid, platform };
}

/**
 * 判断是否应当展示开机启动画面
 * @param {object} [params]
 * @param {string} [params.search]
 * @param {boolean} [params.alreadyShown]
 * @returns {boolean}
 */
export function shouldShowBootSplash({ search = '', alreadyShown = false } = {}) {
  if (alreadyShown) return false;
  if (typeof search === 'string' && search.includes('noSplash=1')) {
    return false;
  }
  return true;
}

/**
 * Mobile PWA 核心 Manifest 规范（供 VitePWA 与单元测试共同校验）
 */
export const MOBILE_PWA_MANIFEST = {
  id: '/',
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
};
