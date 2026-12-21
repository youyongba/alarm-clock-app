/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useCallback } from 'react';
import {
  Sparkles,
  KeyRound,
  Copy,
  LogOut,
  Lock,
  RefreshCw,
  ExternalLink,
} from 'lucide-react';
import Taro from '@tarojs/taro';
import { updateProfile, clearAuthSession } from '@/services/auth.js';
import { fetchMyBilling } from '@/services/billing.js';
import { AVATAR_PRESETS } from '@/utils/auth-logic.js';
import { BASE_MAINNET } from '@/utils/billing-logic.js';

/**
 * Web / PC 我的账户与专属 Webhook 凭证面板
 * @param {object} props
 * @param {object | null} props.currentUser 当前登录用户
 * @param {(mode: string) => void} props.onOpenAuthMode 打开登录弹窗
 * @param {() => void} [props.onOpenCheckout] 打开 Base 主网 USDC 开通弹窗
 * @param {number} [props.completedPomodoros=0] 本地累计完成番茄
 * @param {number} [props.caloriesBurned=0] 本地累计消耗卡路里
 */
export default function WebProfilePanel({
  currentUser,
  onOpenAuthMode,
  onOpenCheckout,
  completedPomodoros = 0,
  caloriesBurned = 0,
}) {
  const [isEditingAvatar, setIsEditingAvatar] = useState(false);
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [isRotatingToken, setIsRotatingToken] = useState(false);
  const [orders, setOrders] = useState([]);
  const [loadingBilling, setLoadingBilling] = useState(false);

  const loadOrders = useCallback(async () => {
    if (!currentUser) {
      setOrders([]);
      return;
    }
    setLoadingBilling(true);
    const res = await fetchMyBilling();
    setLoadingBilling(false);
    if (res.ok && Array.isArray(res.orders)) {
      setOrders(res.orders);
    }
  }, [currentUser]);

  useEffect(() => {
    loadOrders();
  }, [loadOrders]);

  const handleSelectAvatar = async (preset) => {
    if (!currentUser || isSavingProfile) return;
    setIsSavingProfile(true);
    const res = await updateProfile({ avatar: preset.emoji });
    setIsSavingProfile(false);
    if (res.ok) {
      setIsEditingAvatar(false);
      Taro.showToast({ title: `已换上 [${preset.name}] 头像`, icon: 'success' });
    } else {
      Taro.showToast({ title: res.message || '更换头像失败', icon: 'none' });
    }
  };

  const handleCopyToken = () => {
    if (!currentUser?.isPaid || !currentUser?.webhookToken) return;
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(currentUser.webhookToken);
    }
    Taro.showToast({ title: '已复制专属 Token', icon: 'success' });
  };

  const handleRotateToken = async () => {
    if (!currentUser?.isPaid) return;
    setIsRotatingToken(true);
    const res = await updateProfile({ rotateWebhookToken: true });
    setIsRotatingToken(false);
    if (res.ok) {
      Taro.showToast({ title: '已重置专属 Webhook Token', icon: 'success' });
    } else {
      Taro.showToast({ title: res.message || '重置失败', icon: 'none' });
    }
  };

  if (!currentUser) {
    return (
      <div className="bg-white rounded-xl border border-neutral-200 p-8 flex flex-col items-center text-center max-w-md mx-auto">
        <h2 className="text-lg font-semibold text-neutral-900">登录控制台账号</h2>
        <p className="text-[13px] text-neutral-500 mt-2 mb-6 leading-5">
          Web 端与移动端共用同一用户名和密码。未注册账号在首次登录时自动创建。
        </p>

        <button
          type="button"
          onClick={() => onOpenAuthMode?.('login')}
          className="w-full h-11 rounded-lg bg-[#C83E2F] hover:bg-[#AE3427] text-white text-sm font-medium transition-colors cursor-pointer"
        >
          登录
        </button>
      </div>
    );
  }

  const isPaid = Boolean(currentUser.isPaid);
  const subSummary = currentUser.subscriptionSummary || {};
  const expiresLabel = subSummary.expiresAt
    ? new Date(subSummary.expiresAt).toLocaleString('zh-CN', { hour12: false })
    : '未开通';

  return (
    <div className="max-w-4xl mx-auto w-full space-y-6">
      <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-6">
        <div className="border-b border-slate-100 pb-4 flex items-center justify-between flex-wrap gap-4">
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => setIsEditingAvatar(!isEditingAvatar)}
              className="w-16 h-16 rounded-2xl bg-red-50 border border-red-200 flex items-center justify-center text-4xl hover:scale-105 transition cursor-pointer relative"
              title="点击更换头像"
            >
              <span>{currentUser.avatar || '🍅'}</span>
              <span className="absolute bottom-0 right-0 bg-[#C83E2F] text-white text-[10px] px-1.5 rounded-md font-semibold">
                换
              </span>
            </button>

            <div>
              <h2 className="text-lg font-bold text-slate-900">{currentUser.nickname}</h2>
              <div className="text-xs text-slate-500 mt-0.5 flex items-center gap-2 flex-wrap">
                <span>账号: {currentUser.username || currentUser.email}</span>
                <span aria-hidden="true">·</span>
                <span className={isPaid ? 'text-emerald-700 font-semibold' : 'text-amber-700 font-semibold'}>
                  {isPaid
                    ? `付费会员 · 剩余 ${
                        (subSummary.remainingHours || 0) > 0 && (subSummary.remainingHours || 0) <= 24
                          ? `${subSummary.remainingHours} 小时`
                          : `${subSummary.remainingDays || 0} 天`
                      }`
                    : subSummary.status === 'expired'
                      ? '会员已过期'
                      : '免费版'}
                </span>
              </div>
              <div className="text-[11px] text-slate-400 font-mono mt-0.5">
                UID: {currentUser.uid}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onOpenCheckout}
              className="px-4 py-2 rounded-lg bg-[#C83E2F] hover:bg-[#AE3427] text-white text-xs font-semibold transition cursor-pointer whitespace-nowrap"
            >
              {isPaid ? 'Base USDC 续费' : '开通付费会员 (Base USDC)'}
            </button>

            <button
              type="button"
              onClick={() => {
                clearAuthSession();
                Taro.showToast({ title: '已安全退出登录', icon: 'none' });
              }}
              className="px-3.5 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-medium transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              <span>退出登录</span>
            </button>
          </div>
        </div>

        {/* 头像更换面板 */}
        {isEditingAvatar && (
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
            <div className="text-xs font-semibold text-slate-700 mb-2">选择新头像:</div>
            <div className="grid grid-cols-4 sm:grid-cols-8 gap-2">
              {AVATAR_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => handleSelectAvatar(p)}
                  className={`p-2 rounded-xl border text-center transition flex flex-col items-center gap-1 cursor-pointer ${
                    currentUser.avatar === p.emoji
                      ? 'border-[#C83E2F] bg-red-50 ring-1 ring-[#C83E2F]'
                      : 'border-slate-200 hover:bg-white'
                  }`}
                >
                  <span className="text-2xl">{p.emoji}</span>
                  <span className="text-[10px] text-slate-600">{p.name}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* 会员订阅详情 */}
        <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="space-y-1 text-xs">
            <div className="font-semibold text-slate-900">
              当前订阅方案：{subSummary.planName || '免费版'}
            </div>
            <div className="text-slate-600 tabular-nums">
              {isPaid
                ? `Webhook 接收与 TradingView 警报已解锁 · 有效期至 ${expiresLabel}`
                : '免费用户仅可使用本地番茄钟与试听音效，需通过 Base 主网 USDC.transfer 开通后方可使用 Webhook 功能。'}
            </div>
          </div>

          <button
            type="button"
            onClick={onOpenCheckout}
            className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-900 text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
          >
            {isPaid ? '延长订阅天数' : '立即使用 Base USDC 开通'}
          </button>
        </div>

        {/* 与 APP 实时共享数据看板 */}
        <div>
          <h3 className="text-xs font-semibold text-slate-700 mb-3 flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-amber-500" />
            <span>PC 与 APP 实时同步数据</span>
          </h3>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
              <div className="text-xs text-slate-500">完成番茄</div>
              <div className="text-xl font-bold text-slate-900 font-mono tabular-nums mt-1">
                {(currentUser.stats?.totalCompletedPomodoros || 0) + completedPomodoros}
                <span className="text-xs font-normal text-slate-500 ml-0.5">个</span>
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
              <div className="text-xs text-slate-500">累计专注</div>
              <div className="text-xl font-bold text-slate-900 font-mono tabular-nums mt-1">
                {(currentUser.stats?.totalFocusMinutes || 0) + completedPomodoros * 25}
                <span className="text-xs font-normal text-slate-500 ml-0.5">分钟</span>
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
              <div className="text-xs text-slate-500">响铃触发</div>
              <div className="text-xl font-bold text-slate-900 font-mono tabular-nums mt-1">
                {currentUser.stats?.totalWebhookRings || 0}
                <span className="text-xs font-normal text-slate-500 ml-0.5">次</span>
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
              <div className="text-xs text-slate-500">骑行燃脂</div>
              <div className="text-xl font-bold text-slate-900 font-mono tabular-nums mt-1">
                {(currentUser.stats?.totalCaloriesKcal || 0) + caloriesBurned}
                <span className="text-xs font-normal text-slate-500 ml-0.5">卡</span>
              </div>
            </div>
          </div>
        </div>

        {/* 专属 Webhook Token 管理（仅付费会员可用） */}
        <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
              {isPaid ? (
                <KeyRound className="w-3.5 h-3.5 text-[#C83E2F]" />
              ) : (
                <Lock className="w-3.5 h-3.5 text-amber-600" />
              )}
              <span>当前账号的专属 Webhook Token</span>
            </span>
            <span className="text-[11px] text-slate-500">APP 与 PC 共用同一会员权限</span>
          </div>

          {isPaid ? (
            <div className="p-3 rounded-lg bg-white border border-slate-200 flex flex-wrap items-center justify-between gap-2 font-mono text-xs">
              <span className="font-semibold text-slate-900 select-all break-all">
                {currentUser.webhookToken}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleRotateToken}
                  disabled={isRotatingToken}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-700 font-sans font-medium text-xs transition cursor-pointer flex items-center gap-1 whitespace-nowrap"
                >
                  <RefreshCw className={`w-3 h-3 ${isRotatingToken ? 'animate-spin' : ''}`} />
                  <span>重置 Token</span>
                </button>
                <button
                  type="button"
                  onClick={handleCopyToken}
                  className="px-2.5 py-1.5 rounded-lg bg-red-50 hover:bg-red-100 text-[#C83E2F] font-sans font-semibold text-xs transition cursor-pointer flex items-center gap-1 whitespace-nowrap"
                >
                  <Copy className="w-3 h-3" />
                  <span>复制 Token</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="p-3 rounded-lg bg-white border border-slate-200 flex items-center justify-between gap-3 text-xs">
              <span className="text-slate-500">
                已锁定：通过 Base 主网 USDC.transfer 开通会员后即可解锁并查看您的专属 Webhook Token
              </span>
              <button
                type="button"
                onClick={onOpenCheckout}
                className="px-3 py-1.5 rounded-lg bg-[#C83E2F] hover:bg-[#AE3427] text-white font-semibold text-xs transition cursor-pointer whitespace-nowrap shrink-0"
              >
                立即开通
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Base 主网 USDC 支付订单记录 */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-slate-900">我的 Base 主网 USDC 支付记录</h3>
            <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
              共 {orders.length} 笔订单
            </p>
          </div>
          <button
            type="button"
            onClick={loadOrders}
            disabled={loadingBilling}
            className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer flex items-center gap-1"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingBilling ? 'animate-spin' : ''}`} />
            <span>刷新账单</span>
          </button>
        </div>

        {orders.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            暂无 Base 主网 USDC 订单记录
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="py-3 px-4 font-medium">订单编号</th>
                  <th className="py-3 px-4 font-medium">套餐</th>
                  <th className="py-3 px-4 font-medium text-right">应付 USDC</th>
                  <th className="py-3 px-4 font-medium">交易哈希 / 备注</th>
                  <th className="py-3 px-4 font-medium text-right">状态</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {orders.map((ord) => (
                  <tr key={ord.orderId} className="hover:bg-slate-50/60">
                    <td className="py-3 px-4 font-mono text-slate-700 whitespace-nowrap">
                      {ord.orderId}
                    </td>
                    <td className="py-3 px-4 text-slate-900 font-medium whitespace-nowrap">
                      {ord.planName} ({ord.durationLabel || `${ord.durationDays} 天`})
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-right text-slate-900 font-semibold whitespace-nowrap">
                      {ord.amountUsdc} USDC
                    </td>
                    <td className="py-3 px-4 text-slate-600 max-w-xs">
                      {ord.txHash ? (
                        <a
                          href={`${BASE_MAINNET.explorerUrl}/tx/${ord.txHash}`}
                          target="_blank"
                          rel="noreferrer"
                          className="font-mono text-slate-800 hover:text-[#C83E2F] inline-flex items-center gap-1 underline"
                        >
                          <span>{ord.txHash.slice(0, 12)}...{ord.txHash.slice(-8)}</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      ) : (
                        <span className="text-slate-400">{ord.verificationNote || '待支付'}</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right font-semibold whitespace-nowrap">
                      <span
                        className={
                          ord.status === 'paid'
                            ? 'text-emerald-700'
                            : ord.status === 'closed'
                              ? 'text-slate-500'
                              : 'text-amber-700'
                        }
                      >
                        {ord.status === 'paid'
                          ? '已到账生效'
                          : ord.status === 'closed'
                            ? '已关闭'
                            : '待核验'}
                      </span>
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
