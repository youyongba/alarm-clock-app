/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { Eye, EyeOff, Lock, ShieldCheck, ArrowLeft, AlertCircle } from 'lucide-react';
import { setupAdminPassword, loginAdmin } from '@/services/admin.js';
import { validateAdminLoginForm, validateAdminSetupForm } from '@/utils/admin-logic.js';

/**
 * 后台管理登录与首次初始化视图
 * @param {object} props
 * @param {object | null} props.authStatus 服务端返回的配置状态
 * @param {boolean} props.isLoadingStatus 是否正在检查服务端状态
 * @param {() => void} props.onRefreshStatus 重新拉取初始化状态
 * @param {() => void} [props.onBackToWeb] 返回 PC 控制台
 */
export default function AdminLoginView({
  authStatus,
  isLoadingStatus,
  onRefreshStatus,
  onBackToWeb,
}) {
  const requiresSetup = Boolean(authStatus?.requiresSetup);

  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (requiresSetup) {
      const check = validateAdminSetupForm({ password, confirmPassword });
      if (!check.valid) {
        setError(check.message || '请检查密码输入');
        return;
      }

      setSubmitting(true);
      const res = await setupAdminPassword({
        username: 'admin',
        password,
        confirmPassword,
      });
      setSubmitting(false);

      if (!res.ok) {
        setError(res.message || '初始化管理员密码失败');
        if (res.status === 409) {
          onRefreshStatus?.();
        }
      }
      return;
    }

    const check = validateAdminLoginForm({ username, password });
    if (!check.valid) {
      setError(check.message || '请填写正确的管理员凭据');
      return;
    }

    setSubmitting(true);
    const res = await loginAdmin({ username: username.trim(), password });
    setSubmitting(false);

    if (!res.ok) {
      setError(res.message || '管理员登录失败');
      if (res.requiresSetup) {
        onRefreshStatus?.();
      }
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col justify-between px-4 py-8">
      {/* 顶部返回导航 */}
      <div className="max-w-5xl w-full mx-auto flex items-center justify-between">
        <div className="flex items-center gap-2.5 text-sm font-semibold text-slate-900">
          <span className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-[#E74C3C] text-white">
            <ShieldCheck className="w-4 h-4" />
          </span>
          <span>番茄响铃器 · 后台管理</span>
        </div>

        <button
          type="button"
          onClick={() => {
            if (onBackToWeb) onBackToWeb();
            else window.location.href = '/web';
          }}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-200/60 transition cursor-pointer whitespace-nowrap shrink-0"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>返回控制台</span>
        </button>
      </div>

      {/* 中央登录卡片 */}
      <main className="w-full max-w-md mx-auto my-8">
        <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 shadow-xs">
          <div className="mb-6">
            <p className="text-xs font-medium text-slate-500">
              {requiresSetup ? '首次启用配置 · 管理员初始化' : '管理员身份验证'}
            </p>
            <h1 className="mt-1.5 text-xl font-bold tracking-tight text-slate-900">
              {requiresSetup ? '设置 admin 初始密码' : '登录后台管理系统'}
            </h1>
            <p className="mt-1.5 text-xs text-slate-500 leading-relaxed">
              {requiresSetup
                ? '检测到服务尚未配置管理员口令。请为 admin 账号设定不少于 6 位的初始密码，设定后即自动锁定初始化入口。'
                : '请输入 admin 管理员账号密码，验证通过后进入用户、设备与审计管理后台。'}
            </p>
          </div>

          {isLoadingStatus ? (
            <div className="py-10 space-y-3" aria-busy="true">
              <div className="h-9 bg-slate-100 rounded-lg animate-pulse" />
              <div className="h-9 bg-slate-100 rounded-lg animate-pulse" />
              <div className="h-10 bg-slate-100 rounded-lg animate-pulse" />
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {error && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-700"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                  <span>{error}</span>
                </div>
              )}

              <div>
                <label htmlFor="admin-username" className="block text-xs font-medium text-slate-700 mb-1.5">
                  管理员账号
                </label>
                <input
                  id="admin-username"
                  type="text"
                  value={requiresSetup ? 'admin' : username}
                  readOnly={requiresSetup}
                  onChange={(e) => setUsername(e.target.value)}
                  autoComplete="username"
                  placeholder="admin"
                  className={`w-full rounded-lg border px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#E74C3C]/20 focus:border-[#E74C3C] ${
                    requiresSetup ? 'bg-slate-100 border-slate-200 text-slate-600' : 'bg-white border-slate-300'
                  }`}
                />
              </div>

              <div>
                <label htmlFor="admin-password" className="block text-xs font-medium text-slate-700 mb-1.5">
                  {requiresSetup ? '设置管理员密码' : '管理员密码'}
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="admin-password"
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete={requiresSetup ? 'new-password' : 'current-password'}
                    placeholder={requiresSetup ? '至少 6 位字符' : '请输入 admin 密码'}
                    className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-10 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#E74C3C]/20 focus:border-[#E74C3C]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? '隐藏密码' : '显示密码'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {requiresSetup && (
                <div>
                  <label htmlFor="admin-confirm-password" className="block text-xs font-medium text-slate-700 mb-1.5">
                    确认管理员密码
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="admin-confirm-password"
                      type={showPassword ? 'text' : 'password'}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      autoComplete="new-password"
                      placeholder="请再次输入密码"
                      className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#E74C3C]/20 focus:border-[#E74C3C]"
                    />
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 px-4 rounded-lg bg-[#E74C3C] hover:bg-[#C0392B] text-white text-sm font-semibold transition cursor-pointer disabled:opacity-60"
              >
                {submitting
                  ? requiresSetup
                    ? '正在初始化...'
                    : '正在验证...'
                  : requiresSetup
                  ? '保存密码并进入后台'
                  : '登录管理后台'}
              </button>
            </form>
          )}
        </div>
      </main>

      <footer className="max-w-5xl w-full mx-auto text-center text-xs text-slate-400">
        会话令牌仅保存在当前页面内存中 · 支持配置服务端环境变量 ADMIN_PASSCODE 托管口令
      </footer>
    </div>
  );
}
