/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useCallback } from 'react';
import {
  X,
  Check,
  Copy,
  Wallet,
  Smartphone,
  QrCode,
  ExternalLink,
  RefreshCw,
  ShieldCheck,
  AlertCircle,
  CheckCircle2,
} from 'lucide-react';
import Taro from '@tarojs/taro';
import {
  fetchMyBilling,
  fetchBillingPlans,
  createBillingOrder,
  verifyBillingOrderTx,
  sendBaseUsdcTransferWithWallet,
  sendBaseUsdcTransferWithWalletConnect,
  connectWalletConnectSession,
  connectBrowserWalletAccount,
  disconnectWalletConnectSession,
  generateQrDataUrl,
  hasBrowserWallet,
} from '@/services/billing.js';
import {
  BASE_MAINNET,
  isValidEvmAddress,
  isValidTxHash,
  buildMobileWalletPaymentLinks,
} from '@/utils/billing-logic.js';

/**
 * Base 主网 USDC.transfer 订阅开通与链上核验弹窗（支持 WalletConnect 手机支付、扫码直付、浏览器钱包）
 * @param {object} props
 * @param {boolean} props.isOpen
 * @param {() => void} props.onClose
 * @param {object | null} props.currentUser
 * @param {(user?: object) => void} [props.onSuccess]
 * @param {() => void} [props.onOpenLogin]
 */
export default function UsdcCheckoutModal({
  isOpen,
  onClose,
  currentUser,
  onSuccess,
  onOpenLogin,
}) {
  const [loading, setLoading] = useState(false);
  const [config, setConfig] = useState(null);
  const [plans, setPlans] = useState([]);
  const [selectedPlanId, setSelectedPlanId] = useState('weekly');
  const [payerAddress, setPayerAddress] = useState('');
  const [activeOrder, setActiveOrder] = useState(null);
  const [txHashInput, setTxHashInput] = useState('');
  const [creatingOrder, setCreatingOrder] = useState(false);
  const [sendingWalletTx, setSendingWalletTx] = useState(false);
  const [sendingWcTx, setSendingWcTx] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [copiedKey, setCopiedKey] = useState('');
  const [showQrPanel, setShowQrPanel] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [wcUri, setWcUri] = useState('');
  const [connectingWc, setConnectingWc] = useState(false);
  const [wcConnectedAddress, setWcConnectedAddress] = useState('');

  const loadBillingData = useCallback(async () => {
    setLoading(true);
    setFeedback(null);
    const res = currentUser ? await fetchMyBilling() : await fetchBillingPlans();
    setLoading(false);
    if (res.ok) {
      setConfig(res.config || null);
      const list = Array.isArray(res.plans) ? res.plans : [];
      setPlans(list);
      const firstEnabled = list.find((p) => p.enabled) || list[0];
      if (firstEnabled) {
        setSelectedPlanId((prev) =>
          list.some((p) => p.id === prev && p.enabled) ? prev : firstEnabled.id
        );
      }
      if (Array.isArray(res.orders)) {
        const recentPending = res.orders.find((o) => o.status === 'pending');
        if (recentPending) {
          setActiveOrder(recentPending);
          if (recentPending.txHash) {
            setTxHashInput(recentPending.txHash);
          }
        }
      }
    } else {
      setFeedback({ type: 'error', message: res.message || '加载 Base 主网计费配置失败' });
    }
  }, [currentUser]);

  useEffect(() => {
    if (!isOpen) return;
    loadBillingData();
  }, [isOpen, loadBillingData]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        onClose?.();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    let cancelled = false;
    const targetUri = wcUri || activeOrder?.eip681Uri || '';
    if (!targetUri) {
      setQrDataUrl('');
      return undefined;
    }
    generateQrDataUrl(targetUri).then((url) => {
      if (!cancelled) setQrDataUrl(url);
    });
    return () => {
      cancelled = true;
    };
  }, [wcUri, activeOrder?.eip681Uri]);

  if (!isOpen) return null;

  const selectedPlan = plans.find((p) => p.id === selectedPlanId) || plans[0] || null;
  const walletAvailable = hasBrowserWallet();
  const mobileWalletLinks = buildMobileWalletPaymentLinks({
    eip681Uri: activeOrder?.eip681Uri || '',
    wcUri,
  });

  const handleCopy = async (key, text) => {
    try {
      if (navigator?.clipboard) {
        await navigator.clipboard.writeText(text);
      }
      setCopiedKey(key);
      Taro.showToast({ title: '已复制到剪贴板', icon: 'success' });
      setTimeout(() => setCopiedKey((prev) => (prev === key ? '' : prev)), 2000);
    } catch {
      Taro.showToast({ title: '复制失败', icon: 'none' });
    }
  };

  const submitVerifiedTxHash = async (txHash, walletAddr = '') => {
    if (!activeOrder) return;
    setTxHashInput(txHash);
    setVerifying(true);
    const verifyRes = await verifyBillingOrderTx(activeOrder.orderId, {
      txHash,
      payerAddress: walletAddr || payerAddress.trim(),
    });
    setVerifying(false);

    if (verifyRes.ok) {
      setActiveOrder(verifyRes.order || { ...activeOrder, status: 'paid', txHash });
      setFeedback({
        type: 'success',
        message: verifyRes.message || 'Base 主网 USDC 付款核验通过，Webhook 会员已生效',
      });
      Taro.showToast({ title: 'Webhook 权限已开通', icon: 'success' });
      onSuccess?.(verifyRes.user);
    } else {
      if (verifyRes.order) setActiveOrder(verifyRes.order);
      setFeedback({
        type: verifyRes.pending ? 'info' : 'error',
        message: verifyRes.message || '交易已广播，等待链上确认后请点击重新核验',
      });
    }
  };

  const validatePayerAddressInput = () => {
    const clean = payerAddress.trim();
    if (clean && !isValidEvmAddress(clean)) {
      setFeedback({
        type: 'error',
        message: '付款钱包地址格式无效：请填写 0x 开头的 42 位以太坊 / Base 地址，或留空由系统自动识别。',
      });
      return false;
    }
    return true;
  };

  const handleConnectWalletConnect = async () => {
    setConnectingWc(true);
    setFeedback(null);
    setWcUri('');
    const res = await connectWalletConnectSession({
      projectId: config?.walletConnectProjectId || '',
      onUri: (uri) => {
        setWcUri(uri);
        setShowQrPanel(true);
      },
    });
    setConnectingWc(false);

    if (res.ok && res.address) {
      setWcConnectedAddress(res.address);
      setPayerAddress(res.address);
      setFeedback({
        type: 'success',
        message: `WalletConnect 已连接手机钱包：${res.address}`,
      });
    } else {
      setFeedback({
        type: res.code === 'WALLETCONNECT_NOT_CONFIGURED' ? 'info' : 'error',
        message: res.message || 'WalletConnect 连接未完成',
      });
    }
  };

  const handleConnectBrowserWallet = async () => {
    setFeedback(null);
    const res = await connectBrowserWalletAccount();
    if (res.ok && res.address) {
      setPayerAddress(res.address);
      setFeedback({
        type: 'success',
        message: `已连接浏览器钱包：${res.address}`,
      });
    } else {
      setFeedback({
        type: 'error',
        message: res.message || '未检测到浏览器钱包',
      });
    }
  };

  const handleCreateOrder = async () => {
    if (!currentUser) {
      onOpenLogin?.();
      return;
    }
    if (!selectedPlan) return;
    if (!validatePayerAddressInput()) return;
    setCreatingOrder(true);
    setFeedback(null);
    setWcUri('');
    const res = await createBillingOrder({
      planId: selectedPlan.id,
      payerAddress: payerAddress.trim(),
    });
    setCreatingOrder(false);

    if (res.ok && res.order) {
      setActiveOrder(res.order);
      setTxHashInput('');
      setFeedback({
        type: 'info',
        message: '支付订单已创建，请选择 WalletConnect 手机钱包支付或手机扫码转账',
      });
    } else {
      setFeedback({ type: 'error', message: res.message || '创建订单失败' });
    }
  };

  const handleQuickWalletConnectPay = async () => {
    if (!currentUser) {
      onOpenLogin?.();
      return;
    }
    if (!config?.configured) {
      setFeedback({
        type: 'info',
        message: '管理员尚未在 /admin「付费管理」填写 Base 收款钱包地址，设置保存后即可点击 WalletConnect 手机支付。',
      });
      return;
    }
    if (!selectedPlan) return;
    if (!validatePayerAddressInput()) return;

    setCreatingOrder(true);
    setFeedback(null);
    setWcUri('');
    const res = await createBillingOrder({
      planId: selectedPlan.id,
      payerAddress: payerAddress.trim(),
    });
    setCreatingOrder(false);

    if (!res.ok || !res.order) {
      setFeedback({ type: 'error', message: res.message || '创建订单失败' });
      return;
    }

    const order = res.order;
    setActiveOrder(order);
    setTxHashInput('');

    setSendingWcTx(true);
    const txRes = await sendBaseUsdcTransferWithWalletConnect({
      projectId: config?.walletConnectProjectId || '',
      treasuryAddress: order.treasuryAddress,
      usdcAddress: order.usdcAddress,
      amountUnits: order.amountUnits,
      onUri: (uri) => {
        setWcUri(uri);
        setShowQrPanel(true);
      },
    });
    setSendingWcTx(false);

    if (!txRes.ok || !txRes.txHash) {
      if (txRes.code === 'WALLETCONNECT_NOT_CONFIGURED') {
        setShowQrPanel(true);
      }
      setFeedback({
        type: txRes.code === 'WALLETCONNECT_NOT_CONFIGURED' ? 'info' : 'error',
        message: txRes.message || 'WalletConnect 支付未完成，可在下方二维码继续扫码转账',
      });
      return;
    }

    await verifyBillingOrderTx(order.orderId, {
      txHash: txRes.txHash,
      payerAddress: txRes.payerAddress || payerAddress.trim(),
    }).then((verifyRes) => {
      if (verifyRes.ok) {
        setActiveOrder(verifyRes.order || { ...order, status: 'paid', txHash: txRes.txHash });
        setTxHashInput(txRes.txHash);
        setFeedback({
          type: 'success',
          message: verifyRes.message || 'Base 主网 USDC 付款核验通过，Webhook 会员已生效',
        });
        Taro.showToast({ title: 'Webhook 权限已开通', icon: 'success' });
        onSuccess?.(verifyRes.user);
      } else {
        if (verifyRes.order) setActiveOrder(verifyRes.order);
        setTxHashInput(txRes.txHash);
        setFeedback({
          type: verifyRes.pending ? 'info' : 'error',
          message: verifyRes.message || '交易已广播，等待链上确认后请点击重新核验',
        });
      }
    });
  };

  const handlePayWithWallet = async () => {
    if (!activeOrder) return;
    setSendingWalletTx(true);
    setFeedback(null);
    const txRes = await sendBaseUsdcTransferWithWallet({
      treasuryAddress: activeOrder.treasuryAddress,
      usdcAddress: activeOrder.usdcAddress,
      amountUnits: activeOrder.amountUnits,
    });
    setSendingWalletTx(false);

    if (!txRes.ok || !txRes.txHash) {
      setFeedback({ type: 'error', message: txRes.message || '钱包发起转账失败' });
      return;
    }

    await submitVerifiedTxHash(txRes.txHash, txRes.payerAddress || '');
  };

  const handlePayWithWalletConnect = async () => {
    if (!activeOrder) return;
    setSendingWcTx(true);
    setFeedback(null);
    setWcUri('');

    const txRes = await sendBaseUsdcTransferWithWalletConnect({
      projectId: config?.walletConnectProjectId || '',
      treasuryAddress: activeOrder.treasuryAddress,
      usdcAddress: activeOrder.usdcAddress,
      amountUnits: activeOrder.amountUnits,
      onUri: (uri) => {
        setWcUri(uri);
        setShowQrPanel(true);
      },
    });
    setSendingWcTx(false);

    if (!txRes.ok || !txRes.txHash) {
      if (txRes.code === 'WALLETCONNECT_NOT_CONFIGURED') {
        setShowQrPanel(true);
      }
      setFeedback({
        type: txRes.code === 'WALLETCONNECT_NOT_CONFIGURED' ? 'info' : 'error',
        message: txRes.message || 'WalletConnect 支付未完成',
      });
      return;
    }

    await submitVerifiedTxHash(txRes.txHash, txRes.payerAddress || '');
  };

  const handleManualVerify = async (e) => {
    e?.preventDefault();
    if (!activeOrder) return;
    const cleanHash = txHashInput.trim();
    if (!isValidTxHash(cleanHash)) {
      setFeedback({
        type: 'error',
        message: '请输入完整的 0x 开头 66 位 Base 主网交易哈希 (txHash)',
      });
      return;
    }

    await submitVerifiedTxHash(cleanHash, payerAddress.trim());
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="usdc-checkout-title"
    >
      <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-2xl overflow-hidden shadow-xl my-auto">
        {/* 顶部标题栏 */}
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div>
            <h2 id="usdc-checkout-title" className="text-base font-bold text-slate-900">
              开通 Webhook 会员 · Base 主网 USDC.transfer
            </h2>
            <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
              Chain ID {BASE_MAINNET.chainId} · 支持 WalletConnect 手机支付与浏览器钱包
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="关闭支付弹窗"
            className="w-9 h-9 rounded-lg border border-slate-200 text-slate-500 hover:text-slate-900 hover:bg-slate-50 flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 sm:p-6 space-y-4 sm:space-y-5 max-h-[88vh] overflow-y-auto">
          {loading ? (
            <div className="py-12 text-center text-xs text-slate-500">
              正在读取 Base 主网收款配置与订阅套餐...
            </div>
          ) : (
            <>
              {/* 未配置收款钱包提示 */}
              {config && !config.configured && (
                <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-1">
                  <div className="font-semibold flex items-center gap-1.5">
                    <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                    <span>尚未配置 Base 主网收款钱包地址</span>
                  </div>
                  <p className="text-amber-800 leading-relaxed">
                    请先由管理员登录 <code className="font-mono">/admin</code> 进入「付费管理」填写收款钱包地址（或设置服务端环境变量{' '}
                    <code className="font-mono">BASE_TREASURY_ADDRESS</code>）。
                  </p>
                </div>
              )}

              {/* 订阅套餐选择 */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-700">1. 选择订阅方案（支持有效期内叠加续费）</span>
                  {currentUser?.isPaid && (
                    <span className="text-xs font-medium text-emerald-700 tabular-nums">
                      当前会员剩余{' '}
                      {(currentUser.subscriptionSummary?.remainingHours || 0) > 0 &&
                      (currentUser.subscriptionSummary?.remainingHours || 0) <= 24
                        ? `${currentUser.subscriptionSummary?.remainingHours} 小时`
                        : `${currentUser.subscriptionSummary?.remainingDays || 0} 天`}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {plans.map((plan) => {
                    const isSelected = selectedPlanId === plan.id;
                    const disabled = !plan.enabled;
                    const durationText = plan.durationLabel || `${plan.durationDays} 天`;
                    return (
                      <button
                        key={plan.id}
                        type="button"
                        disabled={disabled}
                        onClick={() => {
                          setSelectedPlanId(plan.id);
                          setActiveOrder(null);
                          setFeedback(null);
                          setWcUri('');
                        }}
                        className={`text-left p-4 rounded-xl border transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                          isSelected
                            ? 'border-[#C83E2F] bg-red-50/40 ring-1 ring-[#C83E2F]'
                            : 'border-slate-200 bg-white hover:border-slate-300'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-bold text-slate-900">{plan.name}</span>
                          <span className="text-xs text-slate-500 tabular-nums">{durationText}</span>
                        </div>
                        <div className="mt-2 flex items-baseline gap-1 font-mono tabular-nums">
                          <span className="text-xl font-bold text-slate-900">{plan.priceUsdc}</span>
                          <span className="text-xs font-semibold text-slate-500">USDC</span>
                        </div>
                        <p className="mt-1.5 text-[11px] text-slate-500 leading-relaxed">
                          {plan.enabled ? plan.description : '该套餐已暂存下架'}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 订单未创建 / 切换套餐后重建 */}
              {!activeOrder ? (
                <div className="space-y-4 pt-3 border-t border-slate-100">
                  {/* 付款钱包连接区（Step 1 即刻可见 WalletConnect） */}
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-xs font-semibold text-slate-900">
                          2. 连接付款钱包（WalletConnect 手机钱包 / 浏览器钱包）
                        </div>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          支持 MetaMask、Coinbase / Base Wallet、Trust、OKX Wallet 等移动端钱包
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={connectingWc || sendingWcTx}
                          onClick={handleConnectWalletConnect}
                          className="px-3 py-1.5 rounded-lg bg-[#2B6CB0] hover:bg-[#1E4E8C] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50 whitespace-nowrap"
                        >
                          <Smartphone className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            {connectingWc
                              ? '正在打开 WalletConnect...'
                              : wcConnectedAddress
                                ? 'WalletConnect 已连接'
                                : 'WalletConnect 连接手机钱包'}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={handleConnectBrowserWallet}
                          className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-800 text-xs font-medium inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap"
                        >
                          <Wallet className="w-3.5 h-3.5 shrink-0 text-slate-600" />
                          <span>{walletAvailable ? '连接浏览器钱包' : '检测浏览器钱包'}</span>
                        </button>
                      </div>
                    </div>

                    {wcConnectedAddress && (
                      <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
                        <span className="font-mono truncate">
                          WalletConnect 已连接：{wcConnectedAddress}
                        </span>
                        <button
                          type="button"
                          onClick={async () => {
                            await disconnectWalletConnectSession();
                            setWcConnectedAddress('');
                          }}
                          className="text-[11px] font-medium text-emerald-700 hover:underline cursor-pointer shrink-0 whitespace-nowrap"
                        >
                          断开
                        </button>
                      </div>
                    )}

                    <div>
                      <label htmlFor="payer-address-input" className="block text-[11px] font-medium text-slate-600 mb-1">
                        付款钱包地址（可选，连接钱包自动填入或留空在核验时自动识别）
                      </label>
                      <input
                        id="payer-address-input"
                        type="text"
                        value={payerAddress}
                        onChange={(e) => setPayerAddress(e.target.value)}
                        placeholder="0x..."
                        className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-mono text-slate-900 focus:outline-none focus:border-[#C83E2F]"
                      />
                    </div>
                  </div>

                  {!currentUser ? (
                    <button
                      type="button"
                      onClick={() => {
                        onClose?.();
                        onOpenLogin?.();
                      }}
                      className="w-full h-11 rounded-xl bg-[#C83E2F] hover:bg-[#AE3427] text-white text-sm font-semibold transition cursor-pointer"
                    >
                      请先登录账号后再下单开通
                    </button>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        disabled={creatingOrder || sendingWcTx || !selectedPlan?.enabled}
                        onClick={handleQuickWalletConnectPay}
                        className="h-11 px-4 rounded-xl bg-[#2B6CB0] hover:bg-[#1E4E8C] text-white text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition cursor-pointer disabled:opacity-50 whitespace-nowrap"
                      >
                        <Smartphone className="w-4 h-4 shrink-0" />
                        <span>
                          {sendingWcTx
                            ? '请在手机钱包确认...'
                            : `WalletConnect 手机支付 · ${selectedPlan?.priceUsdc || '--'} USDC`}
                        </span>
                      </button>

                      <button
                        type="button"
                        disabled={creatingOrder || sendingWcTx || !selectedPlan?.enabled || !config?.configured}
                        onClick={handleCreateOrder}
                        className="h-11 px-4 rounded-xl bg-[#C83E2F] hover:bg-[#AE3427] text-white text-xs sm:text-sm font-semibold transition cursor-pointer disabled:opacity-50 whitespace-nowrap"
                      >
                        {creatingOrder
                          ? '正在生成 Base 主网订单...'
                          : `创建订单 · ${selectedPlan?.priceUsdc || '--'} USDC (${selectedPlan?.durationLabel || `${selectedPlan?.durationDays || 0} 天`})`}
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-4 pt-3 border-t border-slate-200">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div>
                      <div className="text-xs font-semibold text-slate-900 flex items-center gap-2">
                        <span>2. 完成 Base 主网 USDC.transfer</span>
                        <span className="font-mono text-slate-500 font-normal">
                          #{activeOrder.orderId}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                        应付总额：<strong className="font-mono text-slate-900">{activeOrder.amountUsdc} USDC</strong> ·
                        时长 {activeOrder.durationLabel || `${activeOrder.durationDays} 天`} ·
                        最小单位 <code className="font-mono">{activeOrder.amountUnits}</code>
                      </p>
                    </div>

                    {activeOrder.status !== 'paid' && (
                      <button
                        type="button"
                        onClick={() => {
                          setActiveOrder(null);
                          setFeedback(null);
                          setWcUri('');
                        }}
                        className="text-xs font-medium text-slate-500 hover:text-slate-900 cursor-pointer"
                      >
                        重选套餐
                      </button>
                    )}
                  </div>

                  {/* 钱包直付按钮组：WalletConnect 手机支付 + 浏览器钱包 + 二维码 */}
                  {activeOrder.status !== 'paid' && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        disabled={sendingWcTx || sendingWalletTx || verifying}
                        onClick={handlePayWithWalletConnect}
                        className="h-10 px-4 rounded-xl bg-[#2B6CB0] hover:bg-[#1E4E8C] text-white text-xs font-semibold flex items-center justify-center gap-2 transition cursor-pointer disabled:opacity-50 whitespace-nowrap"
                      >
                        <Smartphone className="w-4 h-4 shrink-0" />
                        <span>
                          {sendingWcTx
                            ? '请在手机钱包确认支付...'
                            : `WalletConnect 手机支付 (${activeOrder.amountUsdc} USDC)`}
                        </span>
                      </button>

                      <button
                        type="button"
                        disabled={sendingWalletTx || sendingWcTx || verifying}
                        onClick={handlePayWithWallet}
                        className="h-10 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center justify-center gap-2 transition cursor-pointer disabled:opacity-50 whitespace-nowrap"
                      >
                        <Wallet className="w-4 h-4 shrink-0" />
                        <span>
                          {sendingWalletTx
                            ? '请在浏览器钱包确认...'
                            : walletAvailable
                              ? '浏览器钱包直付 (Base)'
                              : '插件钱包 / 扩展直付'}
                        </span>
                      </button>
                    </div>
                  )}

                  {/* 手机扫码直付 & WalletConnect 快捷唤起区 */}
                  {activeOrder.status !== 'paid' && (
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <div className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                          <QrCode className="w-4 h-4 text-[#C83E2F]" />
                          <span>{wcUri ? 'WalletConnect 手机连接二维码' : '手机钱包扫码 / App 唤起支付'}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setShowQrPanel((v) => !v)}
                          className="text-xs font-medium text-[#C83E2F] hover:underline cursor-pointer whitespace-nowrap"
                        >
                          {showQrPanel ? '收起二维码' : '展开二维码 / 手机直付'}
                        </button>
                      </div>

                      {showQrPanel && (
                        <div className="flex flex-col sm:flex-row items-center gap-4 pt-1">
                          {qrDataUrl && (
                            <div className="p-2 bg-white border border-slate-200 rounded-xl shrink-0">
                              <img
                                src={qrDataUrl}
                                alt="Base USDC 手机钱包支付二维码"
                                className="w-36 h-36 block"
                              />
                            </div>
                          )}

                          <div className="flex-1 min-w-0 space-y-2 text-xs w-full">
                            <p className="text-slate-600 leading-relaxed">
                              {wcUri
                                ? '请使用手机钱包（MetaMask、Coinbase Wallet、Trust、OKX 等）扫描二维码或点击下方 App 链接，连接后确认 Base 主网 USDC 转账。'
                                : '使用支持 EIP-681 / Base 主网的手机钱包扫描左侧二维码，或点击下方手机钱包直付链接自动填入收款地址与 USDC 金额。'}
                            </p>

                            <div className="flex flex-wrap gap-2">
                              {mobileWalletLinks.map((link) => (
                                <a
                                  key={link.id}
                                  href={link.href}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-800 text-[11px] font-medium inline-flex items-center gap-1 whitespace-nowrap"
                                >
                                  <span>{link.label}</span>
                                  <ExternalLink className="w-3 h-3 text-slate-400" />
                                </a>
                              ))}
                              {wcUri && (
                                <button
                                  type="button"
                                  onClick={() => handleCopy('wcUri', wcUri)}
                                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                                >
                                  <Copy className="w-3 h-3" />
                                  <span>{copiedKey === 'wcUri' ? '已复制 WC 链接' : '复制 WC 链接'}</span>
                                </button>
                              )}
                            </div>

                            {!config?.walletConnectConfigured && (
                              <div className="text-[11px] text-slate-500">
                                提示：管理员在 <code className="font-mono">/admin</code>「付费管理」填写 WalletConnect Project ID 后，点击上方蓝色按钮可直接拉起 WalletConnect v2 聚合弹窗。
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* 收款钱包与合约核对 */}
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500 shrink-0">收款地址 (To)</span>
                      <div className="flex items-center gap-1.5 min-w-0">
                        <code className="font-mono text-slate-900 truncate">{activeOrder.treasuryAddress}</code>
                        <button
                          type="button"
                          onClick={() => handleCopy('treasury', activeOrder.treasuryAddress)}
                          className="px-2 py-1 rounded border border-slate-200 bg-white hover:bg-slate-100 text-[11px] font-medium text-slate-700 cursor-pointer shrink-0 flex items-center gap-1"
                        >
                          {copiedKey === 'treasury' ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                          <span>复制</span>
                        </button>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500 shrink-0">Base USDC 合约</span>
                      <div className="flex items-center gap-1.5 min-w-0">
                        <code className="font-mono text-slate-700 truncate">{activeOrder.usdcAddress}</code>
                        <button
                          type="button"
                          onClick={() => handleCopy('usdc', activeOrder.usdcAddress)}
                          className="px-2 py-1 rounded border border-slate-200 bg-white hover:bg-slate-100 text-[11px] font-medium text-slate-700 cursor-pointer shrink-0 flex items-center gap-1"
                        >
                          {copiedKey === 'usdc' ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                          <span>复制</span>
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* 提交或重新核验 txHash */}
                  <form onSubmit={handleManualVerify} className="space-y-2.5 pt-2 border-t border-slate-100">
                    <label htmlFor="order-tx-hash" className="block text-xs font-semibold text-slate-700">
                      3. 提交 Base 主网交易哈希 (txHash) 并向链上节点核验
                    </label>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        id="order-tx-hash"
                        type="text"
                        value={txHashInput}
                        disabled={activeOrder.status === 'paid'}
                        onChange={(e) => setTxHashInput(e.target.value)}
                        placeholder="0x..."
                        className="flex-1 px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-mono text-slate-900 focus:outline-none focus:border-[#C83E2F] disabled:bg-slate-50"
                      />
                      {activeOrder.status !== 'paid' && (
                        <button
                          type="submit"
                          disabled={verifying || !txHashInput.trim()}
                          className="px-4 py-2 rounded-lg bg-[#C83E2F] hover:bg-[#AE3427] text-white text-xs font-semibold transition cursor-pointer disabled:opacity-50 flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${verifying ? 'animate-spin' : ''}`} />
                          <span>{verifying ? '正在核验回执...' : '链上核验并开通'}</span>
                        </button>
                      )}
                    </div>

                    {isValidTxHash(txHashInput.trim()) && (
                      <div className="text-[11px] text-slate-500 flex items-center gap-1">
                        <span>区块浏览器核对：</span>
                        <a
                          href={`${BASE_MAINNET.explorerUrl}/tx/${txHashInput.trim()}`}
                          target="_blank"
                          rel="noreferrer"
                          className="text-slate-700 hover:text-[#C83E2F] inline-flex items-center gap-0.5 font-mono underline"
                        >
                          <span>BaseScan 查看交易</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>
                    )}
                  </form>
                </div>
              )}

              {feedback && (
                <div
                  role="status"
                  className={`p-3.5 rounded-xl border text-xs flex items-start gap-2 ${
                    feedback.type === 'success'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : feedback.type === 'info'
                        ? 'bg-blue-50 border-blue-200 text-blue-900'
                        : 'bg-rose-50 border-rose-200 text-rose-900'
                  }`}
                >
                  {feedback.type === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  ) : feedback.type === 'info' ? (
                    <ShieldCheck className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  )}
                  <span className="leading-relaxed">{feedback.message}</span>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
