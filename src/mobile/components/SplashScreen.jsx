/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState } from 'react';

/**
 * Mobile PWA 开机启动画面组件
 * - 首帧由 HTML 内联 #pwa-boot-splash 呈现零白屏启动，React 挂载后接管平滑淡出
 * - 支持全屏沉浸显示（含安全区适配），支持点击跳过或从个人中心重新预览
 *
 * @param {object} props
 * @param {boolean} props.visible 是否展示启动画面
 * @param {() => void} props.onFinish 启动动画完成或用户跳过回调
 * @param {number} [props.durationMs=850] 展示持续时长（毫秒）
 */
export default function SplashScreen({ visible, onFinish, durationMs = 850 }) {
  const [fadingOut, setFadingOut] = useState(false);
  const onFinishRef = useRef(onFinish);
  onFinishRef.current = onFinish;

  useEffect(() => {
    // React 接管渲染后立刻移除静态 HTML 兜底 splash，避免双层叠影
    if (typeof document !== 'undefined') {
      const staticBoot = document.getElementById('pwa-boot-splash');
      if (staticBoot) {
        staticBoot.remove();
      }
    }
  }, []);

  useEffect(() => {
    if (!visible) return undefined;
    setFadingOut(false);

    const fadeTimer = setTimeout(() => {
      setFadingOut(true);
    }, Math.max(250, durationMs - 260));

    const finishTimer = setTimeout(() => {
      if (onFinishRef.current) onFinishRef.current();
    }, durationMs);

    return () => {
      clearTimeout(fadeTimer);
      clearTimeout(finishTimer);
    };
  }, [visible, durationMs]);

  if (!visible) return null;

  return (
    <div
      id="react-pwa-splash"
      role="status"
      aria-label="应用启动中"
      onClick={() => {
        setFadingOut(true);
        setTimeout(() => onFinish?.(), 180);
      }}
      className={`fixed inset-0 z-[100] flex flex-col items-center justify-between px-6 py-12 select-none transition-opacity duration-300 cursor-pointer ${
        fadingOut ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
      style={{
        background: 'radial-gradient(circle at 50% 34%, #FFFFFF 0%, #FFF4EC 48%, #FFE8DF 100%)',
        paddingTop: 'max(48px, env(safe-area-inset-top))',
        paddingBottom: 'max(40px, env(safe-area-inset-bottom))',
      }}
    >
      {/* 顶部环境角标 */}
      <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/80 border border-red-100 shadow-2xs text-[11px] font-bold text-[#E74C3C]">
        <span className="w-1.5 h-1.5 rounded-full bg-[#E74C3C] animate-pulse" />
        <span>PWA 离线加速 · 全屏模式就绪</span>
      </div>

      {/* 居中品牌图标与主视觉 */}
      <div className="flex flex-col items-center text-center">
        <div className="relative">
          <div className="absolute -inset-4 rounded-[36px] bg-[#E74C3C]/15 blur-xl animate-pulse" />
          <div className="relative w-28 h-28 rounded-[28px] shadow-2xl shadow-red-500/25 overflow-hidden border-2 border-white">
            <img
              src="/pwa-192x192.png"
              alt="番茄响铃器图标"
              className="w-full h-full object-cover"
            />
          </div>
        </div>

        <h1 className="mt-6 text-2xl font-black tracking-tight text-gray-900">
          番茄响铃器
        </h1>
        <p className="mt-1.5 text-xs font-semibold text-[#E74C3C]/90 tracking-wide">
          专注番茄钟 · Webhook 极速响铃
        </p>

        {/* 加载进度胶囊 */}
        <div className="mt-7 w-40 h-1.5 rounded-full bg-red-100 overflow-hidden">
          <div
            className="h-full rounded-full bg-gradient-to-r from-[#FF6B5B] to-[#E74C3C] transition-all ease-out"
            style={{
              width: fadingOut ? '100%' : '82%',
              transitionDuration: `${Math.max(300, durationMs - 200)}ms`,
            }}
          />
        </div>
      </div>

      {/* 底部版权与轻触跳过提示 */}
      <div className="text-center space-y-1">
        <p className="text-[11px] font-medium text-gray-400">
          支持离线计时与桌面图标满屏启动 · 轻触屏幕立即进入
        </p>
      </div>
    </div>
  );
}
