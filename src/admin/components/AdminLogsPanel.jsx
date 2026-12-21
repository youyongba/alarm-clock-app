/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { Trash2, Search } from 'lucide-react';
import { clearAdminLogs } from '@/services/admin.js';
import { filterAdminLogs } from '@/utils/admin-logic.js';

/**
 * 后台 Webhook 审计日志面板
 * @param {object} props
 * @param {Array<object>} props.logs
 * @param {() => void} props.onRefresh
 */
export default function AdminLogsPanel({ logs = [], onRefresh }) {
  const [status, setStatus] = useState('all');
  const [query, setQuery] = useState('');
  const [clearing, setClearing] = useState(false);

  const filtered = filterAdminLogs(logs, { status, query });

  const handleClear = async () => {
    setClearing(true);
    await clearAdminLogs();
    setClearing(false);
    onRefresh?.();
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Webhook 审计日志</h2>
          <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
            共记录 {logs.length} 条事件 · 自动追踪幂等去重拦截与下发状态
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg">
            {[
              { id: 'all', label: '全部' },
              { id: 'broadcasted', label: '已广播' },
              { id: 'deduplicated', label: '已去重' },
              { id: 'payment_required', label: '未付费拦截' },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setStatus(item.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition cursor-pointer whitespace-nowrap ${
                  status === item.id
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索 eventId / 来源"
              aria-label="搜索审计日志"
              className="pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 bg-white text-slate-900 focus:outline-none focus:border-[#E74C3C] w-44"
            />
          </div>

          <button
            type="button"
            disabled={clearing || logs.length === 0}
            onClick={handleClear}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-red-50 hover:text-red-700 hover:border-red-200 text-xs font-medium text-slate-700 cursor-pointer whitespace-nowrap disabled:opacity-50"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>清空日志</span>
          </button>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            暂无匹配的 Webhook 审计日志
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="py-3 px-4 font-medium">时间</th>
                  <th className="py-3 px-4 font-medium">事件 ID</th>
                  <th className="py-3 px-4 font-medium">来源与内容</th>
                  <th className="py-3 px-4 font-medium">状态</th>
                  <th className="py-3 px-4 font-medium text-right">触达设备</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                      {new Date(log.timestamp).toLocaleTimeString('zh-CN', { hour12: false })}
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-700">{log.eventId}</td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900">{log.message}</div>
                      <div className="text-[11px] text-slate-500">
                        {log.source} · {log.clientIp || '127.0.0.1'}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`font-medium ${
                          log.status === 'deduplicated'
                            ? 'text-amber-700'
                            : log.status === 'payment_required'
                              ? 'text-rose-700'
                              : 'text-emerald-700'
                        }`}
                      >
                        {log.status === 'deduplicated'
                          ? '已幂等去重'
                          : log.status === 'payment_required'
                            ? '未付费拦截'
                            : '广播成功'}
                      </span>
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-right text-slate-700">
                      {log.clientsNotified ?? 0}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
