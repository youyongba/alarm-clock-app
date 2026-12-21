/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import { WifiOff, CheckCircle2 } from 'lucide-react';
import { useOnlineStatus } from '@/hooks/useOnlineStatus.js';

/**
 * 离线状态提示横幅与 Service Worker 离线缓存就绪提示
 */
export default function OfflineBanner() {
  const { isOnline, offlineReady } = useOnlineStatus();
  const [showReadyToast, setShowReadyToast] = useState(false);

  useEffect(() => {
    const handleReadyEvent = () => {
      setShowReadyToast(true);
    };
    window.addEventListener('pwa-offline-ready', handleReadyEvent);
    return () => window.removeEventListener('pwa-offline-ready', handleReadyEvent);
  }, []);

  useEffect(() => {
    if (!showReadyToast) return undefined;
    const timer = setTimeout(() => setShowReadyToast(false), 3500);
    return () => clearTimeout(timer);
  }, [showReadyToast]);

  return (
    <>
      {!isOnline && (
        <div
          role="status"
          className="w-full max-w-md mx-auto mb-2 px-3 py-2 rounded-2xl bg-amber-500 text-white text-xs font-bold shadow-md flex items-center justify-center gap-2 animate-fade-in"
        >
          <WifiOff className="w-3.5 h-3.5 shrink-0" />
          <span>当前处于离线模式 — 本地番茄钟、闹钟、计数与音效缓存正常可用</span>
        </div>
      )}

      {isOnline && showReadyToast && offlineReady && (
        <div
          role="status"
          className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 px-3.5 py-2 rounded-full bg-gray-900/90 text-white text-[11px] font-bold shadow-lg backdrop-blur-md flex items-center gap-1.5 whitespace-nowrap"
        >
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <span>离线缓存已就绪，断网也可独立使用</span>
        </div>
      )}
    </>
  );
}
