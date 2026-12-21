/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import MobilePage from '@/pages/mobile/index.jsx';
import '@/index.css';

// 注册 Mobile PWA Service Worker，支持离线缓存访问与后台自动更新
if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  registerSW({
    immediate: true,
    onOfflineReady() {
      window.dispatchEvent(new CustomEvent('pwa-offline-ready'));
    },
    onRegisterError(error) {
      console.warn('[PWA] Service Worker 注册异常:', error);
    },
  });
}

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(<MobilePage />);
}
