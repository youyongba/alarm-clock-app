/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { Download, Smartphone, Share, PlusSquare, Maximize2, X, CheckCircle2 } from 'lucide-react';

/**
 * PWA 桌面创建图标 & 满屏启动引导组件
 * - 已经以 fullscreen/standalone 桌面图标模式打开时自动隐藏顶栏安装入口（avoid clutter）
 * - 支持 Android/Chromium 一键弹出原生添加到桌面提示，以及 iOS Safari / 通用浏览器引导弹窗
 *
 * @param {object} props
 * @param {object} props.pwa usePWAInstall() 返回状态对象
 * @param {'compact' | 'card'} [props.variant='compact'] 展示样式（顶栏紧凑按钮 / 个人中心完整卡片）
 * @param {() => void} [props.onReplaySplash] 可选：重新预览开机启动画面
 */
export default function PWAInstallButton({ pwa, variant = 'compact', onReplaySplash }) {
  if (!pwa) return null;

  const {
    isInstallable,
    isInstalled,
    isIOS,
    install,
    showInstallGuide,
    openGuide,
    closeGuide,
  } = pwa;

  const handleTrigger = async () => {
    if (isInstallable) {
      await install();
    } else {
      openGuide();
    }
  };

  // 引导弹窗（供 iOS Safari 或原生安装事件未触发的浏览器使用）
  const renderGuideModal = () =>
    showInstallGuide ? (
      <div
        className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-xs p-4 animate-fade-in"
        onClick={closeGuide}
      >
        <div
          className="w-full max-w-sm rounded-3xl bg-white p-5 shadow-2xl border border-red-100 space-y-4 text-left"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <img
                src="/pwa-192x192.png"
                alt="番茄响铃器"
                className="w-12 h-12 rounded-2xl shadow-sm border border-red-100 shrink-0"
              />
              <div>
                <h3 className="text-base font-black text-gray-900">添加到手机桌面</h3>
                <p className="text-[11px] text-[#E74C3C] font-semibold">
                  桌面图标直达 · 开机画面 · 满屏沉浸体验
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={closeGuide}
              aria-label="关闭安装引导"
              className="w-8 h-8 rounded-full bg-gray-100 hover:bg-gray-200 flex items-center justify-center text-gray-500 cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {isIOS ? (
            <div className="space-y-2.5 text-xs text-gray-700 bg-[#FFF8F4] p-3.5 rounded-2xl border border-red-100">
              <div className="font-bold text-gray-900 flex items-center gap-1.5">
                <span>🍎 iPhone / iPad Safari 安装步骤：</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-5 h-5 rounded-full bg-[#E74C3C] text-white text-[11px] font-bold flex items-center justify-center shrink-0">
                  1
                </span>
                <span className="flex items-center gap-1 flex-wrap">
                  点击底部浏览器栏的 <Share className="w-3.5 h-3.5 text-blue-600 inline" />
                  <strong>「分享」</strong>按钮
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-5 h-5 rounded-full bg-[#E74C3C] text-white text-[11px] font-bold flex items-center justify-center shrink-0">
                  2
                </span>
                <span className="flex items-center gap-1 flex-wrap">
                  下滑选择 <PlusSquare className="w-3.5 h-3.5 text-gray-700 inline" />
                  <strong>「添加到主屏幕」</strong>并确认
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-5 h-5 rounded-full bg-emerald-600 text-white text-[11px] font-bold flex items-center justify-center shrink-0">
                  3
                </span>
                <span>从桌面点击「番茄响铃器」图标，即可以无地址栏满屏模式运行</span>
              </div>
            </div>
          ) : (
            <div className="space-y-2.5 text-xs text-gray-700 bg-[#FFF8F4] p-3.5 rounded-2xl border border-red-100">
              <div className="font-bold text-gray-900 flex items-center gap-1.5">
                <span>📱 安卓 / Chrome / Edge 添加桌面步骤：</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-5 h-5 rounded-full bg-[#E74C3C] text-white text-[11px] font-bold flex items-center justify-center shrink-0">
                  1
                </span>
                <span>
                  点击浏览器右上角菜单 <strong>⋮</strong>（或地址栏右侧安装图标）
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-5 h-5 rounded-full bg-[#E74C3C] text-white text-[11px] font-bold flex items-center justify-center shrink-0">
                  2
                </span>
                <span>
                  选择<strong>「安装应用」</strong>或<strong>「添加到主屏幕」</strong>
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-5 h-5 rounded-full bg-emerald-600 text-white text-[11px] font-bold flex items-center justify-center shrink-0">
                  3
                </span>
                <span>生成桌面图标后点开即展示开机画面并自动进入满屏模式（支持断网离线使用）</span>
              </div>
            </div>
          )}

          <div className="flex items-center gap-2">
            {onReplaySplash && (
              <button
                type="button"
                onClick={() => {
                  closeGuide();
                  onReplaySplash();
                }}
                className="flex-1 py-2.5 px-3 rounded-xl bg-red-50 hover:bg-red-100 text-[#E74C3C] text-xs font-bold transition cursor-pointer"
              >
                预览开机画面
              </button>
            )}
            <button
              type="button"
              onClick={closeGuide}
              className="flex-1 py-2.5 px-3 rounded-xl bg-gradient-to-r from-[#E74C3C] to-[#C0392B] text-white text-xs font-bold shadow-sm hover:brightness-105 transition cursor-pointer"
            >
              我知道了
            </button>
          </div>
        </div>
      </div>
    ) : null;

  // 个人中心完整信息卡片模式
  if (variant === 'card') {
    return (
      <>
        <div className="bg-white rounded-3xl p-4 shadow-xs border border-red-100 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="w-9 h-9 rounded-xl bg-red-50 border border-red-100 flex items-center justify-center shrink-0 overflow-hidden">
                <img src="/pwa-192x192.png" alt="应用图标" className="w-full h-full object-cover" />
              </div>
              <div>
                <h3 className="font-bold text-gray-800 text-xs flex items-center gap-1.5">
                  <span>桌面快捷图标与离线应用 (PWA)</span>
                </h3>
                <p className="text-[11px] text-gray-500">
                  {isInstalled
                    ? '当前已从桌面图标全屏启动，离线缓存已启用'
                    : '安装到手机桌面，点开呈现开机画面并进入全屏满屏模式'}
                </p>
              </div>
            </div>

            {isInstalled && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold shrink-0">
                <CheckCircle2 className="w-3 h-3" />
                满屏运行中
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {!isInstalled && (
              <button
                type="button"
                onClick={handleTrigger}
                className="flex-1 py-2.5 px-3 rounded-xl bg-gradient-to-r from-[#E74C3C] to-[#C0392B] text-white font-bold text-xs shadow-sm shadow-red-500/20 hover:brightness-105 active:scale-98 transition cursor-pointer flex items-center justify-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{isInstallable ? '一键创建桌面图标' : '添加到桌面（满屏打开）'}</span>
              </button>
            )}

            {onReplaySplash && (
              <button
                type="button"
                onClick={onReplaySplash}
                className="py-2.5 px-3 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold text-xs transition cursor-pointer flex items-center justify-center gap-1.5 shrink-0"
              >
                <Maximize2 className="w-3.5 h-3.5 text-[#E74C3C]" />
                <span>预览开机画面</span>
              </button>
            )}
          </div>
        </div>

        {renderGuideModal()}
      </>
    );
  }

  // 顶栏紧凑按钮模式：已全屏/独立安装运行则自动隐藏
  if (isInstalled) {
    return null;
  }

  return (
    <>
      <button
        type="button"
        onClick={handleTrigger}
        aria-label="添加到桌面"
        className="inline-flex items-center gap-1 px-1.5 py-1 sm:px-2.5 sm:py-1 rounded-full text-[11px] font-bold bg-white text-[#E74C3C] border border-red-200 hover:bg-red-50 shadow-2xs active:scale-95 transition cursor-pointer whitespace-nowrap shrink-0"
        title="创建桌面图标，点开直接全屏运行并支持离线访问"
      >
        <Smartphone className="w-3 h-3 shrink-0" />
        <span className="sm:hidden whitespace-nowrap">装桌面</span>
        <span className="hidden sm:inline whitespace-nowrap">添加到桌面</span>
      </button>

      {renderGuideModal()}
    </>
  );
}
