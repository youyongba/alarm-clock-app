/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import Taro from '@tarojs/taro';
import { X, Eye, EyeOff, AlertCircle } from 'lucide-react';
import { loginWithPassword, fetchAuthPublicKey } from '@/services/auth.js';
import { validateLoginForm } from '@/utils/auth-logic.js';
import './index.scss';

/**
 * 账号登录弹窗（双端共用，纯 JavaScript）
 * 仅保留用户名 + 密码登录，密码通过 RSA-OAEP-256 公钥加密传输；
 * 未注册的用户名将在首次登录时由服务端自动注册。
 *
 * @param {object} props
 * @param {boolean} props.isOpen 是否展示弹窗
 * @param {() => void} props.onClose 关闭回调
 * @param {(user: object, meta?: { isNewUser: boolean }) => void} [props.onSuccess] 登录成功回调
 */
export default function AuthModal({ isOpen, onClose, onSuccess }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const usernameInputRef = useRef(null);

  // 打开弹窗时重置表单并静默预热服务端 RSA 公钥
  useEffect(() => {
    if (!isOpen) return;
    setUsername('');
    setPassword('');
    setShowPassword(false);
    setErrorMessage('');
    fetchAuthPublicKey();
    const frame = window.requestAnimationFrame(() => {
      usernameInputRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [isOpen]);

  // 支持按 Esc 关闭弹窗
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event) => {
      if (event.key === 'Escape' && !loading) {
        onClose?.();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, loading, onClose]);

  if (!isOpen) return null;

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (loading) return;

    setErrorMessage('');
    const check = validateLoginForm({ username, password });
    if (!check.valid) {
      setErrorMessage(check.message || '请检查用户名和密码');
      return;
    }

    setLoading(true);
    const res = await loginWithPassword({
      username: username.trim(),
      password,
    });
    setLoading(false);

    if (res.ok && res.user) {
      Taro.showToast({
        title: res.isNewUser ? '已自动注册并登录' : '登录成功',
        icon: 'success',
      });
      setPassword('');
      onSuccess?.(res.user, { isNewUser: Boolean(res.isNewUser) });
      onClose?.();
      return;
    }

    setErrorMessage(res.message || '登录失败，请重试');
  };

  return (
    <div
      className="auth-modal-overlay fixed inset-0 z-50 flex items-center justify-center p-4 bg-neutral-950/45"
      onClick={() => {
        if (!loading) onClose?.();
      }}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="auth-modal-title"
        className="auth-modal-card w-full max-w-[400px] bg-white border border-neutral-200 rounded-xl shadow-xl text-neutral-900"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 px-6 pt-6 pb-4">
          <div className="min-w-0">
            <h2
              id="auth-modal-title"
              className="text-xl font-semibold tracking-tight text-neutral-900"
            >
              登录
            </h2>
            <p className="mt-1 text-[13px] leading-5 text-neutral-500">
              未注册的用户名将在首次登录时自动创建账号
            </p>
          </div>

          <button
            type="button"
            onClick={() => onClose?.()}
            disabled={loading}
            aria-label="关闭登录窗口"
            className="-mt-1.5 -mr-2 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-neutral-400 transition-colors hover:bg-neutral-100 hover:text-neutral-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900/20 cursor-pointer disabled:opacity-50"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="px-6 pt-1 pb-6 space-y-4">
          {errorMessage && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-[13px] leading-5 text-red-700"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
              <span>{errorMessage}</span>
            </div>
          )}

          <div>
            <label
              htmlFor="auth-username"
              className="block text-[13px] font-medium text-neutral-700 mb-1.5"
            >
              用户名
            </label>
            <input
              ref={usernameInputRef}
              id="auth-username"
              name="username"
              type="text"
              value={username}
              onChange={(event) => {
                setUsername(event.target.value);
                if (errorMessage) setErrorMessage('');
              }}
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              maxLength={64}
              placeholder="输入用户名或邮箱"
              className="w-full h-11 rounded-lg border border-neutral-300 bg-white px-3 text-sm text-neutral-900 placeholder:text-neutral-400 transition-colors focus:border-neutral-900 focus:outline-none focus:ring-2 focus:ring-neutral-900/10"
            />
          </div>

          <div>
            <label
              htmlFor="auth-password"
              className="block text-[13px] font-medium text-neutral-700 mb-1.5"
            >
              密码
            </label>
            <div className="relative">
              <input
                id="auth-password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(event) => {
                  setPassword(event.target.value);
                  if (errorMessage) setErrorMessage('');
                }}
                autoComplete="current-password"
                maxLength={64}
                placeholder="至少 6 位字符"
                className="w-full h-11 rounded-lg border border-neutral-300 bg-white pl-3 pr-11 text-sm text-neutral-900 placeholder:text-neutral-400 transition-colors focus:border-neutral-900 focus:outline-none focus:ring-2 focus:ring-neutral-900/10"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? '隐藏密码' : '显示密码'}
                className="absolute right-1 top-1/2 -translate-y-1/2 flex h-9 w-9 items-center justify-center rounded-md text-neutral-400 transition-colors hover:text-neutral-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900/15 cursor-pointer"
              >
                {showPassword ? (
                  <EyeOff className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Eye className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="mt-1 flex h-11 w-full items-center justify-center rounded-lg bg-[#C83E2F] px-4 text-sm font-medium text-white transition-colors hover:bg-[#AE3427] active:bg-[#992C21] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C83E2F]/40 focus-visible:ring-offset-1 cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed whitespace-nowrap"
          >
            {loading ? '登录中...' : '登录'}
          </button>

          <p className="pt-0.5 text-center text-xs text-neutral-500">
            密码经 RSA 公钥加密传输
          </p>
        </form>
      </div>
    </div>
  );
}
