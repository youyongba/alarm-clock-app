/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Base 主网 USDC.transfer 计费与链上回执校验纯逻辑模块（纯 JavaScript）
 * 前后端共用：ERC-20 calldata 编码、EIP-681 付款 URI、6 位精度金额换算、回执事件解析与会员有效期计算
 */

export const BASE_MAINNET = {
  chainId: 8453,
  chainIdHex: '0x2105',
  chainName: 'Base',
  nativeCurrency: {
    name: 'Ether',
    symbol: 'ETH',
    decimals: 18,
  },
  rpcUrls: ['https://mainnet.base.org'],
  explorerUrl: 'https://basescan.org',
  usdcAddress: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
  decimals: 6,
  // ERC-20 transfer(address,uint256) 方法选择器
  transferMethodId: '0xa9059cbb',
  // ERC-20 Transfer(address indexed from, address indexed to, uint256 value) 事件签名哈希
  transferEventTopic: '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef',
};

const EVM_ADDRESS_REGEX = /^0x[0-9a-fA-F]{40}$/;
const TX_HASH_REGEX = /^0x[0-9a-fA-F]{64}$/;
const TOPIC_HEX_REGEX = /^0x[0-9a-fA-F]{64}$/;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * 校验以太坊 / Base 链地址格式
 * @param {string} address
 * @returns {boolean}
 */
export function isValidEvmAddress(address) {
  return typeof address === 'string' && EVM_ADDRESS_REGEX.test(address.trim());
}

/**
 * 规范化 EVM 地址为小写 0x 格式，不合法返回空字符串
 * @param {string} address
 * @returns {string}
 */
export function normalizeEvmAddress(address) {
  if (!isValidEvmAddress(address)) return '';
  return address.trim().toLowerCase();
}

/**
 * 校验交易哈希格式（0x + 64位十六进制）
 * @param {string} txHash
 * @returns {boolean}
 */
export function isValidTxHash(txHash) {
  return typeof txHash === 'string' && TX_HASH_REGEX.test(txHash.trim());
}

/**
 * 校验 WalletConnect / Reown Project ID 格式
 * @param {string} projectId
 * @returns {boolean}
 */
export function isValidWalletConnectProjectId(projectId) {
  return typeof projectId === 'string' && /^[a-zA-Z0-9_-]{8,64}$/.test(projectId.trim());
}

/**
 * 生成手机端常用 EVM 钱包 App 的直连跳转链接（支持 WalletConnect v2 URI 与 EIP-681 USDC.transfer）
 * @param {{ eip681Uri?: string, wcUri?: string }} params
 */
export function buildMobileWalletPaymentLinks({ eip681Uri = '', wcUri = '' } = {}) {
  const links = [];
  if (wcUri) {
    const encodedWc = encodeURIComponent(wcUri);
    links.push(
      { id: 'metamask-wc', label: 'MetaMask', href: `https://metamask.app.link/wc?uri=${encodedWc}` },
      { id: 'coinbase-wc', label: 'Base / Coinbase', href: `https://go.cb-w.com/wc?uri=${encodedWc}` },
      { id: 'trust-wc', label: 'Trust Wallet', href: `https://link.trustwallet.com/wc?uri=${encodedWc}` },
      { id: 'okx-wc', label: 'OKX Wallet', href: `okx://wallet/dapp/wc?uri=${encodedWc}` }
    );
    return links;
  }

  if (eip681Uri) {
    links.push(
      { id: 'eip681-native', label: '系统默认钱包直付', href: eip681Uri },
      {
        id: 'metamask-send',
        label: 'MetaMask 扫码/直付',
        href: `https://metamask.app.link/send/${eip681Uri.replace(/^ethereum:/, '')}`,
      }
    );
  }
  return links;
}

/**
 * 将 USDC 字符串或数字转换为链上最小单位整数字符串（6 位小数，1 USDC = 1000000）
 * @param {string | number} amount
 * @returns {string | null}
 */
export function parseUsdcToUnits(amount) {
  if (amount === null || amount === undefined) return null;
  const text = String(amount).trim();
  if (!/^\d+(?:\.\d{1,6})?$/.test(text)) {
    return null;
  }
  const [whole, frac = ''] = text.split('.');
  const paddedFrac = frac.padEnd(BASE_MAINNET.decimals, '0');
  try {
    const units = BigInt(whole) * 1000000n + BigInt(paddedFrac);
    if (units <= 0n) return null;
    return units.toString();
  } catch {
    return null;
  }
}

/**
 * 将 USDC 最小单位（6 位小数）格式化为可读金额字符串
 * @param {string | number | bigint} units
 * @param {{ trimTrailing?: boolean }} [options]
 * @returns {string}
 */
export function formatUnitsToUsdc(units, { trimTrailing = true } = {}) {
  try {
    const value = BigInt(units ?? 0);
    const negative = value < 0n;
    const abs = negative ? -value : value;
    const whole = abs / 1000000n;
    let frac = (abs % 1000000n).toString().padStart(6, '0');
    if (trimTrailing) {
      frac = frac.replace(/0+$/, '');
    }
    const prefix = negative ? '-' : '';
    return frac ? `${prefix}${whole}.${frac}` : `${prefix}${whole}`;
  } catch {
    return '0';
  }
}

/**
 * 编码 Base 主网 USDC.transfer(address to, uint256 value) 调用数据 calldata
 * @param {string} toAddress
 * @param {string | number | bigint} amountUnits
 * @returns {string}
 */
export function encodeErc20TransferCalldata(toAddress, amountUnits) {
  if (!isValidEvmAddress(toAddress)) {
    throw new Error('无效的收款钱包地址');
  }
  let units;
  try {
    units = BigInt(amountUnits);
  } catch {
    throw new Error('无效的 USDC 转账金额');
  }
  if (units <= 0n) {
    throw new Error('USDC 转账金额必须大于 0');
  }
  const addrWord = toAddress.trim().slice(2).toLowerCase().padStart(64, '0');
  const amountWord = units.toString(16).padStart(64, '0');
  return `${BASE_MAINNET.transferMethodId}${addrWord}${amountWord}`;
}

/**
 * 构造符合 EIP-681 标准的 Base 主网 USDC.transfer 付款 URI
 * @param {{ treasuryAddress: string, amountUnits: string | number | bigint, usdcAddress?: string, chainId?: number }} params
 * @returns {string}
 */
export function buildEip681UsdcTransferUri({
  treasuryAddress,
  amountUnits,
  usdcAddress = BASE_MAINNET.usdcAddress,
  chainId = BASE_MAINNET.chainId,
}) {
  if (!isValidEvmAddress(treasuryAddress) || !isValidEvmAddress(usdcAddress)) {
    return '';
  }
  let units;
  try {
    units = BigInt(amountUnits);
  } catch {
    return '';
  }
  if (units <= 0n) return '';
  return `ethereum:${usdcAddress.trim()}@${chainId}/transfer?address=${treasuryAddress.trim()}&uint256=${units.toString()}`;
}

/**
 * 将 32 字节日志 Topic 解析为小写 20 字节 EVM 地址
 * @param {string} topicHex
 * @returns {string}
 */
export function topicToEvmAddress(topicHex) {
  if (typeof topicHex !== 'string' || !TOPIC_HEX_REGEX.test(topicHex.trim())) {
    return '';
  }
  return `0x${topicHex.trim().slice(-40).toLowerCase()}`;
}

/**
 * 从交易回执日志中提取 Base 主网 USDC 的 Transfer 事件列表
 * @param {object} receipt
 * @param {string} [usdcAddress]
 * @returns {Array<{ from: string, to: string, amountUnits: string, logIndex: number }>}
 */
export function extractUsdcTransfersFromReceipt(receipt, usdcAddress = BASE_MAINNET.usdcAddress) {
  if (!receipt || !Array.isArray(receipt.logs)) return [];
  const targetContract = normalizeEvmAddress(usdcAddress);
  if (!targetContract) return [];

  const transfers = [];
  for (let i = 0; i < receipt.logs.length; i += 1) {
    const log = receipt.logs[i];
    if (!log || normalizeEvmAddress(log.address) !== targetContract) continue;
    if (!Array.isArray(log.topics) || log.topics.length < 3) continue;
    if (String(log.topics[0] || '').toLowerCase() !== BASE_MAINNET.transferEventTopic) continue;

    const from = topicToEvmAddress(log.topics[1]);
    const to = topicToEvmAddress(log.topics[2]);
    if (!from || !to) continue;

    const rawData = typeof log.data === 'string' ? log.data.trim() : '';
    if (!/^0x[0-9a-fA-F]+$/.test(rawData)) continue;

    try {
      const value = BigInt(rawData);
      if (value < 0n) continue;
      transfers.push({
        from,
        to,
        amountUnits: value.toString(),
        logIndex: i,
      });
    } catch {
      // skip malformed log data
    }
  }
  return transfers;
}

/**
 * 根据 Base 主网 RPC 返回的交易回执严格校验 USDC.transfer 付款是否有效
 * @param {object} params
 * @param {object | null} params.receipt
 * @param {string} [params.currentBlockHex]
 * @param {string} params.expectedTo
 * @param {string} [params.expectedUsdcAddress]
 * @param {string | number | bigint} params.expectedMinAmountUnits
 * @param {string} [params.expectedFrom]
 * @param {number} [params.minConfirmations=1]
 */
export function verifyUsdcTransferReceipt({
  receipt,
  currentBlockHex = '',
  expectedTo,
  expectedUsdcAddress = BASE_MAINNET.usdcAddress,
  expectedMinAmountUnits,
  expectedFrom = '',
  minConfirmations = 1,
}) {
  if (!receipt) {
    return {
      verified: false,
      pending: true,
      reason: '交易尚未被 Base 主网打包确认，请等待几秒后重新核验',
    };
  }

  const txStatus = String(receipt.status || '').toLowerCase();
  if (txStatus !== '0x1' && receipt.status !== 1 && receipt.status !== true) {
    return {
      verified: false,
      pending: false,
      reason: '链上交易执行失败（Reverted），未能完成 USDC 转账',
    };
  }

  const normalizedTo = normalizeEvmAddress(expectedTo);
  if (!normalizedTo) {
    return {
      verified: false,
      pending: false,
      reason: '平台 Base 收款地址配置无效',
    };
  }

  let requiredUnits;
  try {
    requiredUnits = BigInt(expectedMinAmountUnits);
  } catch {
    return {
      verified: false,
      pending: false,
      reason: '订单金额配置无效',
    };
  }

  let receiptBlock = 0;
  let headBlock = 0;
  try {
    receiptBlock = receipt.blockNumber ? Number(BigInt(receipt.blockNumber)) : 0;
    headBlock = currentBlockHex ? Number(BigInt(currentBlockHex)) : receiptBlock;
  } catch {
    receiptBlock = 0;
    headBlock = 0;
  }

  const confirmations = receiptBlock > 0 ? Math.max(0, headBlock - receiptBlock + 1) : 0;
  const requiredConfs = Math.max(1, Number(minConfirmations) || 1);
  if (confirmations < requiredConfs) {
    return {
      verified: false,
      pending: true,
      confirmations,
      requiredConfirmations: requiredConfs,
      reason: `链上确认中（当前 ${confirmations}/${requiredConfs} 个区块确认），请稍后重试`,
    };
  }

  const transfers = extractUsdcTransfersFromReceipt(receipt, expectedUsdcAddress);
  const matchingTo = transfers.filter((item) => item.to === normalizedTo);

  if (matchingTo.length === 0) {
    return {
      verified: false,
      pending: false,
      reason: '交易回执中未检测到转入平台收款钱包的 Base 主网 USDC Transfer 事件',
    };
  }

  const normalizedExpectedFrom = normalizeEvmAddress(expectedFrom);
  const relevantTransfers = normalizedExpectedFrom
    ? matchingTo.filter((item) => item.from === normalizedExpectedFrom)
    : matchingTo;

  if (normalizedExpectedFrom && relevantTransfers.length === 0) {
    return {
      verified: false,
      pending: false,
      reason: '付款地址与订单绑定的钱包地址不一致，请使用实际付款订单核验',
    };
  }

  const totalUnits = relevantTransfers.reduce((sum, item) => sum + BigInt(item.amountUnits), 0n);
  if (totalUnits < requiredUnits) {
    return {
      verified: false,
      pending: false,
      paidAmountUnits: totalUnits.toString(),
      paidAmountUsdc: formatUnitsToUsdc(totalUnits),
      reason: `实付金额 ${formatUnitsToUsdc(totalUnits)} USDC 低于订单应付 ${formatUnitsToUsdc(requiredUnits)} USDC`,
    };
  }

  return {
    verified: true,
    pending: false,
    from: relevantTransfers[0].from,
    to: normalizedTo,
    amountUnits: totalUnits.toString(),
    amountUsdc: formatUnitsToUsdc(totalUnits),
    blockNumber: receiptBlock,
    confirmations,
  };
}

/**
 * 构建默认免费会员订阅状态对象
 * @param {object} [seed]
 * @returns {object}
 */
export function createDefaultSubscription(seed = {}) {
  return {
    planId: 'free',
    planName: '免费版',
    status: 'free',
    activatedAt: null,
    expiresAt: null,
    lastTxHash: null,
    totalPaidUsdcUnits: '0',
    source: 'free',
    note: '',
    ...seed,
  };
}

/**
 * 判断订阅在当前时间是否处于有效付费期内
 * @param {object | null | undefined} subscription
 * @param {number} [now]
 * @returns {boolean}
 */
export function isSubscriptionActive(subscription, now = Date.now()) {
  if (!subscription || typeof subscription !== 'object') return false;
  if (subscription.status !== 'active') return false;
  if (typeof subscription.expiresAt !== 'number' || !Number.isFinite(subscription.expiresAt)) {
    return false;
  }
  return subscription.expiresAt > now;
}

/**
 * 计算叠加续费后的新到期时间戳（若仍在有效期内则在原到期时间上累加天数）
 * @param {object | null | undefined} currentSubscription
 * @param {number} durationDays
 * @param {number} [now]
 * @returns {number}
 */
export function computeExtendedExpiry(currentSubscription, durationDays, now = Date.now()) {
  const days = Math.max(1, Math.round(Number(durationDays) || 30));
  const baseTime = isSubscriptionActive(currentSubscription, now)
    ? currentSubscription.expiresAt
    : now;
  return baseTime + days * DAY_MS;
}

/**
 * 提取供前后端展示与鉴权判定的统一会员摘要
 * @param {object | null | undefined} user
 * @param {number} [now]
 */
export function getSubscriptionSummary(user, now = Date.now()) {
  const sub = user?.subscription || createDefaultSubscription();
  const active = isSubscriptionActive(sub, now);
  const hasExpired = !active && typeof sub.expiresAt === 'number' && sub.expiresAt > 0;
  const status = active ? 'active' : hasExpired ? 'expired' : 'free';
  const remainingMs = active ? Math.max(0, sub.expiresAt - now) : 0;
  const remainingDays = active ? Math.max(1, Math.ceil(remainingMs / DAY_MS)) : 0;
  const remainingHours = active ? Math.max(1, Math.ceil(remainingMs / (60 * 60 * 1000))) : 0;

  return {
    isPaid: active,
    status,
    planId: sub.planId || 'free',
    planName: active ? sub.planName || '付费会员' : hasExpired ? `${sub.planName || '付费会员'}（已过期）` : '免费版',
    expiresAt: sub.expiresAt || null,
    activatedAt: sub.activatedAt || null,
    lastTxHash: sub.lastTxHash || null,
    totalPaidUsdcUnits: sub.totalPaidUsdcUnits || '0',
    source: sub.source || 'free',
    note: sub.note || '',
    remainingDays,
    remainingHours,
  };
}
