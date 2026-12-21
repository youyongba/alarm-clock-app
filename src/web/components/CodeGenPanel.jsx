/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { Code2, Copy, Check, Lock } from 'lucide-react';
import Taro from '@tarojs/taro';
import { getDisplayBackendBaseUrl } from '@/services/api.js';
import {
  buildTradingViewWebhookUrl,
  buildTradingViewJsonTemplate,
  buildTradingViewTextTemplate,
  isLocalOrInsecureWebhookUrl,
} from '@/utils/tradingview-logic.js';

const LANG_TABS = [
  { id: 'tradingview', label: 'TradingView' },
  { id: 'curl', label: 'cURL' },
  { id: 'javascript', label: 'JavaScript / Node' },
  { id: 'python', label: 'Python' },
  { id: 'go', label: 'Go' },
];

/**
 * 外部系统 Webhook 对接代码与 TradingView 警报模板生成器
 * @param {object} props
 * @param {object | null} props.currentUser 当前登录用户
 * @param {() => void} [props.onOpenLogin] 打开登录弹窗
 * @param {() => void} [props.onOpenCheckout] 打开 Base USDC 开通弹窗
 */
export default function CodeGenPanel({ currentUser, onOpenLogin, onOpenCheckout }) {
  const [codeLang, setCodeLang] = useState('tradingview');
  const [tvAuthMode, setTvAuthMode] = useState('body');
  const [tvTemplateType, setTvTemplateType] = useState('indicator');
  const [copiedKey, setCopiedKey] = useState('');
  const [sampleEventId] = useState(() => `evt-${Date.now().toString().slice(-6)}`);

  const backendBaseUrl = getDisplayBackendBaseUrl();
  const token = currentUser?.isPaid ? currentUser?.webhookToken || '' : '';

  const tvWebhookUrl = buildTradingViewWebhookUrl(backendBaseUrl, {
    token,
    authMode: tvAuthMode,
  });
  const tvQueryWebhookUrl = buildTradingViewWebhookUrl(backendBaseUrl, {
    token,
    authMode: 'query',
  });
  const tvJsonTemplate = buildTradingViewJsonTemplate({
    token,
    includeToken: tvAuthMode === 'body',
    templateType: tvTemplateType,
  });
  const tvTextTemplate = buildTradingViewTextTemplate();
  const needsPublicHttps = isLocalOrInsecureWebhookUrl(backendBaseUrl);

  const codeSnippets = {
    curl: `curl -X POST ${backendBaseUrl}/webhook/ring \\
  -H "Content-Type: application/json" \\
  -H "X-Webhook-Token: ${token}" \\
  -d '{
    "eventId": "${sampleEventId}",
    "source": "外部系统监控",
    "message": "构建已完成，准备上线",
    "durationMs": 4000,
    "sound": "ring"
  }'`,
    javascript: `async function triggerTomatoRing() {
  const response = await fetch('${backendBaseUrl}/webhook/ring', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Webhook-Token': '${token}'
    },
    body: JSON.stringify({
      eventId: 'evt-' + Date.now(),
      source: 'Node.js 自动化脚本',
      message: '测试环境部署完毕，请验收',
      durationMs: 4000,
      sound: 'ring'
    })
  });
  const result = await response.json();
  console.log('响铃广播结果:', result);
}

triggerTomatoRing();`,
    python: `import requests
import time

url = "${backendBaseUrl}/webhook/ring"
headers = {
    "Content-Type": "application/json",
    "X-Webhook-Token": "${token}"
}
payload = {
    "eventId": f"py-evt-{int(time.time())}",
    "source": "Python 监控守护进程",
    "message": "任务运行完成，请及时查看",
    "durationMs": 5000,
    "sound": "focus-end"
}

response = requests.post(url, json=payload, headers=headers)
print("响铃响应:", response.status_code, response.json())`,
    go: `package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/http"
	"time"
)

func main() {
	url := "${backendBaseUrl}/webhook/ring"
	payload := map[string]interface{}{
		"eventId":    fmt.Sprintf("go-evt-%d", time.Now().Unix()),
		"source":     "Go Microservice",
		"message":    "系统健康检查告警，请及时排查",
		"durationMs": 4000,
		"sound":      "ring",
	}
	body, _ := json.Marshal(payload)
	req, _ := http.NewRequest("POST", url, bytes.NewBuffer(body))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Webhook-Token", "${token}")

	client := &http.Client{Timeout: 5 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		panic(err)
	}
	defer resp.Body.Close()
	fmt.Printf("Webhook 推送成功: %s\\n", resp.Status)
}`,
  };

  const handleCopy = async (key, text) => {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(text);
      }
      setCopiedKey(key);
      Taro.showToast({ title: '已复制到剪贴板', icon: 'success' });
      setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? '' : prev));
      }, 2000);
    } catch {
      Taro.showToast({ title: '复制失败，请手动选取', icon: 'none' });
    }
  };

  if (!currentUser || !currentUser.isPaid) {
    return (
      <div className="bg-white rounded-2xl border border-gray-200/80 p-8 max-w-2xl mx-auto text-center space-y-4">
        <div className="w-12 h-12 rounded-xl bg-red-50 text-[#C83E2F] mx-auto flex items-center justify-center">
          <Lock className="w-6 h-6" />
        </div>
        <div className="space-y-1.5">
          <h2 className="text-base font-bold text-gray-900">
            Webhook 对接文档与专属密钥仅限付费会员查看
          </h2>
          <p className="text-xs text-gray-500 max-w-md mx-auto leading-relaxed">
            {!currentUser
              ? '请先登录并完成 Base 主网 USDC.transfer 订阅，即可获取自动签名的 TradingView 警报模板与多语言接入代码。'
              : '开通付费会员后，此处将自动注入您的专属 Webhook Token 并开放 TradingView、cURL、Node.js、Python 与 Go 接入模板。'}
          </p>
        </div>
        <div className="pt-2">
          {!currentUser ? (
            <button
              type="button"
              onClick={onOpenLogin}
              className="px-5 py-2.5 rounded-xl bg-[#C83E2F] hover:bg-[#AE3427] text-white text-xs font-semibold transition cursor-pointer whitespace-nowrap"
            >
              立即登录账号
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenCheckout}
              className="px-5 py-2.5 rounded-xl bg-[#C83E2F] hover:bg-[#AE3427] text-white text-xs font-semibold transition cursor-pointer whitespace-nowrap"
            >
              通过 Base 主网 USDC 开通会员
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="bg-white rounded-2xl border border-gray-200/80 p-6 sm:p-7 space-y-6">
      <div className="border-b border-gray-100 pb-4 flex items-center justify-between flex-wrap gap-3">
        <div>
          <h2 className="text-base font-bold text-gray-900 flex items-center gap-2">
            <Code2 className="w-4 h-4 text-[#E74C3C] shrink-0" />
            <span>外部系统 Webhook 对接与模板</span>
          </h2>
          <p className="text-xs text-gray-500 mt-1">
            已自动填入当前服务地址与生效凭证，支持 TradingView 警报及标准 HTTP POST 调用
          </p>
        </div>

        <div
          role="tablist"
          aria-label="选择对接方式"
          className="flex items-center gap-1 bg-gray-100 p-1 rounded-xl overflow-x-auto max-w-full"
        >
          {LANG_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={codeLang === tab.id}
              onClick={() => setCodeLang(tab.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0 ${
                codeLang === tab.id
                  ? 'bg-white text-gray-900 shadow-2xs'
                  : 'text-gray-600 hover:text-gray-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {codeLang === 'tradingview' ? (
        <div className="space-y-6">
          {/* 1. Webhook URL 与鉴权方式 */}
          <div className="space-y-3">
            <div className="flex items-center justify-between flex-wrap gap-3">
              <div>
                <h3 className="text-sm font-semibold text-gray-900">1. Webhook URL 地址</h3>
                <p className="text-xs text-gray-500 mt-0.5">
                  TradingView 警报不支持自定义请求头，请通过 JSON 请求体或 URL 参数携带凭证
                </p>
              </div>

              <div
                role="group"
                aria-label="TradingView 凭证传递方式"
                className="flex items-center gap-1 bg-gray-100 p-1 rounded-lg"
              >
                <button
                  type="button"
                  aria-pressed={tvAuthMode === 'body'}
                  onClick={() => setTvAuthMode('body')}
                  className={`px-3 py-1 rounded-md text-xs font-medium transition cursor-pointer whitespace-nowrap shrink-0 ${
                    tvAuthMode === 'body'
                      ? 'bg-white text-gray-900 shadow-2xs'
                      : 'text-gray-600 hover:text-gray-900'
                  }`}
                >
                  JSON 请求体携带（推荐）
                </button>
                <button
                  type="button"
                  aria-pressed={tvAuthMode === 'query'}
                  onClick={() => setTvAuthMode('query')}
                  className={`px-3 py-1 rounded-md text-xs font-medium transition cursor-pointer whitespace-nowrap shrink-0 ${
                    tvAuthMode === 'query'
                      ? 'bg-white text-gray-900 shadow-2xs'
                      : 'text-gray-600 hover:text-gray-900'
                  }`}
                >
                  URL 参数 ?token=
                </button>
              </div>
            </div>

            <div className="flex items-center gap-2 bg-gray-950 text-gray-100 rounded-xl px-4 py-3 border border-gray-800">
              <span className="text-xs font-mono text-emerald-400 shrink-0">POST</span>
              <code className="text-xs font-mono text-gray-100 truncate flex-1 select-all">
                {tvWebhookUrl}
              </code>
              <button
                type="button"
                onClick={() => handleCopy('tv-url', tvWebhookUrl)}
                className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-medium transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
              >
                {copiedKey === 'tv-url' ? (
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>{copiedKey === 'tv-url' ? '已复制' : '复制地址'}</span>
              </button>
            </div>

            <p className="text-xs text-gray-500">
              {tvAuthMode === 'body'
                ? '凭证保存在 JSON body 中，服务端校验后自动剥离，不会写入访问日志或广播给客户端。'
                : '使用 URL 参数方式可直接兼容纯文本警报，请注意避免在反向代理访问日志中长期留存查询参数。'}
              {needsPublicHttps
                ? ' TradingView 服务器仅支持推送至公网可访问的 HTTPS（443 端口）地址，当前本地地址仅适合内网或本页测试。'
                : ''}
            </p>
          </div>

          {/* 2. JSON 与纯文本警报模板 */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 pt-2 border-t border-gray-100">
            <div className="lg:col-span-7 space-y-2.5">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <h3 className="text-sm font-semibold text-gray-900">2. JSON 警报消息模板</h3>
                <div
                  role="group"
                  aria-label="选择 JSON 模板类型"
                  className="flex items-center gap-1 bg-gray-100 p-0.5 rounded-lg"
                >
                  <button
                    type="button"
                    aria-pressed={tvTemplateType === 'indicator'}
                    onClick={() => setTvTemplateType('indicator')}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium transition cursor-pointer whitespace-nowrap shrink-0 ${
                      tvTemplateType === 'indicator'
                        ? 'bg-white text-gray-900 shadow-2xs'
                        : 'text-gray-600 hover:text-gray-900'
                    }`}
                  >
                    指标 / 价格警报
                  </button>
                  <button
                    type="button"
                    aria-pressed={tvTemplateType === 'strategy'}
                    onClick={() => setTvTemplateType('strategy')}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium transition cursor-pointer whitespace-nowrap shrink-0 ${
                      tvTemplateType === 'strategy'
                        ? 'bg-white text-gray-900 shadow-2xs'
                        : 'text-gray-600 hover:text-gray-900'
                    }`}
                  >
                    策略下单警报
                  </button>
                </div>
              </div>

              <div className="relative">
                <pre className="bg-gray-950 text-gray-100 p-4 pr-28 rounded-xl font-mono text-xs overflow-x-auto leading-relaxed border border-gray-800">
                  {tvJsonTemplate}
                </pre>
                <button
                  type="button"
                  onClick={() => handleCopy('tv-json', tvJsonTemplate)}
                  className="absolute top-3 right-3 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-medium transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                >
                  {copiedKey === 'tv-json' ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{copiedKey === 'tv-json' ? '已复制' : '复制模板'}</span>
                </button>
              </div>
              <p className="text-xs text-gray-500">
                包含 <code className="font-mono text-gray-700">{'{{timenow}}'}</code> 时服务端会自动按交易对、周期与时间生成幂等 ID，避免重复推送响铃；也可使用 <code className="font-mono text-gray-700">secret</code> 或 <code className="font-mono text-gray-700">passphrase</code> 字段名传递凭证。
              </p>
            </div>

            <div className="lg:col-span-5 flex flex-col space-y-5">
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-gray-900">纯文本警报模板</h3>
                  {tvAuthMode === 'body' && (
                    <button
                      type="button"
                      onClick={() => handleCopy('tv-query-url', tvQueryWebhookUrl)}
                      className="text-xs font-medium text-[#E74C3C] hover:underline cursor-pointer whitespace-nowrap shrink-0"
                    >
                      {copiedKey === 'tv-query-url' ? '已复制带 Token 地址' : '复制带 Token 地址'}
                    </button>
                  )}
                </div>

                <div className="relative">
                  <pre className="bg-gray-950 text-gray-100 p-4 pr-24 rounded-xl font-mono text-xs overflow-x-auto leading-relaxed border border-gray-800 whitespace-pre-wrap break-words">
                    {tvTextTemplate}
                  </pre>
                  <button
                    type="button"
                    onClick={() => handleCopy('tv-text', tvTextTemplate)}
                    className="absolute top-3 right-3 px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-medium transition flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    {copiedKey === 'tv-text' ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>{copiedKey === 'tv-text' ? '已复制' : '复制'}</span>
                  </button>
                </div>
                <p className="text-xs text-gray-500">
                  纯文本消息会以 <code className="font-mono text-gray-700">text/plain</code> 发送，需配合带 <code className="font-mono text-gray-700">?token=</code> 的 Webhook URL 使用。
                </p>
              </div>

              {/* 3. 配置步骤 */}
              <div className="space-y-2 pt-4 border-t border-gray-100">
                <h3 className="text-sm font-semibold text-gray-900">3. TradingView 配置步骤</h3>
                <ol className="space-y-1.5 text-xs text-gray-600 leading-relaxed list-decimal list-inside">
                  <li>在 TradingView 图表右上角点击「警报」并创建新警报条件。</li>
                  <li>打开「通知」标签，勾选「Webhook URL」并粘贴上方接收地址。</li>
                  <li>切回「设置」标签，将 JSON 或纯文本模板粘贴到「消息」框后保存即可。</li>
                </ol>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="relative">
          <pre className="bg-gray-950 text-gray-100 p-5 pr-32 rounded-xl font-mono text-xs overflow-x-auto leading-relaxed border border-gray-800">
            {codeSnippets[codeLang]}
          </pre>

          <button
            type="button"
            onClick={() => handleCopy(codeLang, codeSnippets[codeLang])}
            className="absolute top-4 right-4 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-medium transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
          >
            {copiedKey === codeLang ? (
              <Check className="w-3.5 h-3.5 text-emerald-400" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
            <span>{copiedKey === codeLang ? '已复制' : '复制代码'}</span>
          </button>
        </div>
      )}

      {/* 底部速查摘要（无嵌套卡片、无装饰圆点） */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 pt-5 border-t border-gray-100 text-xs">
        <div className="space-y-1">
          <div className="font-semibold text-gray-900">支持接口路径</div>
          <div className="font-mono text-[#C0392B]">
            POST /webhook/ring · /webhook/tradingview
          </div>
          <p className="text-gray-500">
            两个端点均兼容标准 JSON 与 TradingView 的 JSON / 纯文本警报
          </p>
        </div>

        <div className="space-y-1">
          <div className="font-semibold text-gray-900">凭证鉴权方式</div>
          <div className="font-mono text-gray-800 truncate" title={token}>
            X-Webhook-Token · body.token · ?token=
          </div>
          <p className="text-gray-500">
            校验后自动清除密钥字段，不写入响应与审计日志
          </p>
        </div>

        <div className="space-y-1">
          <div className="font-semibold text-gray-900">支持特性</div>
          <div className="font-medium text-gray-800">
            幂等去重 · 64KB 限额 · 多端广播
          </div>
          <p className="text-gray-500">
            保留最近 1000 条事件去重记录，实时推送至全部在线 Web 与移动端
          </p>
        </div>
      </div>
    </div>
  );
}
