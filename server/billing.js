/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import crypto from 'crypto';
import {
  BASE_MAINNET,
  isValidEvmAddress,
  normalizeEvmAddress,
  isValidTxHash,
  isValidWalletConnectProjectId,
  parseUsdcToUnits,
  formatUnitsToUsdc,
  encodeErc20TransferCalldata,
  buildEip681UsdcTransferUri,
  verifyUsdcTransferReceipt,
  computeExtendedExpiry,
  getSubscriptionSummary,
} from '../src/utils/billing-logic.js';
import { filterAdminOrders } from '../src/utils/admin-logic.js';
import {
  resolveAuthenticatedUserFromRequest,
  getUserByUid,
  updateUserSubscription,
  listUsersForAdmin,
  isAllowedAuthOrigin,
} from './auth.js';

const DEFAULT_BASE_RPC_URLS = [
  'https://mainnet.base.org',
  'https://base-rpc.publicnode.com',
  'https://base.llamarpc.com',
];

const ORDER_TTL_MS = 30 * 60 * 1000;

/**
 * 校验外部 RPC URL，阻止回环/内网地址与非 HTTPS 端点
 * @param {string} rawUrl
 * @returns {string | null}
 */
function sanitizeRpcUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '0.0.0.0' ||
      host === '169.254.169.254' ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

/**
 * 构造进程级 Base 主网 JSON-RPC 调用客户端（支持环境变量 BASE_RPC_URL 与自动降级节点）
 * @returns {(method: string, params?: Array<any>) => Promise<any>}
 */
function createDefaultBaseRpcClient() {
  const envRpc = sanitizeRpcUrl(process.env.BASE_RPC_URL || '');
  const endpoints = Array.from(
    new Set([envRpc, ...DEFAULT_BASE_RPC_URLS].filter(Boolean))
  );

  return async (method, params = []) => {
    let lastErr = null;
    for (const rpcUrl of endpoints) {
      try {
        const res = await fetch(rpcUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            method,
            params,
          }),
          signal: AbortSignal.timeout(8000),
        });
        if (!res.ok) {
          lastErr = new Error(`RPC HTTP ${res.status}`);
          continue;
        }
        const json = await res.json();
        if (json?.error) {
          lastErr = new Error(json.error.message || 'RPC error');
          continue;
        }
        return json?.result ?? null;
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr || new Error('Base RPC 节点暂时不可用');
  };
}

/**
 * 创建 Base 主网 USDC.transfer 订阅计费服务实例
 * @param {object} [options]
 * @param {string} [options.treasuryAddress]
 * @param {number} [options.minConfirmations]
 * @param {(method: string, params?: Array<any>) => Promise<any>} [options.rpcCall]
 */
export function createBillingService(options = {}) {
  const rpcCall = typeof options.rpcCall === 'function' ? options.rpcCall : createDefaultBaseRpcClient();

  const initialTreasury = String(
    options.treasuryAddress ?? process.env.BASE_TREASURY_ADDRESS ?? ''
  ).trim();

  const initialWcProjectId = String(
    options.walletConnectProjectId ??
      process.env.WALLETCONNECT_PROJECT_ID ??
      process.env.VITE_WALLETCONNECT_PROJECT_ID ??
      ''
  ).trim();

  const config = {
    treasuryAddress: isValidEvmAddress(initialTreasury) ? initialTreasury : '',
    usdcAddress: BASE_MAINNET.usdcAddress,
    chainId: BASE_MAINNET.chainId,
    minConfirmations: Math.min(
      20,
      Math.max(1, Number(options.minConfirmations || process.env.BASE_MIN_CONFIRMATIONS || 1))
    ),
    walletConnectProjectId: isValidWalletConnectProjectId(initialWcProjectId) ? initialWcProjectId : '',
    updatedAt: Date.now(),
  };

  let plans = [
    {
      id: 'daily',
      name: '24小时体验版',
      priceUsdc: '1',
      durationDays: 1,
      durationLabel: '24小时',
      description: '24 小时全功能 Webhook 与 TradingView 实时响铃提醒',
      enabled: true,
    },
    {
      id: 'weekly',
      name: '一周进阶版',
      priceUsdc: '5',
      durationDays: 7,
      durationLabel: '一周 (7天)',
      description: '7 天多端高频推送，适合行情波段盯盘与策略提醒',
      enabled: true,
    },
    {
      id: 'monthly',
      name: '一个月专业版',
      priceUsdc: '15',
      durationDays: 30,
      durationLabel: '一个月 (30天)',
      description: '30 天全天候不间断 Webhook 通道与优先技术支持',
      enabled: true,
    },
  ];

  const ordersMap = new Map();
  const usedTxHashes = new Set();

  const getSerializedPlans = () =>
    plans.map((p) => ({
      ...p,
      durationLabel: p.durationLabel || (p.durationDays === 1 ? '24小时' : `${p.durationDays} 天`),
      amountUnits: parseUsdcToUnits(p.priceUsdc) || '0',
    }));

  const getPublicConfig = () => ({
    configured: isValidEvmAddress(config.treasuryAddress),
    treasuryAddress: config.treasuryAddress,
    usdcAddress: config.usdcAddress,
    chainId: config.chainId,
    chainIdHex: BASE_MAINNET.chainIdHex,
    chainName: BASE_MAINNET.chainName,
    explorerUrl: BASE_MAINNET.explorerUrl,
    decimals: BASE_MAINNET.decimals,
    minConfirmations: config.minConfirmations,
    walletConnectConfigured: isValidWalletConnectProjectId(config.walletConnectProjectId),
    walletConnectProjectId: config.walletConnectProjectId,
    updatedAt: config.updatedAt,
  });

  const applySubscriptionForOrder = (order, { source, note }) => {
    const liveUser = getUserByUid(order.uid);
    if (!liveUser) return null;

    const now = Date.now();
    const newExpiresAt = computeExtendedExpiry(liveUser.subscription, order.durationDays, now);
    const prevTotal = BigInt(liveUser.subscription?.totalPaidUsdcUnits || '0');
    const paidUnits = BigInt(order.paidAmountUnits || order.amountUnits || '0');

    return updateUserSubscription(order.uid, {
      planId: order.planId,
      planName: order.planName,
      status: 'active',
      activatedAt: liveUser.subscription?.activatedAt || now,
      expiresAt: newExpiresAt,
      lastTxHash: order.txHash || liveUser.subscription?.lastTxHash || null,
      totalPaidUsdcUnits: (prevTotal + paidUnits).toString(),
      source,
      note: note || '',
    });
  };

  return {
    getPublicConfig,
    getPublicPlans: getSerializedPlans,

    /**
     * 为登录用户创建 Base 主网 USDC.transfer 支付订单
     */
    createOrderForUser(user, { planId, payerAddress = '' } = {}) {
      if (!isValidEvmAddress(config.treasuryAddress)) {
        return {
          ok: false,
          status: 400,
          code: 'TREASURY_NOT_CONFIGURED',
          message: '平台 Base 收款钱包地址尚未配置，请联系管理员在后台「付费管理」设置',
        };
      }

      const plan = plans.find((item) => item.id === String(planId || '').trim());
      if (!plan || !plan.enabled) {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_PLAN',
          message: '所选订阅套餐不存在或已下架',
        };
      }

      const cleanPayer = String(payerAddress || '').trim();
      if (cleanPayer && !isValidEvmAddress(cleanPayer)) {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_PAYER_ADDRESS',
          message: '付款钱包地址格式无效，请输入正确的 0x EVM 地址',
        };
      }

      const amountUnits = parseUsdcToUnits(plan.priceUsdc);
      if (!amountUnits) {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_PLAN_PRICE',
          message: '套餐价格配置异常，请联系管理员',
        };
      }

      const calldata = encodeErc20TransferCalldata(config.treasuryAddress, amountUnits);
      const eip681Uri = buildEip681UsdcTransferUri({
        treasuryAddress: config.treasuryAddress,
        amountUnits,
        usdcAddress: config.usdcAddress,
        chainId: config.chainId,
      });

      const now = Date.now();
      const orderId = `ord_${now.toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
      const order = {
        orderId,
        uid: user.uid,
        username: user.username,
        planId: plan.id,
        planName: plan.name,
        durationDays: plan.durationDays,
        durationLabel: plan.durationLabel || `${plan.durationDays} 天`,
        amountUsdc: plan.priceUsdc,
        amountUnits,
        paidAmountUnits: null,
        paidAmountUsdc: null,
        chainId: config.chainId,
        chainName: BASE_MAINNET.chainName,
        usdcAddress: config.usdcAddress,
        treasuryAddress: config.treasuryAddress,
        payerAddress: cleanPayer ? normalizeEvmAddress(cleanPayer) : '',
        fromAddress: '',
        txHash: '',
        blockNumber: null,
        confirmations: 0,
        calldata,
        eip681Uri,
        status: 'pending',
        verificationMethod: '',
        verificationNote: '等待用户在 Base 主网完成 USDC.transfer 转账并提交交易哈希',
        createdAt: now,
        expiresAt: now + ORDER_TTL_MS,
        paidAt: null,
      };

      ordersMap.set(orderId, order);
      return { ok: true, order: { ...order } };
    },

    /**
     * 查询当前用户的所有支付订单（按创建时间倒序）
     */
    getOrdersForUser(uid) {
      return Array.from(ordersMap.values())
        .filter((o) => o.uid === uid)
        .sort((a, b) => b.createdAt - a.createdAt)
        .map((o) => ({ ...o }));
    },

    /**
     * 向 Base 主网 JSON-RPC 核验订单对应的 USDC.transfer 交易哈希并激活会员
     */
    async verifyOrderPayment(user, orderId, { txHash, payerAddress = '' } = {}) {
      const order = ordersMap.get(String(orderId || '').trim());
      if (!order) {
        return { ok: false, status: 404, message: '订单不存在或已失效' };
      }
      if (order.uid !== user.uid) {
        return { ok: false, status: 403, message: '无权核验其他用户的支付订单' };
      }

      if (order.status === 'paid') {
        const refreshedUser = getUserByUid(user.uid);
        return {
          ok: true,
          alreadyPaid: true,
          message: '该订单已核验到账，Webhook 会员已生效',
          order: { ...order },
          user: refreshedUser,
          subscription: refreshedUser?.subscription,
          isPaid: Boolean(refreshedUser?.isPaid),
        };
      }

      if (order.status === 'closed') {
        return { ok: false, status: 400, message: '该订单已被管理员关闭，请重新创建订单' };
      }

      const candidateHash = String(txHash || order.txHash || '').trim();
      if (!isValidTxHash(candidateHash)) {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_TX_HASH',
          message: '交易哈希格式无效，请输入完整的 0x 开头 66 位 Base 链交易哈希',
        };
      }

      const normalizedHash = candidateHash.toLowerCase();
      if (usedTxHashes.has(normalizedHash) && order.txHash !== normalizedHash) {
        return {
          ok: false,
          status: 409,
          code: 'TX_ALREADY_USED',
          message: '该链上交易哈希已绑定其他已支付订单，不可重复核验',
        };
      }

      const cleanPayer = String(payerAddress || '').trim();
      if (cleanPayer && !isValidEvmAddress(cleanPayer)) {
        return { ok: false, status: 400, message: '付款钱包地址格式无效' };
      }

      let receipt;
      let currentBlockHex;
      try {
        [receipt, currentBlockHex] = await Promise.all([
          rpcCall('eth_getTransactionReceipt', [normalizedHash]),
          rpcCall('eth_blockNumber', []),
        ]);
      } catch {
        return {
          ok: false,
          status: 502,
          code: 'RPC_UNAVAILABLE',
          message: 'Base 主网 RPC 节点连接失败，请稍后点击「重新核验」或联系管理员',
        };
      }

      const result = verifyUsdcTransferReceipt({
        receipt,
        currentBlockHex,
        expectedTo: order.treasuryAddress,
        expectedUsdcAddress: order.usdcAddress,
        expectedMinAmountUnits: order.amountUnits,
        expectedFrom: order.payerAddress || '',
        minConfirmations: config.minConfirmations,
      });

      if (!result.verified) {
        order.txHash = normalizedHash;
        if (cleanPayer) {
          order.payerAddress = normalizeEvmAddress(cleanPayer);
        }
        order.verificationNote = result.reason;
        return {
          ok: false,
          status: result.pending ? 202 : 400,
          pending: Boolean(result.pending),
          code: result.pending ? 'TX_PENDING' : 'TX_VERIFICATION_FAILED',
          message: result.reason,
          order: { ...order },
        };
      }

      usedTxHashes.add(normalizedHash);
      order.status = 'paid';
      order.txHash = normalizedHash;
      order.fromAddress = result.from;
      if (!order.payerAddress) {
        order.payerAddress = result.from;
      }
      order.paidAmountUnits = result.amountUnits;
      order.paidAmountUsdc = result.amountUsdc;
      order.blockNumber = result.blockNumber;
      order.confirmations = result.confirmations;
      order.paidAt = Date.now();
      order.verificationMethod = 'base_rpc';
      order.verificationNote = `Base 主网 USDC.transfer 核验通过（实付 ${result.amountUsdc} USDC）`;

      const updatedUser = applySubscriptionForOrder(order, {
        source: 'base_usdc',
        note: `Base USDC 链上支付 (${order.orderId})`,
      });

      return {
        ok: true,
        alreadyPaid: false,
        message: 'Base 主网 USDC 付款核验成功，Webhook 会员已开通',
        order: { ...order },
        user: updatedUser,
        subscription: updatedUser?.subscription,
        isPaid: Boolean(updatedUser?.isPaid),
      };
    },

    // ================= 后台管理端支付管控方法 =================

    getAdminOverview({ status = 'all', q = '' } = {}) {
      const allOrders = Array.from(ordersMap.values())
        .sort((a, b) => b.createdAt - a.createdAt)
        .map((o) => ({ ...o }));
      const filteredOrders = filterAdminOrders(allOrders, { status, query: q });

      const paidOrders = allOrders.filter((o) => o.status === 'paid');
      const pendingOrders = allOrders.filter((o) => o.status === 'pending');
      const closedOrders = allOrders.filter((o) => o.status === 'closed');
      const revenueUnits = paidOrders.reduce(
        (sum, o) => sum + BigInt(o.paidAmountUnits || o.amountUnits || '0'),
        0n
      );

      const allUsers = listUsersForAdmin();
      const paidUsersCount = allUsers.filter((u) => u.isPaid).length;
      const expiredUsersCount = allUsers.filter((u) => u.subscriptionSummary?.status === 'expired').length;
      const freeUsersCount = allUsers.length - paidUsersCount;

      return {
        ok: true,
        stats: {
          revenueUsdc: formatUnitsToUsdc(revenueUnits.toString()),
          revenueUnits: revenueUnits.toString(),
          totalOrders: allOrders.length,
          paidOrdersCount: paidOrders.length,
          pendingOrdersCount: pendingOrders.length,
          closedOrdersCount: closedOrders.length,
          paidUsersCount,
          expiredUsersCount,
          freeUsersCount,
        },
        config: getPublicConfig(),
        plans: getSerializedPlans(),
        orders: filteredOrders,
      };
    },

    updateAdminConfig({
      treasuryAddress,
      minConfirmations,
      walletConnectProjectId,
      plans: incomingPlans,
    } = {}) {
      if (treasuryAddress !== undefined) {
        const cleanAddr = String(treasuryAddress || '').trim();
        if (cleanAddr && !isValidEvmAddress(cleanAddr)) {
          return {
            ok: false,
            status: 400,
            message: '收款地址格式无效，请输入有效的 Base / EVM 0x 地址',
          };
        }
        config.treasuryAddress = cleanAddr;
      }

      if (minConfirmations !== undefined) {
        const num = Number(minConfirmations);
        if (!Number.isFinite(num) || num < 1 || num > 20) {
          return {
            ok: false,
            status: 400,
            message: '区块确认数须在 1 到 20 之间',
          };
        }
        config.minConfirmations = Math.round(num);
      }

      if (walletConnectProjectId !== undefined) {
        const cleanWc = String(walletConnectProjectId || '').trim();
        if (cleanWc && !isValidWalletConnectProjectId(cleanWc)) {
          return {
            ok: false,
            status: 400,
            message: 'WalletConnect Project ID 格式无效（需 8~64 位字母、数字、下划线或短横线）',
          };
        }
        config.walletConnectProjectId = cleanWc;
      }

      if (Array.isArray(incomingPlans) && incomingPlans.length > 0) {
        const nextPlans = [];
        for (const item of incomingPlans) {
          const existing = plans.find((p) => p.id === item?.id);
          if (!existing) {
            return { ok: false, status: 400, message: `未知套餐 ID: ${item?.id || ''}` };
          }
          const name = String(item.name ?? existing.name).trim().slice(0, 32);
          const priceText = String(item.priceUsdc ?? existing.priceUsdc).trim();
          const units = parseUsdcToUnits(priceText);
          const durationDays = Number(item.durationDays ?? existing.durationDays);
          if (!name) {
            return { ok: false, status: 400, message: '套餐名称不能为空' };
          }
          if (!units) {
            return { ok: false, status: 400, message: `套餐「${name}」USDC 价格格式无效（需大于 0，最多 6 位小数）` };
          }
          if (!Number.isFinite(durationDays) || durationDays < 1 || durationDays > 3650) {
            return { ok: false, status: 400, message: `套餐「${name}」有效天数须在 1~3650 天之间` };
          }
          nextPlans.push({
            id: existing.id,
            name,
            priceUsdc: formatUnitsToUsdc(units),
            durationDays: Math.round(durationDays),
            durationLabel:
              existing.durationDays === Math.round(durationDays) && existing.durationLabel
                ? existing.durationLabel
                : Math.round(durationDays) === 1
                  ? '24小时'
                  : `${Math.round(durationDays)} 天`,
            description: String(item.description ?? existing.description).trim().slice(0, 120),
            enabled: typeof item.enabled === 'boolean' ? item.enabled : existing.enabled,
          });
        }
        plans = nextPlans;
      }

      config.updatedAt = Date.now();
      return {
        ok: true,
        message: 'Base 主网收款配置与订阅套餐已更新',
        config: getPublicConfig(),
        plans: getSerializedPlans(),
      };
    },

    async verifyOrderAsAdmin(orderId) {
      const order = ordersMap.get(String(orderId || '').trim());
      if (!order) {
        return { ok: false, status: 404, message: '未找到指定订单' };
      }
      if (!order.txHash) {
        return { ok: false, status: 400, message: '该订单尚未提交交易哈希，无法发起链上核验' };
      }
      const owner = getUserByUid(order.uid);
      if (!owner) {
        return { ok: false, status: 404, message: '订单所属用户不存在' };
      }
      return this.verifyOrderPayment(owner, order.orderId, { txHash: order.txHash });
    },

    updateOrderAsAdmin(orderId, { action, txHash = '', note = '' } = {}) {
      const order = ordersMap.get(String(orderId || '').trim());
      if (!order) {
        return { ok: false, status: 404, message: '未找到指定订单' };
      }

      if (action === 'close') {
        if (order.status === 'paid') {
          return { ok: false, status: 400, message: '已支付订单不可直接关闭' };
        }
        order.status = 'closed';
        order.verificationNote = String(note || '').trim() || '管理员已关闭订单';
        return { ok: true, message: '订单已关闭', order: { ...order } };
      }

      if (action === 'mark_paid') {
        if (order.status === 'paid') {
          return { ok: true, message: '订单已是已支付状态', order: { ...order } };
        }
        const cleanTx = String(txHash || order.txHash || '').trim();
        if (cleanTx) {
          if (!isValidTxHash(cleanTx)) {
            return { ok: false, status: 400, message: '交易哈希格式无效（需 0x 开头 66 位十六进制）' };
          }
          const normHash = cleanTx.toLowerCase();
          if (usedTxHashes.has(normHash) && order.txHash !== normHash) {
            return { ok: false, status: 409, message: '该交易哈希已用于其他订单核销' };
          }
          usedTxHashes.add(normHash);
          order.txHash = normHash;
        }
        order.status = 'paid';
        order.paidAmountUnits = order.amountUnits;
        order.paidAmountUsdc = order.amountUsdc;
        order.paidAt = Date.now();
        order.verificationMethod = 'admin_manual';
        order.verificationNote = String(note || '').trim() || '管理员后台人工确认到账并开通';

        const updatedUser = applySubscriptionForOrder(order, {
          source: 'admin_manual',
          note: order.verificationNote,
        });

        return {
          ok: true,
          message: '订单已人工确认到账并开通会员',
          order: { ...order },
          user: updatedUser,
        };
      }

      return { ok: false, status: 400, message: '不支持的订单操作类型' };
    },

    updateUserSubscriptionAsAdmin(uid, { action = 'grant', days = 30, planId = '', note = '' } = {}) {
      const targetUser = getUserByUid(uid);
      if (!targetUser) {
        return { ok: false, status: 404, message: '未找到指定用户' };
      }

      if (action === 'revoke') {
        const updatedUser = updateUserSubscription(uid, {
          planId: 'free',
          planName: '免费版',
          status: 'free',
          expiresAt: null,
          source: 'admin_revoke',
          note: String(note || '').trim() || '管理员撤销 Webhook 付费授权',
        });
        return {
          ok: true,
          message: `已撤销用户 ${targetUser.username} 的付费 Webhook 权限`,
          user: updatedUser,
        };
      }

      if (action === 'grant') {
        const numDays = Number(days);
        if (!Number.isFinite(numDays) || numDays < 1 || numDays > 3650) {
          return { ok: false, status: 400, message: '授权天数须在 1~3650 天之间' };
        }
        const matchedPlan = plans.find((p) => p.id === planId);
        const now = Date.now();
        const nextExpiry = computeExtendedExpiry(targetUser.subscription, Math.round(numDays), now);
        const updatedUser = updateUserSubscription(uid, {
          planId: matchedPlan?.id || targetUser.subscription?.planId || 'custom',
          planName: matchedPlan?.name || '管理员授权会员',
          status: 'active',
          activatedAt: targetUser.subscription?.activatedAt || now,
          expiresAt: nextExpiry,
          source: 'admin_grant',
          note: String(note || '').trim() || `管理员手动开通 ${Math.round(numDays)} 天`,
        });
        return {
          ok: true,
          message: `已为用户 ${targetUser.username} 开通/延长 ${Math.round(numDays)} 天付费权限`,
          user: updatedUser,
        };
      }

      return { ok: false, status: 400, message: '不支持的订阅操作类型' };
    },
  };
}

/**
 * 创建面向用户端的 /api/billing/* Express 路由处理器
 * @param {ReturnType<typeof createBillingService>} billingService
 */
export function createBillingRouter(billingService) {
  return {
    corsGuard(req, res, next) {
      if (typeof res.removeHeader === 'function') {
        res.removeHeader('Access-Control-Allow-Origin');
      }
      const origin = req.headers?.origin;
      if (origin) {
        if (!isAllowedAuthOrigin(origin, req)) {
          return res.status(403).json({ ok: false, message: '拒绝来自未授权来源的请求' });
        }
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      }
      if (req.method === 'OPTIONS') {
        return res.status(204).end();
      }
      return next();
    },

    getPlans(req, res) {
      return res.json({
        ok: true,
        config: billingService.getPublicConfig(),
        plans: billingService.getPublicPlans(),
      });
    },

    getMyBilling(req, res) {
      const auth = resolveAuthenticatedUserFromRequest(req);
      if (auth.errorStatus) {
        return res.status(auth.errorStatus).json({ ok: false, message: auth.errorMessage });
      }
      const liveUser = getUserByUid(auth.user.uid) || auth.user;
      const summary = getSubscriptionSummary(liveUser);
      return res.json({
        ok: true,
        isPaid: summary.isPaid,
        subscription: liveUser.subscription,
        subscriptionSummary: summary,
        webhookUnlocked: summary.isPaid,
        config: billingService.getPublicConfig(),
        plans: billingService.getPublicPlans(),
        orders: billingService.getOrdersForUser(liveUser.uid),
      });
    },

    createOrder(req, res) {
      const auth = resolveAuthenticatedUserFromRequest(req);
      if (auth.errorStatus) {
        return res.status(auth.errorStatus).json({ ok: false, message: auth.errorMessage });
      }
      const { planId, payerAddress } = req.body || {};
      const result = billingService.createOrderForUser(auth.user, { planId, payerAddress });
      if (!result.ok) {
        return res.status(result.status || 400).json(result);
      }
      return res.json(result);
    },

    async verifyOrder(req, res) {
      const auth = resolveAuthenticatedUserFromRequest(req);
      if (auth.errorStatus) {
        return res.status(auth.errorStatus).json({ ok: false, message: auth.errorMessage });
      }
      const orderId = String(req.params?.orderId || '').trim();
      const { txHash, payerAddress } = req.body || {};
      const result = await billingService.verifyOrderPayment(auth.user, orderId, {
        txHash,
        payerAddress,
      });
      if (!result.ok) {
        return res.status(result.status || 400).json(result);
      }
      return res.json(result);
    },
  };
}

/**
 * 统一挂载用户端计费路由 /api/billing/*
 * @param {import('express').Express} targetApp
 * @param {ReturnType<typeof createBillingRouter>} billingRouter
 */
export function mountBillingRoutes(targetApp, billingRouter) {
  targetApp.use('/api/billing', (req, res, next) => billingRouter.corsGuard(req, res, next));
  targetApp.get('/api/billing/plans', (req, res) => billingRouter.getPlans(req, res));
  targetApp.get('/api/billing/me', (req, res) => billingRouter.getMyBilling(req, res));
  targetApp.post('/api/billing/orders', (req, res) => billingRouter.createOrder(req, res));
  targetApp.post('/api/billing/orders/:orderId/verify', (req, res) => billingRouter.verifyOrder(req, res));
}
