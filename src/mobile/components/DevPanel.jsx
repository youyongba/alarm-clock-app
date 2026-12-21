/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import {
  Terminal,
  Globe,
  Bell,
  Copy,
  Check,
  ChevronDown,
  ChevronUp,
  Lock,
} from 'lucide-react';
import { getDisplayBackendBaseUrl } from '@/services/api.js';
import { subscribeAuth } from '@/services/auth.js';

/**
 * 移动端开发者与 WSS 连接调试面板
 * - 严禁硬编码全局共享 Token；仅当登录且处于付费有效期内时展示用户专属 webhookToken
 * @param {object} props
 * @param {string} props.customWsUrl 当前 WebSocket 地址
 * @param {(url: string) => void} props.onUpdateWsUrl 更新 WebSocket 地址
 */
export default function DevPanel({ customWsUrl, onUpdateWsUrl }) {
  const [showDevPanel, setShowDevPanel] = useState(false);
  const [copiedCurl, setCopiedCurl] = useState(false);
  const [copiedCloudCurl, setCopiedCloudCurl] = useState(false);
  const [localUrlInput, setLocalUrlInput] = useState(customWsUrl);
  const [currentUser, setCurrentUser] = useState(null);

  useEffect(() => {
    const unsubscribe = subscribeAuth((user) => {
      setCurrentUser(user);
    });
    return unsubscribe;
  }, []);

  const backendBaseUrl = getDisplayBackendBaseUrl();
  const isPaidUser = Boolean(currentUser?.isPaid && currentUser?.webhookToken);
  const tokenPlaceholder = isPaidUser ? currentUser.webhookToken : '<请先登录并开通付费会员获取专属Token>';

  const localCurlCommand = `curl -X POST ${backendBaseUrl}/webhook/ring \\
  -H "Content-Type: application/json" \\
  -H "X-Webhook-Token: ${tokenPlaceholder}" \\
  -d '{"eventId": "local-${Date.now().toString().slice(-4)}", "message": "测试响铃：构建成功！", "durationMs": 4000}'`;

  const cloudCurlCommand = `curl -X POST ${backendBaseUrl}/webhook/tradingview \\
  -H "Content-Type: application/json" \\
  -d '{"token": "${tokenPlaceholder}", "ticker": "BTCUSDT", "action": "buy", "message": "策略触发响铃"}'`;

  const copyLocalCurl = () => {
    if (!isPaidUser || !navigator.clipboard) return;
    navigator.clipboard.writeText(localCurlCommand);
    setCopiedCurl(true);
    setTimeout(() => setCopiedCurl(false), 2000);
  };

  const copyCloudCurl = () => {
    if (!isPaidUser || !navigator.clipboard) return;
    navigator.clipboard.writeText(cloudCurlCommand);
    setCopiedCloudCurl(true);
    setTimeout(() => setCopiedCloudCurl(false), 2000);
  };

  const handleUpdate = (e) => {
    e.preventDefault();
    if (onUpdateWsUrl) {
      onUpdateWsUrl(localUrlInput);
    }
  };

  return (
    <footer className="w-full max-w-md mx-auto mt-6">
      <div className="bg-white/80 backdrop-blur-md rounded-2xl p-4 shadow-sm border border-red-50 transition-all duration-300">
        <div
          onClick={() => setShowDevPanel(!showDevPanel)}
          className="flex items-center justify-between cursor-pointer select-none"
        >
          <div className="flex items-center gap-2 text-xs font-bold text-gray-800">
            <Terminal className="w-4 h-4 text-[#E74C3C]" />
            <span>WSS 连接配置与 Webhook 接口调试说明</span>
          </div>
          <button
            type="button"
            className="p-1 text-gray-500 hover:text-gray-800 transition"
            aria-label="展开或收起调试说明"
          >
            {showDevPanel ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>
        </div>

        {showDevPanel && (
          <div className="mt-4 pt-4 border-t border-red-50 text-xs text-gray-600 space-y-4">
            {/* 架构与付费鉴权说明 */}
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-slate-800 space-y-1.5">
              <div className="font-bold text-slate-900 flex items-center gap-1.5">
                {!isPaidUser && <Lock className="w-3.5 h-3.5 text-amber-600 shrink-0" />}
                <span>Webhook 仅对有效付费会员开放（Base 主网 USDC）</span>
              </div>
              <p className="text-[11px] text-slate-600 leading-relaxed">
                {isPaidUser
                  ? '您当前处于付费会员有效期内，下方命令已自动填入您的专属 X-Webhook-Token，可直接用于外部脚本或 TradingView Alert 调用。'
                  : '请前往底部「我的」标签页登录并在 Base 主网通过 USDC.transfer 开通会员，开通后即可获取专属 Token 并解锁全部 Webhook 接口。'}
              </p>
            </div>

            {/* TradingView Webhook 示例 */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <span className="font-semibold text-gray-700 flex items-center gap-1">
                  <Globe className="w-3.5 h-3.5 text-blue-600" />
                  TradingView 警报联动示例:
                </span>
                <button
                  type="button"
                  disabled={!isPaidUser}
                  onClick={copyCloudCurl}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-blue-50 hover:bg-blue-100 text-blue-700 text-[11px] font-medium transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap"
                >
                  {copiedCloudCurl ? (
                    <>
                      <Check className="w-3 h-3 text-emerald-600" />
                      已复制
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" />
                      {isPaidUser ? '复制命令' : '需开通付费'}
                    </>
                  )}
                </button>
              </div>
              <pre className="p-3 bg-gray-900 text-blue-300 rounded-xl font-mono text-[11px] overflow-x-auto whitespace-pre">
                {cloudCurlCommand}
              </pre>
            </div>

            {/* 通用 Webhook 触发命令 */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <span className="font-semibold text-gray-700 flex items-center gap-1">
                  <Bell className="w-3.5 h-3.5 text-[#E74C3C]" />
                  共用后端触发测试 ({backendBaseUrl}):
                </span>
                <button
                  type="button"
                  disabled={!isPaidUser}
                  onClick={copyLocalCurl}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-gray-100 hover:bg-gray-200 text-gray-700 text-[11px] font-medium transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap"
                >
                  {copiedCurl ? (
                    <>
                      <Check className="w-3 h-3 text-emerald-600" />
                      已复制
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" />
                      {isPaidUser ? '复制命令' : '需开通付费'}
                    </>
                  )}
                </button>
              </div>
              <pre className="p-3 bg-gray-900 text-gray-100 rounded-xl font-mono text-[11px] overflow-x-auto whitespace-pre">
                {localCurlCommand}
              </pre>
            </div>

            {/* WebSocket 服务端配置 */}
            <form onSubmit={handleUpdate} className="flex items-center gap-2 pt-1">
              <label htmlFor="ws-url-input" className="shrink-0 font-medium text-gray-700">
                当前 WS:
              </label>
              <input
                id="ws-url-input"
                type="text"
                value={localUrlInput}
                onChange={(e) => setLocalUrlInput(e.target.value)}
                className="flex-1 px-2.5 py-1.5 bg-gray-50 border border-gray-200 rounded-lg text-xs font-mono text-gray-800 focus:outline-hidden focus:border-[#E74C3C]"
              />
              <button
                type="submit"
                className="px-3 py-1.5 bg-[#E74C3C] text-white rounded-lg text-xs font-semibold hover:bg-[#C0392B] transition cursor-pointer whitespace-nowrap"
              >
                重连
              </button>
            </form>
          </div>
        )}
      </div>
    </footer>
  );
}
