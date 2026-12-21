/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import QRCode from 'qrcode';
import { apiUrl } from '@/services/api.js';
import { getAuthToken, setAuthSession, getCurrentUser } from '@/services/auth.js';
import {
  BASE_MAINNET,
  encodeErc20TransferCalldata,
  isValidWalletConnectProjectId,
} from '@/utils/billing-logic.js';

let activeWcProvider = null;

async function safeJson(res) {
  try {
    return await res.json();
  } catch {
    return { ok: false, message: '服务端响应解析失败' };
  }
}

async function billingRequest(path, options = {}) {
  const token = getAuthToken();
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(apiUrl(path), {
    ...options,
    headers,
  });
  const data = await safeJson(res);
  return {
    status: res.status,
    ok: res.ok && data.ok !== false,
    ...data,
  };
}

/**
 * 获取 Base 主网 USDC 收款配置与启用套餐列表
 */
export async function fetchBillingPlans() {
  try {
    return await billingRequest('/api/billing/plans', { method: 'GET' });
  } catch {
    return { ok: false, message: '无法获取订阅套餐配置' };
  }
}

/**
 * 获取当前登录用户的会员订阅状态与历史订单
 */
export async function fetchMyBilling() {
  try {
    return await billingRequest('/api/billing/me', { method: 'GET' });
  } catch {
    return { ok: false, message: '无法获取账户计费信息' };
  }
}

/**
 * 创建 Base 主网 USDC.transfer 订单
 * @param {{ planId: string, payerAddress?: string }} params
 */
export async function createBillingOrder({ planId, payerAddress = '' }) {
  try {
    return await billingRequest('/api/billing/orders', {
      method: 'POST',
      body: JSON.stringify({ planId, payerAddress }),
    });
  } catch {
    return { ok: false, message: '创建支付订单失败，请检查网络连接' };
  }
}

/**
 * 提交 Base 主网交易哈希供服务端 JSON-RPC 严格核验并开通会员
 * @param {string} orderId
 * @param {{ txHash: string, payerAddress?: string }} params
 */
export async function verifyBillingOrderTx(orderId, { txHash, payerAddress = '' }) {
  try {
    const res = await billingRequest(`/api/billing/orders/${encodeURIComponent(orderId)}/verify`, {
      method: 'POST',
      body: JSON.stringify({ txHash, payerAddress }),
    });
    if (res.ok && res.user) {
      const token = getAuthToken();
      if (token) {
        setAuthSession(res.user, token);
      }
    }
    return res;
  } catch {
    return { ok: false, message: '链上核验请求失败，请稍后重试' };
  }
}

/**
 * 将钱包连接 URI 或 EIP-681 支付串渲染为本地二维码 Data URL
 * @param {string} value
 * @returns {Promise<string>}
 */
export async function generateQrDataUrl(value) {
  if (!value || typeof value !== 'string') return '';
  try {
    return await QRCode.toDataURL(value, {
      width: 220,
      margin: 1,
      color: {
        dark: '#0f172a',
        light: '#ffffff',
      },
    });
  } catch {
    return '';
  }
}

/**
 * 检查浏览器是否具备可用的 EVM 钱包注入对象
 */
export function hasBrowserWallet() {
  return typeof window !== 'undefined' && Boolean(window.ethereum && typeof window.ethereum.request === 'function');
}

/**
 * 复用任意 EIP-1193 Provider（浏览器钱包或 WalletConnect）切换 Base 主网并发送 USDC.transfer
 * @param {any} provider
 * @param {{ treasuryAddress: string, usdcAddress?: string, amountUnits: string }} params
 */
async function executeBaseUsdcTransferWithProvider(
  provider,
  { treasuryAddress, usdcAddress = BASE_MAINNET.usdcAddress, amountUnits }
) {
  try {
    const accounts = await provider.request({ method: 'eth_requestAccounts' });
    const payerAddress = Array.isArray(accounts) && accounts[0] ? String(accounts[0]) : '';
    if (!payerAddress) {
      return { ok: false, message: '未获取到已授权的钱包账户地址' };
    }

    // 切换或添加 Base 主网（Chain ID: 8453 / 0x2105）
    try {
      await provider.request({
        method: 'wallet_switchEthereumChain',
        params: [{ chainId: BASE_MAINNET.chainIdHex }],
      });
    } catch (switchErr) {
      if (switchErr?.code === 4902) {
        await provider.request({
          method: 'wallet_addEthereumChain',
          params: [
            {
              chainId: BASE_MAINNET.chainIdHex,
              chainName: BASE_MAINNET.chainName,
              nativeCurrency: BASE_MAINNET.nativeCurrency,
              rpcUrls: BASE_MAINNET.rpcUrls,
              blockExplorerUrls: [BASE_MAINNET.explorerUrl],
            },
          ],
        });
      } else {
        throw switchErr;
      }
    }

    const data = encodeErc20TransferCalldata(treasuryAddress, amountUnits);
    const txHash = await provider.request({
      method: 'eth_sendTransaction',
      params: [
        {
          from: payerAddress,
          to: usdcAddress,
          data,
          value: '0x0',
        },
      ],
    });

    if (!txHash || typeof txHash !== 'string') {
      return { ok: false, message: '钱包未返回有效的交易哈希' };
    }

    return {
      ok: true,
      txHash,
      payerAddress,
      currentUser: getCurrentUser(),
    };
  } catch (err) {
    if (err?.code === 4001 || /reject|denied|cancel/i.test(String(err?.message || ''))) {
      return { ok: false, code: 'USER_REJECTED', message: '您已取消钱包交易签名' };
    }
    return {
      ok: false,
      message: err?.message || '钱包发起 Base USDC.transfer 失败',
    };
  }
}

/**
 * 调用浏览器 EVM 钱包切换至 Base 主网 (8453) 并发起 USDC.transfer(treasuryAddress, amountUnits)
 * @param {{ treasuryAddress: string, usdcAddress?: string, amountUnits: string }} params
 */
export async function sendBaseUsdcTransferWithWallet({
  treasuryAddress,
  usdcAddress = BASE_MAINNET.usdcAddress,
  amountUnits,
}) {
  if (!hasBrowserWallet()) {
    return {
      ok: false,
      code: 'NO_WALLET',
      message: '当前浏览器未检测到钱包插件，可使用下方的 WalletConnect 或手机扫码直付',
    };
  }
  return executeBaseUsdcTransferWithProvider(window.ethereum, {
    treasuryAddress,
    usdcAddress,
    amountUnits,
  });
}

/**
 * 连接浏览器 EVM 钱包获取付款地址
 */
export async function connectBrowserWalletAccount() {
  if (!hasBrowserWallet()) {
    return {
      ok: false,
      code: 'NO_WALLET',
      message: '当前浏览器未检测到钱包扩展，请改用 WalletConnect 手机钱包连接',
    };
  }
  try {
    const accounts = await window.ethereum.request({ method: 'eth_requestAccounts' });
    const address = Array.isArray(accounts) && accounts[0] ? String(accounts[0]) : '';
    if (!address) {
      return { ok: false, message: '未获取到浏览器钱包账户地址' };
    }
    return { ok: true, address };
  } catch (err) {
    if (err?.code === 4001 || /reject|denied|cancel/i.test(String(err?.message || ''))) {
      return { ok: false, code: 'USER_REJECTED', message: '您已取消浏览器钱包连接授权' };
    }
    return { ok: false, message: err?.message || '连接浏览器钱包失败' };
  }
}

/**
 * 断开当前活跃的 WalletConnect 会话
 */
export async function disconnectWalletConnectSession() {
  if (!activeWcProvider) return;
  try {
    await activeWcProvider.disconnect();
  } catch {
    // ignore disconnect errors
  } finally {
    activeWcProvider = null;
  }
}

/**
 * 初始化或复用 WalletConnect v2 会话并连接手机端钱包（MetaMask / Coinbase / Trust / OKX 等）
 * @param {object} params
 * @param {string} [params.projectId]
 * @param {(uri: string) => void} [params.onUri]
 */
export async function connectWalletConnectSession({ projectId, onUri } = {}) {
  const effectiveProjectId = String(
    projectId ||
      (typeof import.meta !== 'undefined' && import.meta.env?.VITE_WALLETCONNECT_PROJECT_ID) ||
      ''
  ).trim();

  if (!isValidWalletConnectProjectId(effectiveProjectId)) {
    return {
      ok: false,
      code: 'WALLETCONNECT_NOT_CONFIGURED',
      message:
        '尚未配置 WalletConnect Project ID，请在 /admin「付费管理」填写从 cloud.reown.com 申请的 Project ID；创建订单后仍可使用手机钱包二维码 / App 直付转账',
    };
  }

  try {
    if (activeWcProvider && Array.isArray(activeWcProvider.accounts) && activeWcProvider.accounts[0]) {
      return {
        ok: true,
        address: String(activeWcProvider.accounts[0]),
        provider: activeWcProvider,
      };
    }

    const { EthereumProvider } = await import('@walletconnect/ethereum-provider');

    if (activeWcProvider) {
      await disconnectWalletConnectSession();
    }

    const origin =
      typeof window !== 'undefined' && window.location?.origin
        ? window.location.origin
        : 'http://localhost:3000';

    const provider = await EthereumProvider.init({
      projectId: effectiveProjectId,
      chains: [BASE_MAINNET.chainId],
      optionalChains: [BASE_MAINNET.chainId],
      showQrModal: true,
      rpcMap: {
        [BASE_MAINNET.chainId]: BASE_MAINNET.rpcUrls[0],
      },
      methods: ['eth_sendTransaction', 'wallet_switchEthereumChain', 'wallet_addEthereumChain'],
      events: ['chainChanged', 'accountsChanged'],
      metadata: {
        name: '番茄响铃器 · Webhook 会员',
        description: 'Base 主网 USDC.transfer 开通 Webhook 与 TradingView 警报会员',
        url: origin,
        icons: [],
      },
      qrModalOptions: {
        themeMode: 'light',
      },
    });

    activeWcProvider = provider;

    provider.on('display_uri', (uri) => {
      if (typeof uri === 'string' && typeof onUri === 'function') {
        onUri(uri);
      }
    });

    const accounts = await provider.connect();
    const address =
      (Array.isArray(accounts) && accounts[0]) ||
      (Array.isArray(provider.accounts) && provider.accounts[0]) ||
      '';

    return {
      ok: true,
      address: address ? String(address) : '',
      provider,
    };
  } catch (err) {
    const msg = String(err?.message || '');
    if (/user rejected|cancelled|closed/i.test(msg)) {
      return { ok: false, code: 'USER_REJECTED', message: '已取消 WalletConnect 手机钱包连接' };
    }
    return {
      ok: false,
      message: msg || 'WalletConnect 连接失败，请重试或改用手机扫码直付',
    };
  }
}

/**
 * 通过 WalletConnect v2 连接手机端钱包（MetaMask / Coinbase / Trust / OKX 等），切换 Base 主网并执行 USDC.transfer
 * @param {object} params
 * @param {string} [params.projectId]
 * @param {string} params.treasuryAddress
 * @param {string} [params.usdcAddress]
 * @param {string} params.amountUnits
 * @param {(uri: string) => void} [params.onUri]
 */
export async function sendBaseUsdcTransferWithWalletConnect({
  projectId,
  treasuryAddress,
  usdcAddress = BASE_MAINNET.usdcAddress,
  amountUnits,
  onUri,
}) {
  const sessionRes = await connectWalletConnectSession({ projectId, onUri });
  if (!sessionRes.ok || !sessionRes.provider) {
    return sessionRes;
  }

  return executeBaseUsdcTransferWithProvider(sessionRes.provider, {
    treasuryAddress,
    usdcAddress,
    amountUnits,
  });
}
