/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { Key, ShieldAlert, CheckCircle } from 'lucide-react';
import { changeAdminPassword } from '@/services/admin.js';
import { validateAdminSetupForm } from '@/utils/admin-logic.js';

/**
 * 后台安全设置与 admin 密码修改面板
 * @param {object} props
 * @param {object} props.admin
 */
export default function AdminSecurityPanel({ admin }) {
  const isEnvManaged = admin?.authSource === 'env';

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [status, setStatus] = useState({ type: '', message: '' });
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setStatus({ type: '', message: '' });

    if (!currentPassword) {
      setStatus({ type: 'error', message: '请输入当前管理员密码' });
      return;
    }

    const check = validateAdminSetupForm({
      password: newPassword,
      confirmPassword,
    });
    if (!check.valid) {
      setStatus({ type: 'error', message: check.message || '新密码格式不合法' });
      return;
    }

    setSaving(true);
    const res = await changeAdminPassword({ currentPassword, newPassword });
    setSaving(false);

    if (res.ok) {
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setStatus({ type: 'success', message: res.message || '管理员密码已更新' });
    } else {
      setStatus({ type: 'error', message: res.message || '修改密码失败' });
    }
  };

  return (
    <div className="space-y-6 max-w-2xl">
      <div>
        <h2 className="text-lg font-bold text-slate-900">安全与会话设置</h2>
        <p className="text-xs text-slate-500 mt-0.5">
          管理 admin 超级管理员凭据与服务端会话策略
        </p>
      </div>

      {/* 会话元数据 */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <h3 className="text-sm font-semibold text-slate-900">当前会话状态</h3>
        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <div>
            <dt className="text-slate-500">管理员账号</dt>
            <dd className="mt-1 font-mono font-semibold text-slate-900">{admin?.username || 'admin'}</dd>
          </div>
          <div>
            <dt className="text-slate-500">口令托管模式</dt>
            <dd className="mt-1 font-medium text-slate-900">
              {isEnvManaged ? '服务端环境变量 (ADMIN_PASSCODE)' : '服务端 scrypt 哈希口令'}
            </dd>
          </div>
          <div>
            <dt className="text-slate-500">本次登录时间</dt>
            <dd className="mt-1 font-mono tabular-nums text-slate-700">
              {admin?.loginAt ? new Date(admin.loginAt).toLocaleString('zh-CN', { hour12: false }) : '-'}
            </dd>
          </div>
          <div>
            <dt className="text-slate-500">令牌存储策略</dt>
            <dd className="mt-1 text-slate-700">仅页面内存 Bearer Token（不写入本地存储）</dd>
          </div>
        </dl>
      </section>

      {/* 修改密码 */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Key className="w-4 h-4 text-[#E74C3C]" />
          <h3 className="text-sm font-semibold text-slate-900">修改 admin 登录密码</h3>
        </div>

        {isEnvManaged ? (
          <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
            <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              当前已配置环境变量 <code className="font-mono font-semibold">ADMIN_PASSCODE</code>，其优先级高于本地初始化口令。如需修改密码，请在服务端环境或部署 Secrets 中更新。
            </span>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3.5">
            {status.message && (
              <div
                className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs ${
                  status.type === 'success'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                    : 'border-red-200 bg-red-50 text-red-700'
                }`}
              >
                {status.type === 'success' && <CheckCircle className="w-4 h-4 shrink-0" />}
                <span>{status.message}</span>
              </div>
            )}

            <div>
              <label htmlFor="sec-cur-pwd" className="block text-xs font-medium text-slate-700 mb-1">
                当前密码
              </label>
              <input
                id="sec-cur-pwd"
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                autoComplete="current-password"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-[#E74C3C]"
              />
            </div>

            <div>
              <label htmlFor="sec-new-pwd" className="block text-xs font-medium text-slate-700 mb-1">
                新密码（不少于 6 位）
              </label>
              <input
                id="sec-new-pwd"
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                autoComplete="new-password"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-[#E74C3C]"
              />
            </div>

            <div>
              <label htmlFor="sec-confirm-pwd" className="block text-xs font-medium text-slate-700 mb-1">
                确认新密码
              </label>
              <input
                id="sec-confirm-pwd"
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                autoComplete="new-password"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-[#E74C3C]"
              />
            </div>

            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-lg bg-[#E74C3C] hover:bg-[#C0392B] text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
            >
              {saving ? '保存中...' : '更新管理员密码'}
            </button>
          </form>
        )}
      </section>
    </div>
  );
}
