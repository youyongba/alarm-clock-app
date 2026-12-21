/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import {
  RefreshCw,
  Search,
  CheckCircle2,
  XCircle,
  ExternalLink,
  Save,
  UserCheck,
} from 'lucide-react';
import {
  updateAdminBillingConfig,
  verifyAdminBillingOrder,
  updateAdminBillingOrder,
  updateAdminUserSubscription,
} from '@/services/admin.js';
import { BASE_MAINNET } from '@/utils/billing-logic.js';
import { filterAdminOrders } from '@/utils/admin-logic.js';

/**
 * 后台付费管理面板（Base 主网 USDC.transfer 收款、套餐配置、订单核验、手工调账）
 * @param {object} props
 * @param {object | null} props.billingOverview
 * @param {Array<object>} [props.users]
 * @param {boolean} props.loading
 * @param {() => void} props.onRefresh
 */
export default function AdminBillingPanel({
  billingOverview,
  users = [],
  loading = false,
  onRefresh,
}) {
  const stats = billingOverview?.stats || {
    revenueUsdc: '0',
    totalOrders: 0,
    paidOrdersCount: 0,
    pendingOrdersCount: 0,
    closedOrdersCount: 0,
    paidUsersCount: 0,
    expiredUsersCount: 0,
    freeUsersCount: 0,
  };

  const config = billingOverview?.config || {};
  const serverPlans = billingOverview?.plans || [];
  const orders = billingOverview?.orders || [];

  const [treasuryInput, setTreasuryInput] = useState(config.treasuryAddress || '');
  const [minConfInput, setMinConfInput] = useState(String(config.minConfirmations || 1));
  const [wcProjectIdInput, setWcProjectIdInput] = useState(config.walletConnectProjectId || '');
  const [planDrafts, setPlanDrafts] = useState([]);
  const [configDirty, setConfigDirty] = useState(false);

  const [statusFilter, setStatusFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [savingConfig, setSavingConfig] = useState(false);
  const [pendingOrderId, setPendingOrderId] = useState('');
  const [feedback, setFeedback] = useState(null);

  // 手动为用户开通/续期表单
  const [targetUid, setTargetUid] = useState('');
  const [grantDays, setGrantDays] = useState('30');
  const [grantNote, setGrantNote] = useState('');
  const [updatingGrant, setUpdatingGrant] = useState(false);

  useEffect(() => {
    if (!configDirty && billingOverview) {
      setTreasuryInput(billingOverview.config?.treasuryAddress || '');
      setMinConfInput(String(billingOverview.config?.minConfirmations || 1));
      setWcProjectIdInput(billingOverview.config?.walletConnectProjectId || '');
      setPlanDrafts(
        (billingOverview.plans || []).map((p) => ({
          id: p.id,
          name: p.name,
          priceUsdc: String(p.priceUsdc),
          durationDays: String(p.durationDays),
          description: p.description || '',
          enabled: Boolean(p.enabled),
        }))
      );
    }
  }, [billingOverview, configDirty]);

  useEffect(() => {
    if (!targetUid && users.length > 0) {
      setTargetUid(users[0].uid);
    }
  }, [users, targetUid]);

  const filteredOrders = filterAdminOrders(orders, {
    status: statusFilter,
    query: searchQuery,
  });

  const handlePlanChange = (planId, field, value) => {
    setConfigDirty(true);
    setPlanDrafts((prev) =>
      prev.map((item) => (item.id === planId ? { ...item, [field]: value } : item))
    );
  };

  const handleSaveConfig = async (e) => {
    e.preventDefault();
    setSavingConfig(true);
    setFeedback(null);
    const res = await updateAdminBillingConfig({
      treasuryAddress: treasuryInput.trim(),
      minConfirmations: Number(minConfInput) || 1,
      walletConnectProjectId: wcProjectIdInput.trim(),
      plans: planDrafts.map((p) => ({
        id: p.id,
        name: p.name,
        priceUsdc: String(p.priceUsdc).trim(),
        durationDays: Number(p.durationDays) || 1,
        description: p.description,
        enabled: Boolean(p.enabled),
      })),
    });
    setSavingConfig(false);

    if (res.ok) {
      setConfigDirty(false);
      setFeedback({ type: 'success', message: res.message || 'Base 主网收款与套餐配置已保存' });
      onRefresh?.();
    } else {
      setFeedback({ type: 'error', message: res.message || '保存付费配置失败' });
    }
  };

  const handleVerifyOrder = async (orderId) => {
    setPendingOrderId(orderId);
    setFeedback(null);
    const res = await verifyAdminBillingOrder(orderId);
    setPendingOrderId('');
    setFeedback({
      type: res.ok ? 'success' : 'error',
      message: res.message || (res.ok ? '链上核验通过并已开通会员' : '链上核验未通过'),
    });
    onRefresh?.();
  };

  const handleOrderAction = async (orderId, action) => {
    setPendingOrderId(orderId);
    setFeedback(null);
    const res = await updateAdminBillingOrder(orderId, {
      action,
      note: action === 'mark_paid' ? '管理员后台人工确认到账' : '管理员后台关闭订单',
    });
    setPendingOrderId('');
    setFeedback({
      type: res.ok ? 'success' : 'error',
      message: res.message || (res.ok ? '订单状态已更新' : '操作失败'),
    });
    onRefresh?.();
  };

  const handleGrantSubmit = async (action) => {
    if (!targetUid) {
      setFeedback({ type: 'error', message: '请先选择需要调整权限的用户账号' });
      return;
    }
    setUpdatingGrant(true);
    setFeedback(null);
    const res = await updateAdminUserSubscription(targetUid, {
      action,
      days: Number(grantDays) || 30,
      note: grantNote.trim() || undefined,
    });
    setUpdatingGrant(false);
    setFeedback({
      type: res.ok ? 'success' : 'error',
      message: res.message || (res.ok ? '会员权限已调整' : '调整权限失败'),
    });
    onRefresh?.();
  };

  return (
    <div className="space-y-6">
      {/* 顶部标题与动作栏 */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900">付费管理 · Base 主网 USDC.transfer</h2>
          <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
            Base Chain ID {BASE_MAINNET.chainId} · 官方 USDC 合约 {BASE_MAINNET.usdcAddress}
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setConfigDirty(false);
            onRefresh?.();
          }}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>刷新付费数据</span>
        </button>
      </div>

      {feedback && (
        <div
          role="status"
          className={`rounded-lg border px-4 py-2.5 text-xs ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          {feedback.message}
        </div>
      )}

      {/* 4 栏营收与会员 KPI（扁平单层网格） */}
      <div className="grid grid-cols-2 lg:grid-cols-4 bg-white border border-slate-200 rounded-xl divide-y lg:divide-y-0 lg:divide-x divide-slate-200 overflow-hidden">
        <div className="p-5">
          <div className="text-xs font-medium text-slate-500">累计 USDC 营收</div>
          <div className="mt-2 text-2xl font-bold text-slate-900 font-mono tabular-nums">
            {stats.revenueUsdc} <span className="text-sm font-semibold text-slate-500">USDC</span>
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            共 {stats.paidOrdersCount} 笔已核验入账
          </div>
        </div>

        <div className="p-5">
          <div className="text-xs font-medium text-slate-500">有效付费会员</div>
          <div className="mt-2 text-2xl font-bold text-emerald-700 font-mono tabular-nums">
            {stats.paidUsersCount}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            免费 / 过期 {stats.freeUsersCount} 人
          </div>
        </div>

        <div className="p-5">
          <div className="text-xs font-medium text-slate-500">待核验订单</div>
          <div className="mt-2 text-2xl font-bold text-amber-700 font-mono tabular-nums">
            {stats.pendingOrdersCount}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            总订单数 {stats.totalOrders}
          </div>
        </div>

        <div className="p-5">
          <div className="text-xs font-medium text-slate-500">收款钱包状态</div>
          <div
            className={`mt-2 text-sm font-bold ${
              config.configured ? 'text-emerald-700' : 'text-rose-700'
            }`}
          >
            {config.configured ? '已配置 Base 主网收款' : '未配置收款地址'}
          </div>
          <div className="mt-1 text-xs text-slate-500 font-mono truncate">
            {config.treasuryAddress || '请在下方填写 0x 地址'}
          </div>
        </div>
      </div>

      {/* Base 主网收款设置与订阅套餐表单 */}
      <form
        onSubmit={handleSaveConfig}
        className="bg-white border border-slate-200 rounded-xl p-5 space-y-5"
      >
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-3 border-b border-slate-200">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Base 主网收款钱包与订阅套餐配置</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              服务端向 Base JSON-RPC 核验 USDC Transfer(address,address,uint256) 日志的接收地址须与此一致。
            </p>
          </div>
          <button
            type="submit"
            disabled={savingConfig}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#E74C3C] hover:bg-[#C0392B] text-white text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{savingConfig ? '保存中...' : '保存付费配置'}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-4 gap-4">
          <div className="lg:col-span-2">
            <label htmlFor="admin-treasury-address" className="block text-xs font-medium text-slate-700 mb-1.5">
              Base 主网 USDC 收款钱包地址 (0x 开头 42 位)
            </label>
            <input
              id="admin-treasury-address"
              type="text"
              value={treasuryInput}
              onChange={(e) => {
                setConfigDirty(true);
                setTreasuryInput(e.target.value);
              }}
              placeholder="0x..."
              className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 text-xs font-mono text-slate-900 focus:outline-none focus:border-[#E74C3C]"
            />
          </div>

          <div>
            <label htmlFor="admin-wc-project-id" className="block text-xs font-medium text-slate-700 mb-1.5">
              WalletConnect Project ID (手机支付聚合)
            </label>
            <input
              id="admin-wc-project-id"
              type="text"
              value={wcProjectIdInput}
              onChange={(e) => {
                setConfigDirty(true);
                setWcProjectIdInput(e.target.value);
              }}
              placeholder="从 cloud.reown.com 获取"
              className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 text-xs font-mono text-slate-900 focus:outline-none focus:border-[#E74C3C]"
            />
          </div>

          <div>
            <label htmlFor="admin-min-confirmations" className="block text-xs font-medium text-slate-700 mb-1.5">
              最小区块确认数 (1 - 20)
            </label>
            <input
              id="admin-min-confirmations"
              type="number"
              min={1}
              max={20}
              value={minConfInput}
              onChange={(e) => {
                setConfigDirty(true);
                setMinConfInput(e.target.value);
              }}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 text-xs font-mono tabular-nums text-slate-900 focus:outline-none focus:border-[#E74C3C]"
            />
          </div>
        </div>

        {/* 套餐行编辑表 */}
        <div className="overflow-x-auto border border-slate-200 rounded-lg">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
              <tr>
                <th className="py-2.5 px-3 font-medium">套餐 ID</th>
                <th className="py-2.5 px-3 font-medium">展示名称</th>
                <th className="py-2.5 px-3 font-medium">价格 (USDC)</th>
                <th className="py-2.5 px-3 font-medium">有效天数</th>
                <th className="py-2.5 px-3 font-medium">简介说明</th>
                <th className="py-2.5 px-3 font-medium text-right">上架状态</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(planDrafts.length > 0 ? planDrafts : serverPlans).map((plan) => (
                <tr key={plan.id}>
                  <td className="py-2.5 px-3 font-mono text-slate-600">{plan.id}</td>
                  <td className="py-2.5 px-3">
                    <input
                      type="text"
                      value={plan.name}
                      onChange={(e) => handlePlanChange(plan.id, 'name', e.target.value)}
                      className="w-28 px-2 py-1 rounded border border-slate-200 text-xs text-slate-900 focus:outline-none focus:border-[#E74C3C]"
                    />
                  </td>
                  <td className="py-2.5 px-3">
                    <input
                      type="text"
                      value={plan.priceUsdc}
                      onChange={(e) => handlePlanChange(plan.id, 'priceUsdc', e.target.value)}
                      className="w-24 px-2 py-1 rounded border border-slate-200 text-xs font-mono tabular-nums text-slate-900 focus:outline-none focus:border-[#E74C3C]"
                    />
                  </td>
                  <td className="py-2.5 px-3">
                    <input
                      type="number"
                      min={1}
                      max={3650}
                      value={plan.durationDays}
                      onChange={(e) => handlePlanChange(plan.id, 'durationDays', e.target.value)}
                      className="w-20 px-2 py-1 rounded border border-slate-200 text-xs font-mono tabular-nums text-slate-900 focus:outline-none focus:border-[#E74C3C]"
                    />
                  </td>
                  <td className="py-2.5 px-3">
                    <input
                      type="text"
                      value={plan.description || ''}
                      onChange={(e) => handlePlanChange(plan.id, 'description', e.target.value)}
                      className="w-full min-w-[180px] px-2 py-1 rounded border border-slate-200 text-xs text-slate-700 focus:outline-none focus:border-[#E74C3C]"
                    />
                  </td>
                  <td className="py-2.5 px-3 text-right">
                    <label className="inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap">
                      <input
                        type="checkbox"
                        checked={Boolean(plan.enabled)}
                        onChange={(e) => handlePlanChange(plan.id, 'enabled', e.target.checked)}
                        className="rounded border-slate-300 text-[#E74C3C]"
                      />
                      <span className={plan.enabled ? 'text-emerald-700 font-medium' : 'text-slate-400'}>
                        {plan.enabled ? '启用' : '停用'}
                      </span>
                    </label>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </form>

      {/* 手动发放 / 撤销用户付费权限 */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
            <UserCheck className="w-4 h-4 text-slate-700" />
            <span>手动调整用户付费权限</span>
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            用于客服补偿、白名单测试或违约封禁后立即收回 Webhook 接入权限。
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
          <div>
            <label htmlFor="grant-uid-select" className="block text-xs font-medium text-slate-700 mb-1">
              选择用户账号
            </label>
            <select
              id="grant-uid-select"
              value={targetUid}
              onChange={(e) => setTargetUid(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs text-slate-900 focus:outline-none focus:border-[#E74C3C]"
            >
              {users.length === 0 ? (
                <option value="">暂无已注册用户</option>
              ) : (
                users.map((u) => (
                  <option key={u.uid} value={u.uid}>
                    {u.username || u.nickname} ({u.isPaid
                      ? `付费中·余${
                          (u.subscriptionSummary?.remainingHours || 0) > 0 &&
                          (u.subscriptionSummary?.remainingHours || 0) <= 24
                            ? `${u.subscriptionSummary?.remainingHours}小时`
                            : `${u.subscriptionSummary?.remainingDays || 0}天`
                        }`
                      : '免费/过期'})
                  </option>
                ))
              )}
            </select>
          </div>

          <div>
            <label htmlFor="grant-days-input" className="block text-xs font-medium text-slate-700 mb-1">
              开通 / 顺延天数
            </label>
            <input
              id="grant-days-input"
              type="number"
              min={1}
              max={3650}
              value={grantDays}
              onChange={(e) => setGrantDays(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-mono tabular-nums text-slate-900 focus:outline-none focus:border-[#E74C3C]"
            />
          </div>

          <div>
            <label htmlFor="grant-note-input" className="block text-xs font-medium text-slate-700 mb-1">
              调账备注（可选）
            </label>
            <input
              id="grant-note-input"
              type="text"
              value={grantNote}
              onChange={(e) => setGrantNote(e.target.value)}
              placeholder="例如：Base 链下转账补发"
              className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs text-slate-900 focus:outline-none focus:border-[#E74C3C]"
            />
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={updatingGrant || !targetUid}
              onClick={() => handleGrantSubmit('grant')}
              className="flex-1 px-3 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer whitespace-nowrap disabled:opacity-50"
            >
              开通 / 顺延
            </button>
            <button
              type="button"
              disabled={updatingGrant || !targetUid}
              onClick={() => handleGrantSubmit('revoke')}
              className="px-3 py-2 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold cursor-pointer whitespace-nowrap disabled:opacity-50"
            >
              撤销权限
            </button>
          </div>
        </div>
      </section>

      {/* 订单流水管理表 */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Base USDC 支付订单流水</h3>
            <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
              共 {orders.length} 笔订单 · 已核验 {stats.paidOrdersCount} 笔 · 待处理 {stats.pendingOrdersCount} 笔
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg">
              {[
                { id: 'all', label: '全部' },
                { id: 'pending', label: '待核验' },
                { id: 'paid', label: '已入账' },
                { id: 'closed', label: '已关闭' },
              ].map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setStatusFilter(item.id)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition cursor-pointer whitespace-nowrap ${
                    statusFilter === item.id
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
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="搜索订单号 / 用户 / txHash"
                aria-label="搜索支付订单"
                className="pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 bg-white text-slate-900 focus:outline-none focus:border-[#E74C3C] w-56"
              />
            </div>
          </div>
        </div>

        {filteredOrders.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            暂无符合条件的 Base USDC 支付订单记录
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="py-3 px-4 font-medium">订单与时间</th>
                  <th className="py-3 px-4 font-medium">下单用户</th>
                  <th className="py-3 px-4 font-medium">方案与金额</th>
                  <th className="py-3 px-4 font-medium">链上交易哈希 (txHash)</th>
                  <th className="py-3 px-4 font-medium">状态</th>
                  <th className="py-3 px-4 font-medium text-right">管理操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredOrders.map((order) => {
                  const busy = pendingOrderId === order.orderId;
                  return (
                    <tr key={order.orderId} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4">
                        <div className="font-mono font-semibold text-slate-900">{order.orderId}</div>
                        <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                          {new Date(order.createdAt).toLocaleString('zh-CN', { hour12: false })}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">{order.username || order.uid}</div>
                        <div className="text-[11px] text-slate-500 font-mono">{order.uid}</div>
                      </td>
                      <td className="py-3 px-4 tabular-nums">
                        <div className="font-semibold text-slate-900 font-mono">
                          {order.amountUsdc} USDC
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {order.planName} · {order.durationLabel || `${order.durationDays} 天`}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono">
                        {order.txHash ? (
                          <a
                            href={`${BASE_MAINNET.explorerUrl}/tx/${order.txHash}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-slate-700 hover:text-[#E74C3C] underline"
                          >
                            <span>
                              {order.txHash.slice(0, 10)}...{order.txHash.slice(-6)}
                            </span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        ) : (
                          <span className="text-slate-400">尚未提交 txHash</span>
                        )}
                        {order.verificationNote && (
                          <div className="text-[11px] text-slate-500 font-sans mt-0.5 max-w-[220px] truncate">
                            {order.verificationNote}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        {order.status === 'paid' ? (
                          <span className="text-emerald-700 font-semibold">已入账</span>
                        ) : order.status === 'closed' ? (
                          <span className="text-slate-500 font-medium">已关闭</span>
                        ) : (
                          <span className="text-amber-700 font-semibold">待核验</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right">
                        {order.status === 'pending' ? (
                          <div className="inline-flex items-center gap-1.5">
                            {order.txHash && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleVerifyOrder(order.orderId)}
                                className="px-2.5 py-1.5 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-medium cursor-pointer whitespace-nowrap disabled:opacity-50"
                              >
                                链上重新核验
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleOrderAction(order.orderId, 'mark_paid')}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white font-medium cursor-pointer whitespace-nowrap disabled:opacity-50"
                            >
                              <CheckCircle2 className="w-3 h-3" />
                              <span>人工确认到账</span>
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleOrderAction(order.orderId, 'close')}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 font-medium cursor-pointer whitespace-nowrap disabled:opacity-50"
                            >
                              <XCircle className="w-3 h-3" />
                              <span>关闭</span>
                            </button>
                          </div>
                        ) : (
                          <span className="text-slate-400">
                            {order.verificationMethod === 'admin_manual'
                              ? '人工核销'
                              : order.verificationMethod === 'base_rpc'
                                ? 'RPC 自动核销'
                                : '-'}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
