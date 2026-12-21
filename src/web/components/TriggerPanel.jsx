/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import { Send, Volume2, CheckCircle2, AlertCircle, RefreshCw, Lock } from 'lucide-react';
import Taro from '@tarojs/taro';
import { playRingSound } from '@/services/audio.js';
import { apiUrl } from '@/services/api.js';
import { createTradingViewPresets } from '@/utils/tradingview-logic.js';

const PAYLOAD_MODES = [
  { id: 'standard', label: '标准 JSON' },
  { id: 'tv-json', label: 'TradingView JSON' },
  { id: 'tv-text', label: 'TradingView 纯文本' },
];

/**
 * Webhook 可视化触发器与 TradingView 警报模拟面板
 * @param {object} props
 * @param {object | null} props.currentUser 当前登录用户
 * @param {() => void} [props.onOpenLogin] 打开登录弹窗
 * @param {() => void} [props.onOpenCheckout] 打开 Base USDC 开通弹窗
 * @param {() => void} [props.onSuccessTrigger] 触发成功回调
 */
export default function TriggerPanel({
  currentUser,
  onOpenLogin,
  onOpenCheckout,
  onSuccessTrigger,
}) {
  const initialPresets = createTradingViewPresets();

  const [payloadMode, setPayloadMode] = useState('standard');
  const [token, setToken] = useState(() => (currentUser?.isPaid ? currentUser?.webhookToken || '' : ''));
  const tokenEditedRef = useRef(false);

  const [triggerForm, setTriggerForm] = useState({
    eventId: `pc-evt-${Date.now().toString().slice(-6)}`,
    source: 'PC 调度控制台',
    message: 'PC 控制台手动推送：服务器运行平稳，注意定时休息',
    durationMs: 4000,
    sound: 'ring',
  });

  const [tvJsonText, setTvJsonText] = useState(initialPresets.json[0].payload);
  const [tvPlainText, setTvPlainText] = useState(initialPresets.text[0].payload);
  const [validationError, setValidationError] = useState('');
  const [triggerResult, setTriggerResult] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (tokenEditedRef.current) return;
    if (currentUser?.isPaid && currentUser?.webhookToken) {
      setToken(currentUser.webhookToken);
    } else {
      setToken('');
    }
  }, [currentUser]);

  const handleModeChange = (nextMode) => {
    setPayloadMode(nextMode);
    setValidationError('');
    setTriggerResult(null);
  };

  const handleApplyTvJsonPreset = (presetId) => {
    const fresh = createTradingViewPresets();
    const matched = fresh.json.find((item) => item.id === presetId);
    if (matched) {
      setTvJsonText(matched.payload);
      setValidationError('');
    }
  };

  const handleApplyTvTextPreset = (presetId) => {
    const fresh = createTradingViewPresets();
    const matched = fresh.text.find((item) => item.id === presetId);
    if (matched) {
      setTvPlainText(matched.payload);
      setValidationError('');
    }
  };

  const handleSendWebhook = async (e) => {
    if (e) e.preventDefault();
    setValidationError('');

    const activeToken = token.trim();
    let endpoint = apiUrl('/webhook/ring');
    let headers = { 'Content-Type': 'application/json' };
    let body = '';

    if (payloadMode === 'standard') {
      if (!triggerForm.message.trim()) {
        setValidationError('请输入响铃提醒文案');
        return;
      }
      if (activeToken) {
        headers['X-Webhook-Token'] = activeToken;
      }
      body = JSON.stringify({
        eventId: triggerForm.eventId.trim() || `evt-${Date.now()}`,
        source: triggerForm.source.trim() || 'PC 控制台',
        message: triggerForm.message.trim(),
        durationMs: Number(triggerForm.durationMs) || 4000,
        sound: triggerForm.sound || 'ring',
      });
    } else if (payloadMode === 'tv-json') {
      let parsed;
      try {
        parsed = JSON.parse(tvJsonText);
      } catch {
        setValidationError('JSON 格式无效，请检查引号、逗号或括号');
        return;
      }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        setValidationError('TradingView JSON 警报必须是 JSON 对象');
        return;
      }
      // 模拟 TradingView 真实行为：不发送自定义请求头，通过 body.token 鉴权
      const hasBodyToken =
        Object.prototype.hasOwnProperty.call(parsed, 'token') ||
        Object.prototype.hasOwnProperty.call(parsed, 'secret') ||
        Object.prototype.hasOwnProperty.call(parsed, 'passphrase') ||
        Object.prototype.hasOwnProperty.call(parsed, 'webhookToken');
      const outgoing = hasBodyToken || !activeToken ? parsed : { token: activeToken, ...parsed };
      endpoint = apiUrl('/webhook/tradingview');
      body = JSON.stringify(outgoing);
    } else {
      if (!tvPlainText.trim()) {
        setValidationError('请输入纯文本警报内容');
        return;
      }
      // 模拟 TradingView 纯文本警报：text/plain + URL ?token=，无自定义请求头
      const query = activeToken ? `?token=${encodeURIComponent(activeToken)}` : '';
      endpoint = `${apiUrl('/webhook/tradingview')}${query}`;
      headers = { 'Content-Type': 'text/plain; charset=utf-8' };
      body = tvPlainText.trim();
    }

    setIsSubmitting(true);
    setTriggerResult(null);

    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers,
        body,
      });

      const data = await res.json().catch(() => ({ error: `服务端返回非 JSON 响应 (${res.status})` }));
      setTriggerResult({
        status: res.status,
        ok: res.ok,
        data,
      });

      if (res.ok) {
        Taro.showToast({
          title: data.duplicate
            ? '命中幂等去重，未重复广播'
            : `成功广播给 ${data.clientsNotified ?? 0} 台设备`,
          icon: data.duplicate ? 'none' : 'success',
        });
        if (payloadMode === 'standard') {
          setTriggerForm((prev) => ({
            ...prev,
            eventId: `pc-evt-${Date.now().toString().slice(-6)}`,
          }));
        }
        if (onSuccessTrigger) onSuccessTrigger();
      } else {
        Taro.showToast({
          title: data.error || 'Webhook 响应错误',
          icon: 'none',
        });
      }
    } catch (err) {
      setTriggerResult({
        status: 500,
        ok: false,
        data: { error: err?.message || '网络请求失败' },
      });
      Taro.showToast({ title: '网络请求失败', icon: 'none' });
    } finally {
      setIsSubmitting(false);
    }
  };

  const testAudio = () => {
    playRingSound({
      soundType: triggerForm.sound || 'ring',
      durationMs: Number(triggerForm.durationMs) || 3000,
      volume: 1.0,
    });
    Taro.showToast({ title: '本地扬声器试听发声中', icon: 'none' });
  };

  const wireSummary =
    payloadMode === 'standard'
      ? 'POST /webhook/ring · application/json · 请求头 X-Webhook-Token'
      : payloadMode === 'tv-json'
        ? 'POST /webhook/tradingview · application/json · JSON body.token（无自定义请求头）'
        : 'POST /webhook/tradingview?token=... · text/plain（无自定义请求头）';

  const tokenHint =
    payloadMode === 'standard'
      ? '通过 X-Webhook-Token 请求头发送'
      : payloadMode === 'tv-json'
        ? '发送时自动写入 JSON 的 token 字段（若正文已含 token 则保留正文）'
        : '发送时自动附加为 URL ?token= 参数';

  const presetList = createTradingViewPresets();

  if (!currentUser || !currentUser.isPaid) {
    return (
      <div className="bg-white rounded-2xl border border-gray-200/80 p-8 max-w-2xl mx-auto text-center space-y-4">
        <div className="w-12 h-12 rounded-xl bg-red-50 text-[#C83E2F] mx-auto flex items-center justify-center">
          <Lock className="w-6 h-6" />
        </div>
        <div className="space-y-1.5">
          <h2 className="text-base font-bold text-gray-900">
            Webhook 功能仅限付费会员使用
          </h2>
          <p className="text-xs text-gray-500 max-w-md mx-auto leading-relaxed">
            {!currentUser
              ? '请先登录您的账户，并使用 Base 主网 USDC.transfer 开通会员套餐，即可解锁实时 Webhook 触发、TradingView 警报推送与个人专属凭证。'
              : `当前账号（${currentUser.username}）处于${currentUser.subscriptionSummary?.status === 'expired' ? '会员已过期' : '免费版'}状态，暂无法使用 Webhook 触发及接收服务。`}
          </p>
        </div>

        <div className="flex items-center justify-center gap-3 flex-wrap pt-2">
          {!currentUser ? (
            <button
              type="button"
              onClick={onOpenLogin}
              className="px-5 py-2.5 rounded-xl bg-[#C83E2F] hover:bg-[#AE3427] text-white text-xs font-semibold transition cursor-pointer whitespace-nowrap"
            >
              登录账号
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenCheckout}
              className="px-5 py-2.5 rounded-xl bg-[#C83E2F] hover:bg-[#AE3427] text-white text-xs font-semibold transition cursor-pointer whitespace-nowrap"
            >
              通过 Base 主网 USDC 开通
            </button>
          )}

          <button
            type="button"
            onClick={testAudio}
            className="px-4 py-2.5 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-semibold transition cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Volume2 className="w-4 h-4" />
            <span>本地响铃试听</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-white rounded-2xl border border-gray-200/80 p-6 sm:p-7">
      <div className="flex items-center justify-between flex-wrap gap-4 pb-5 border-b border-gray-100">
        <div>
          <h2 className="text-base font-bold text-gray-900 flex items-center gap-2">
            <Send className="w-4 h-4 text-[#E74C3C] shrink-0" />
            <span>Webhook 远程推送模拟触发器</span>
          </h2>
          <p className="text-xs text-gray-500 mt-1">
            在线构造真实 HTTP POST 请求，验证标准 Webhook 与 TradingView 警报接收效果
          </p>
        </div>

        <div
          role="tablist"
          aria-label="选择请求格式"
          className="flex items-center gap-1 bg-gray-100 p-1 rounded-xl overflow-x-auto max-w-full"
        >
          {PAYLOAD_MODES.map((mode) => (
            <button
              key={mode.id}
              type="button"
              role="tab"
              aria-selected={payloadMode === mode.id}
              onClick={() => handleModeChange(mode.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0 ${
                payloadMode === mode.id
                  ? 'bg-white text-gray-900 shadow-2xs'
                  : 'text-gray-600 hover:text-gray-900'
              }`}
            >
              {mode.label}
            </button>
          ))}
        </div>
      </div>

      <form onSubmit={handleSendWebhook} className="space-y-5 mt-5" noValidate>
        {payloadMode === 'standard' && (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="webhook-event-id" className="block text-xs font-semibold text-gray-700 mb-1.5">
                  事件唯一 ID (eventId)
                </label>
                <div className="flex gap-2">
                  <input
                    id="webhook-event-id"
                    type="text"
                    value={triggerForm.eventId}
                    onChange={(e) => setTriggerForm({ ...triggerForm, eventId: e.target.value })}
                    className="flex-1 px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs font-mono text-gray-800 focus:outline-hidden focus:border-[#E74C3C]"
                    placeholder="自动去重键值"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setTriggerForm({
                        ...triggerForm,
                        eventId: `pc-evt-${Date.now().toString().slice(-6)}`,
                      })
                    }
                    className="px-3 py-2 rounded-xl bg-gray-100 hover:bg-gray-200 text-xs font-medium text-gray-700 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    刷新 ID
                  </button>
                </div>
              </div>

              <div>
                <label htmlFor="webhook-source" className="block text-xs font-semibold text-gray-700 mb-1.5">
                  触发来源 (source)
                </label>
                <input
                  id="webhook-source"
                  type="text"
                  value={triggerForm.source}
                  onChange={(e) => setTriggerForm({ ...triggerForm, source: e.target.value })}
                  className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs text-gray-800 focus:outline-hidden focus:border-[#E74C3C]"
                  placeholder="例如: GitHub Actions / 监控系统"
                />
              </div>
            </div>

            <div>
              <label htmlFor="webhook-message" className="block text-xs font-semibold text-gray-700 mb-1.5">
                响铃提醒文案 (message)
              </label>
              <textarea
                id="webhook-message"
                value={triggerForm.message}
                onChange={(e) => setTriggerForm({ ...triggerForm, message: e.target.value })}
                rows={3}
                className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs text-gray-800 focus:outline-hidden focus:border-[#E74C3C] leading-relaxed resize-y"
                placeholder="输入需要广播给在线设备的提醒内容"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="webhook-duration" className="block text-xs font-semibold text-gray-700 mb-1.5">
                  响铃持续时间 (durationMs)
                </label>
                <select
                  id="webhook-duration"
                  value={triggerForm.durationMs}
                  onChange={(e) =>
                    setTriggerForm({ ...triggerForm, durationMs: Number(e.target.value) })
                  }
                  className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs text-gray-800 focus:outline-hidden focus:border-[#E74C3C]"
                >
                  <option value={2000}>2 秒（轻量提醒）</option>
                  <option value={3000}>3 秒（标准）</option>
                  <option value={4000}>4 秒（推荐）</option>
                  <option value={6000}>6 秒（紧急提示）</option>
                  <option value={10000}>10 秒（强力呼叫）</option>
                </select>
              </div>

              <div>
                <label htmlFor="webhook-sound" className="block text-xs font-semibold text-gray-700 mb-1.5">
                  提示音效 (sound)
                </label>
                <select
                  id="webhook-sound"
                  value={triggerForm.sound}
                  onChange={(e) => setTriggerForm({ ...triggerForm, sound: e.target.value })}
                  className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs text-gray-800 focus:outline-hidden focus:border-[#E74C3C]"
                >
                  <option value="ring">经典响铃（高穿透急促声）</option>
                  <option value="focus-end">专注完成（沉稳柔和铃）</option>
                  <option value="break-end">休息结束（清脆提示音）</option>
                </select>
              </div>
            </div>
          </>
        )}

        {payloadMode === 'tv-json' && (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <label htmlFor="tv-json-payload" className="text-xs font-semibold text-gray-700">
                TradingView JSON 警报正文
              </label>
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-xs text-gray-500">快速填充：</span>
                {presetList.json.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handleApplyTvJsonPreset(preset.id)}
                    className="px-2.5 py-1 rounded-lg bg-gray-100 hover:bg-gray-200 text-xs font-medium text-gray-700 transition cursor-pointer whitespace-nowrap shrink-0"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>
            <textarea
              id="tv-json-payload"
              value={tvJsonText}
              onChange={(e) => setTvJsonText(e.target.value)}
              rows={15}
              spellCheck={false}
              className="w-full px-3.5 py-3 bg-gray-950 border border-gray-800 rounded-xl text-xs font-mono text-gray-100 focus:outline-hidden focus:border-[#E74C3C] leading-relaxed resize-y"
            />
          </div>
        )}

        {payloadMode === 'tv-text' && (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <label htmlFor="tv-text-payload" className="text-xs font-semibold text-gray-700">
                TradingView 纯文本警报正文
              </label>
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-xs text-gray-500">快速填充：</span>
                {presetList.text.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handleApplyTvTextPreset(preset.id)}
                    className="px-2.5 py-1 rounded-lg bg-gray-100 hover:bg-gray-200 text-xs font-medium text-gray-700 transition cursor-pointer whitespace-nowrap shrink-0"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>
            <textarea
              id="tv-text-payload"
              value={tvPlainText}
              onChange={(e) => setTvPlainText(e.target.value)}
              rows={4}
              className="w-full px-3.5 py-3 bg-gray-50 border border-gray-200 rounded-xl text-xs font-mono text-gray-900 focus:outline-hidden focus:border-[#E74C3C] leading-relaxed resize-y"
              placeholder="例如: BINANCE:BTCUSDT Crossing 96500"
            />
          </div>
        )}

        {/* 共享凭证输入 */}
        <div>
          <label htmlFor="webhook-token" className="block text-xs font-semibold text-gray-700 mb-1.5">
            Webhook 凭证 (Token)
          </label>
          <input
            id="webhook-token"
            type="text"
            value={token}
            onChange={(e) => {
              tokenEditedRef.current = true;
              setToken(e.target.value);
            }}
            className="w-full sm:max-w-md px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs font-mono text-gray-800 focus:outline-hidden focus:border-[#E74C3C]"
            placeholder="请输入服务端生效的 WEBHOOK_TOKEN"
          />
          <p className="text-xs text-gray-500 mt-1">{tokenHint}</p>
        </div>

        {validationError && (
          <div role="alert" className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3.5 py-2.5">
            {validationError}
          </div>
        )}

        <div className="pt-2 space-y-2.5">
          <div className="text-xs font-mono text-gray-500 truncate" title={wireSummary}>
            {wireSummary}
          </div>

          <div className="flex items-center gap-3 flex-wrap">
            <button
              type="submit"
              disabled={isSubmitting}
              className="flex-1 min-w-[200px] py-2.5 px-5 rounded-xl bg-[#E74C3C] hover:bg-[#C0392B] text-white font-semibold text-xs sm:text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              {isSubmitting ? (
                <RefreshCw className="w-4 h-4 animate-spin" />
              ) : (
                <Send className="w-4 h-4" />
              )}
              <span>
                {isSubmitting
                  ? '正在发送请求...'
                  : payloadMode === 'standard'
                    ? '立即发送 Webhook 触发响铃'
                    : '立即发送 TradingView 警报'}
              </span>
            </button>

            <button
              type="button"
              onClick={testAudio}
              className="py-2.5 px-4 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 font-semibold text-xs sm:text-sm flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
            >
              <Volume2 className="w-4 h-4" />
              <span>本地试听</span>
            </button>
          </div>
        </div>
      </form>

      {triggerResult && (
        <div
          className={`mt-6 p-4 rounded-xl border text-xs font-mono ${
            triggerResult.ok
              ? 'bg-emerald-50/70 border-emerald-200 text-emerald-950'
              : 'bg-rose-50/70 border-rose-200 text-rose-950'
          }`}
        >
          <div className="flex items-center gap-2 font-semibold mb-2">
            {triggerResult.ok ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span className="tabular-nums">
              HTTP 状态码: {triggerResult.status} {triggerResult.ok ? '(成功)' : '(失败)'}
            </span>
          </div>
          <pre className="p-3 bg-white rounded-lg border border-gray-200 overflow-x-auto text-[11px] leading-relaxed">
            {JSON.stringify(triggerResult.data, null, 2)}
          </pre>
        </div>
      )}
    </div>
  );
}
