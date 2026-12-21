/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { Activity, RefreshCw, Unplug } from 'lucide-react';
import { pingAdminClients, disconnectAdminClient } from '@/services/admin.js';
import { formatDurationSeconds } from '@/utils/admin-logic.js';

/**
 * 后台在线 WebSocket 设备管理面板
 * @param {object} props
 * @param {Array<object>} props.clients
 * @param {boolean} props.loading
 * @param {() => void} props.onRefresh
 */
export default function AdminClientsPanel({ clients = [], loading, onRefresh }) {
  const [notice, setNotice] = useState('');
  const [busyId, setBusyId] = useState('');

  const handlePingAll = async () => {
    setNotice('');
    const res = await pingAdminClients();
    setNotice(res.message || '已发送心跳探测');
  };

  const handleDisconnect = async (clientId) => {
    setBusyId(clientId);
    setNotice('');
    const res = await disconnectAdminClient(clientId);
    setBusyId('');
    setNotice(res.message || '操作已完成');
    onRefresh?.();
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900">在线 WebSocket 设备</h2>
          <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
            当前在线 {clients.length} 台设备 · Web 控制台与独立 Mobile 端均挂载在同一核心服务下
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>刷新</span>
          </button>
          <button
            type="button"
            onClick={handlePingAll}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#E74C3C] hover:bg-[#C0392B] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            <Activity className="w-3.5 h-3.5" />
            <span>全量心跳探测</span>
          </button>
        </div>
      </div>

      {notice && (
        <div className="rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-xs text-slate-700">
          {notice}
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {clients.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            暂无活跃 WebSocket 连接
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="py-3 px-4 font-medium">客户端 ID</th>
                  <th className="py-3 px-4 font-medium">设备平台</th>
                  <th className="py-3 px-4 font-medium">来源 IP</th>
                  <th className="py-3 px-4 font-medium">节点端口</th>
                  <th className="py-3 px-4 font-medium text-right">在线时长</th>
                  <th className="py-3 px-4 font-medium text-right">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {clients.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-mono text-slate-800">{c.id}</td>
                    <td className="py-3 px-4 font-medium text-slate-900">{c.platform}</td>
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-600">{c.ip}</td>
                    <td className="py-3 px-4 font-mono text-slate-600">{c.server}</td>
                    <td className="py-3 px-4 font-mono tabular-nums text-right text-slate-700">
                      {formatDurationSeconds(c.onlineDurationSec)}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        disabled={busyId === c.id}
                        onClick={() => handleDisconnect(c.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 font-medium cursor-pointer whitespace-nowrap disabled:opacity-50"
                      >
                        <Unplug className="w-3 h-3" />
                        <span>断开</span>
                      </button>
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
