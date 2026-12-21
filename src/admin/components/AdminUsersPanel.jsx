/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { Search, KeyRound, Ban, CheckCircle } from 'lucide-react';
import { updateAdminUser, updateAdminUserSubscription } from '@/services/admin.js';
import { filterAdminUsers } from '@/utils/admin-logic.js';

/**
 * 后台用户账户管理面板
 * @param {object} props
 * @param {Array<object>} props.users
 * @param {boolean} props.loading
 * @param {() => void} props.onRefresh
 */
export default function AdminUsersPanel({ users = [], loading, onRefresh }) {
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [pendingUid, setPendingUid] = useState('');
  const [feedback, setFeedback] = useState('');

  const filteredUsers = filterAdminUsers(users, { query, status: statusFilter });

  const handleToggleDisable = async (user) => {
    setPendingUid(user.uid);
    setFeedback('');
    const res = await updateAdminUser(user.uid, { disabled: !user.disabled });
    setPendingUid('');
    const label = user.username || user.email;
    setFeedback(res.ok ? `已${user.disabled ? '启用' : '禁用'}账户 ${label}` : res.message || '操作失败');
    onRefresh?.();
  };

  const handleResetToken = async (user) => {
    setPendingUid(user.uid);
    setFeedback('');
    const res = await updateAdminUser(user.uid, { regenerateWebhookToken: true });
    setPendingUid('');
    const label = user.username || user.email;
    setFeedback(
      res.ok
        ? `已为 ${label} 重新签发 Webhook Token: ${res.user?.webhookToken}`
        : res.message || '重置失败'
    );
    onRefresh?.();
  };

  const handleGrant30Days = async (user) => {
    setPendingUid(user.uid);
    setFeedback('');
    const res = await updateAdminUserSubscription(user.uid, {
      action: 'grant',
      days: 30,
      note: '管理员在用户列表开通 30 天',
    });
    setPendingUid('');
    setFeedback(res.ok ? res.message : res.message || '开通失败');
    onRefresh?.();
  };

  const handleRevokePaid = async (user) => {
    setPendingUid(user.uid);
    setFeedback('');
    const res = await updateAdminUserSubscription(user.uid, {
      action: 'revoke',
      note: '管理员在用户列表撤销付费权益',
    });
    setPendingUid('');
    setFeedback(res.ok ? res.message : res.message || '撤销失败');
    onRefresh?.();
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900">用户账户管理</h2>
          <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
            共 {users.length} 个账号 · 禁用后该账号将无法登录 Web 控制台与 Mobile 端
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* 状态分段筛选 */}
          <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg">
            {[
              { id: 'all', label: '全部' },
              { id: 'paid', label: '已付费' },
              { id: 'free', label: '免费/过期' },
              { id: 'active', label: '正常' },
              { id: 'disabled', label: '已禁用' },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setStatusFilter(item.id)}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition cursor-pointer whitespace-nowrap ${
                  statusFilter === item.id
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          {/* 搜索框 */}
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索用户名 / 昵称 / UID"
              aria-label="搜索用户"
              className="pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 bg-white text-slate-900 focus:outline-none focus:border-[#E74C3C] w-52"
            />
          </div>
        </div>
      </div>

      {feedback && (
        <div className="rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-xs text-slate-700">
          {feedback}
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading && users.length === 0 ? (
          <div className="p-6 space-y-2.5">
            <div className="h-9 bg-slate-100 rounded animate-pulse" />
            <div className="h-9 bg-slate-100 rounded animate-pulse" />
          </div>
        ) : filteredUsers.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            没有匹配筛选条件的用户记录
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="py-3 px-4 font-medium">用户信息</th>
                  <th className="py-3 px-4 font-medium">会员权益</th>
                  <th className="py-3 px-4 font-medium">Webhook 令牌</th>
                  <th className="py-3 px-4 font-medium text-right">番茄 / 热量</th>
                  <th className="py-3 px-4 font-medium">账号状态</th>
                  <th className="py-3 px-4 font-medium text-right">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredUsers.map((user) => {
                  const busy = pendingUid === user.uid;
                  return (
                    <tr key={user.uid} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900">
                          {user.avatar || '🍅'} {user.nickname}
                        </div>
                        <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                          {user.username || user.email} · {user.uid}
                        </div>
                      </td>
                      <td className="py-3 px-4 tabular-nums">
                        {user.isPaid ? (
                          <div>
                            <div className="font-semibold text-emerald-700">
                              付费 · 剩余 {user.subscriptionSummary?.remainingDays || 0} 天
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {user.subscription?.planName || '会员'} · 至{' '}
                              {new Date(user.subscription.expiresAt).toLocaleDateString('zh-CN')}
                            </div>
                          </div>
                        ) : (
                          <span className="text-slate-500">
                            {user.subscriptionSummary?.status === 'expired' ? '已过期' : '免费版'}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-700">
                        {user.webhookToken}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                        {user.stats?.totalCompletedPomodoros ?? 0} 个 · {user.stats?.totalCaloriesKcal ?? 0} kcal
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`inline-flex items-center gap-1 font-medium whitespace-nowrap ${
                            user.disabled ? 'text-red-700' : 'text-emerald-700'
                          }`}
                        >
                          {user.disabled ? (
                            <>
                              <Ban className="w-3.5 h-3.5" />
                              <span>已禁用</span>
                            </>
                          ) : (
                            <>
                              <CheckCircle className="w-3.5 h-3.5" />
                              <span>正常</span>
                            </>
                          )}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleGrant30Days(user)}
                            className="px-2.5 py-1.5 rounded-md bg-slate-900 hover:bg-slate-800 text-white font-medium cursor-pointer whitespace-nowrap disabled:opacity-50"
                          >
                            开通30天
                          </button>
                          {user.isPaid && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleRevokePaid(user)}
                              className="px-2.5 py-1.5 rounded-md border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-800 font-medium cursor-pointer whitespace-nowrap disabled:opacity-50"
                            >
                              撤销付费
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleResetToken(user)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-medium cursor-pointer whitespace-nowrap disabled:opacity-50"
                          >
                            <KeyRound className="w-3 h-3" />
                            <span>重置令牌</span>
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleToggleDisable(user)}
                            className={`px-2.5 py-1.5 rounded-md font-medium cursor-pointer whitespace-nowrap disabled:opacity-50 ${
                              user.disabled
                                ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                                : 'border border-red-200 bg-red-50 hover:bg-red-100 text-red-700'
                            }`}
                          >
                            {user.disabled ? '恢复启用' : '禁用账户'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
