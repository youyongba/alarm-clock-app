/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { Bell, RefreshCw } from 'lucide-react';
import { triggerAdminTestWebhook } from '@/services/admin.js';
import { formatDurationSeconds } from '@/utils/admin-logic.js';

/**
 * 后台系统概览面板
 * @param {object} props
 * @param {object | null} props.overview
 * @param {boolean} props.loading
 * @param {() => void} props.onRefresh
 * @param {(section: string) => void} props.onNavigate
 */
export default function AdminOverviewPanel({ overview, loading, onRefresh, onNavigate }) {
  const [testing, setTesting] = useState(false);
  const [notice, setNotice] = useState('');

  const metrics = overview?.metrics || {
    totalUsers: 0,
    activeUsers: 0,
    disabledUsers: 0,
    paidUsers: 0,
    freeUsers: 0,
    revenueUsdc: '0',
    paidOrdersCount: 0,
    pendingOrdersCount: 0,
    clientsOnline: 0,
    totalLogsCount: 0,
    dedupCacheCount: 0,
    adminSessionsCount: 1,
  };

  const recentLogs = overview?.recentLogs || [];
  const activeClients = overview?.activeClients || [];

  const handleQuickRing = async () => {
    setTesting(true);
    setNotice('');
    const res = await triggerAdminTestWebhook({
      message: '后台管理员发起的在线设备联动测试响铃',
      durationMs: 3000,
    });
    setTesting(false);
    setNotice(res.message || (res.ok ? '已下发测试响铃' : '下发失败'));
    onRefresh?.();
  };

  return (
    <div className="space-y-6">
      {/* 顶部标题与动作栏 */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900">系统运行概览</h2>
          <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
            服务运行时长 {formatDurationSeconds(overview?.uptimeSec || 0)} · 实时统计来自共用后端
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer whitespace-nowrap disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>刷新数据</span>
          </button>
          <button
            type="button"
            onClick={handleQuickRing}
            disabled={testing}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#E74C3C] hover:bg-[#C0392B] text-white text-xs font-semibold cursor-pointer whitespace-nowrap disabled:opacity-60"
          >
            <Bell className="w-3.5 h-3.5" />
            <span>{testing ? '下发中...' : '下发全端测试响铃'}</span>
          </button>
        </div>
      </div>

      {notice && (
        <div className="rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-xs text-slate-700">
          {notice}
        </div>
      )}

      {/* 4 栏核心统计指标（单层边框网格） */}
      <div className="grid grid-cols-2 lg:grid-cols-4 bg-white border border-slate-200 rounded-xl divide-y lg:divide-y-0 lg:divide-x divide-slate-200 overflow-hidden">
        <div className="p-5">
          <div className="text-xs font-medium text-slate-500">注册 / 付费用户</div>
          <div className="mt-2 text-2xl font-bold text-slate-900 font-mono tabular-nums">
            {metrics.totalUsers} <span className="text-sm font-semibold text-emerald-700">/ {metrics.paidUsers ?? 0} 付费</span>
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            正常 {metrics.activeUsers} · 免费 {metrics.freeUsers ?? 0}
          </div>
        </div>

        <div className="p-5">
          <div className="text-xs font-medium text-slate-500">Base 主网 USDC 营收</div>
          <div className="mt-2 text-2xl font-bold text-slate-900 font-mono tabular-nums">
            {metrics.revenueUsdc ?? '0'} <span className="text-sm font-semibold text-slate-500">USDC</span>
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            <button
              type="button"
              onClick={() => onNavigate('billing')}
              className="text-[#E74C3C] hover:underline font-medium cursor-pointer"
            >
              管理付费订单 ({metrics.pendingOrdersCount ?? 0} 笔待核验)
            </button>
          </div>
        </div>

        <div className="p-5">
          <div className="text-xs font-medium text-slate-500">在线 WebSocket 设备</div>
          <div className="mt-2 text-2xl font-bold text-slate-900 font-mono tabular-nums">
            {metrics.clientsOnline}
          </div>
          <div className="mt-1 text-xs text-emerald-700 font-medium">
            Port 3000 / 3001 实时接入
          </div>
        </div>

        <div className="p-5">
          <div className="text-xs font-medium text-slate-500">Webhook 审计记录</div>
          <div className="mt-2 text-2xl font-bold text-slate-900 font-mono tabular-nums">
            {metrics.totalLogsCount}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            去重缓存 {metrics.dedupCacheCount} · 会话 {metrics.adminSessionsCount}
          </div>
        </div>
      </div>

      {/* 双栏明细：最近在线设备 & 最近 Webhook 调用 */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">当前在线设备</h3>
            <button
              type="button"
              onClick={() => onNavigate('clients')}
              className="text-xs font-medium text-[#E74C3C] hover:underline cursor-pointer"
            >
              管理设备
            </button>
          </div>
          {activeClients.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              当前暂无在线 WebSocket 设备，打开 Web 控制台或 Mobile 客户端后将自动接入。
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="py-2.5 px-4 font-medium">平台 / 来源</th>
                    <th className="py-2.5 px-4 font-medium">IP</th>
                    <th className="py-2.5 px-4 font-medium text-right">在线时长</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {activeClients.map((client) => (
                    <tr key={client.id} className="hover:bg-slate-50/80">
                      <td className="py-2.5 px-4 font-medium text-slate-800">{client.platform}</td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-slate-600">{client.ip}</td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-right text-slate-600">
                        {formatDurationSeconds(client.onlineDurationSec)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">最近 Webhook 审计</h3>
            <button
              type="button"
              onClick={() => onNavigate('logs')}
              className="text-xs font-medium text-[#E74C3C] hover:underline cursor-pointer"
            >
              查看全部
            </button>
          </div>
          {recentLogs.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              暂无 Webhook 触发记录，可点击右上角“下发全端测试响铃”进行验证。
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="py-2.5 px-4 font-medium">来源与消息</th>
                    <th className="py-2.5 px-4 font-medium">状态</th>
                    <th className="py-2.5 px-4 font-medium text-right">触达数</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {recentLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-slate-50/80">
                      <td className="py-2.5 px-4">
                        <div className="font-medium text-slate-800 truncate max-w-[200px]">{log.message}</div>
                        <div className="text-[11px] text-slate-500 font-mono">
                          {log.source} · {log.eventId}
                        </div>
                      </td>
                      <td className="py-2.5 px-4">
                        <span
                          className={`text-xs font-medium ${
                            log.status === 'deduplicated'
                              ? 'text-amber-700'
                              : log.status === 'payment_required'
                                ? 'text-rose-700'
                                : 'text-emerald-700'
                          }`}
                        >
                          {log.status === 'deduplicated'
                            ? '已去重'
                            : log.status === 'payment_required'
                              ? '未付费拦截'
                              : '已广播'}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-right text-slate-700">
                        {log.clientsNotified ?? 0}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
