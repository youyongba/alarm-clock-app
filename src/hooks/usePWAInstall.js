/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState, useCallback } from 'react';
import { resolvePWADisplayMode, detectInstallPlatform } from '@/utils/pwa-logic.js';

/**
 * PWA 安装状态、桌面创建图标（beforeinstallprompt）及全屏检测 Hook
 */
export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState(null);
  const [displayState, setDisplayState] = useState(() => {
    if (typeof window === 'undefined') {
      return { isInstalled: false, isFullscreen: false, displayMode: 'browser' };
    }
    return resolvePWADisplayMode({
      matchMediaFullscreen: window.matchMedia('(display-mode: fullscreen)').matches,
      matchMediaStandalone: window.matchMedia('(display-mode: standalone)').matches,
      navigatorStandalone: window.navigator.standalone === true,
    });
  });

  const [platformInfo] = useState(() => {
    if (typeof navigator === 'undefined') {
      return { isIOS: false, isAndroid: false, platform: 'desktop' };
    }
    return detectInstallPlatform(navigator.userAgent);
  });

  const [showInstallGuide, setShowInstallGuide] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;

    const updateMode = () => {
      setDisplayState(
        resolvePWADisplayMode({
          matchMediaFullscreen: window.matchMedia('(display-mode: fullscreen)').matches,
          matchMediaStandalone: window.matchMedia('(display-mode: standalone)').matches,
          navigatorStandalone: window.navigator.standalone === true,
        })
      );
    };

    const fullscreenMq = window.matchMedia('(display-mode: fullscreen)');
    const standaloneMq = window.matchMedia('(display-mode: standalone)');

    const handleBeforeInstallPrompt = (e) => {
      e.preventDefault();
      setDeferredPrompt(e);
    };

    const handleAppInstalled = () => {
      setDeferredPrompt(null);
      setShowInstallGuide(false);
      setDisplayState({
        isInstalled: true,
        isFullscreen: true,
        displayMode: 'fullscreen',
      });
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);
    fullscreenMq.addEventListener?.('change', updateMode);
    standaloneMq.addEventListener?.('change', updateMode);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
      fullscreenMq.removeEventListener?.('change', updateMode);
      standaloneMq.removeEventListener?.('change', updateMode);
    };
  }, []);

  const install = useCallback(async () => {
    if (!deferredPrompt) {
      setShowInstallGuide(true);
      return false;
    }
    try {
      await deferredPrompt.prompt();
      const { outcome } = await deferredPrompt.userChoice;
      if (outcome === 'accepted') {
        setDeferredPrompt(null);
        setDisplayState({
          isInstalled: true,
          isFullscreen: true,
          displayMode: 'fullscreen',
        });
        return true;
      }
    } catch (err) {
      console.warn('[PWA Install Error]:', err);
    }
    return false;
  }, [deferredPrompt]);

  return {
    isInstallable: !!deferredPrompt,
    isInstalled: displayState.isInstalled,
    isFullscreen: displayState.isFullscreen,
    displayMode: displayState.displayMode,
    isIOS: platformInfo.isIOS,
    isAndroid: platformInfo.isAndroid,
    platform: platformInfo.platform,
    showInstallGuide,
    openGuide: () => setShowInstallGuide(true),
    closeGuide: () => setShowInstallGuide(false),
    install,
  };
}
