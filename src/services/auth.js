/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * 前端用户认证与个人中心服务（纯 JavaScript）
 * - Web 前端与独立 Mobile 前端通过 apiUrl() 共用同一个后端服务
 * - 仅支持用户名 + 密码登录，密码在客户端经服务端 RSA-OAEP-256 公钥加密后传输
 * - 未注册的用户名在首次登录时由服务端自动完成注册
 * - 会话令牌仅保存在当前页面内存中，不写入 localStorage / sessionStorage
 */

import { apiUrl } from '@/services/api.js';
import { encryptPasswordWithRsa } from '@/utils/rsa-logic.js';

const LEGACY_STORAGE_KEYS = ['pomodoro_current_user', 'pomodoro_auth_token'];

let currentUser = null;
let currentToken = null;
let cachedPublicKey = null;
const authListeners = new Set();

// 清理历史版本可能残留在本地存储中的令牌与用户缓存
try {
  if (typeof window !== 'undefined' && window.localStorage) {
    LEGACY_STORAGE_KEYS.forEach((key) => window.localStorage.removeItem(key));
  }
} catch {
  // 忽略隐私模式或受限存储环境异常
}

/**
 * 触发认证状态变更通知
 */
function notifyListeners() {
  authListeners.forEach((fn) => {
    try {
      fn(currentUser, currentToken);
    } catch (e) {
      console.error('[Auth Listener Error]:', e);
    }
  });
}

/**
 * 安全解析响应 JSON
 * @param {Response} res
 * @returns {Promise<object>}
 */
async function safeParseJson(res) {
  try {
    return await res.json();
  } catch {
    return {};
  }
}

/**
 * 保存登录态（仅存内存）
 * @param {object} user
 * @param {string} token
 */
export function setAuthSession(user, token) {
  currentUser = user;
  currentToken = token;
  notifyListeners();
}

/**
 * 清除登录态（退出登录）
 */
export function clearAuthSession() {
  const token = currentToken;
  currentUser = null;
  currentToken = null;

  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      LEGACY_STORAGE_KEYS.forEach((key) => window.localStorage.removeItem(key));
    }
  } catch {
    // ignore
  }

  if (token) {
    fetch(apiUrl('/api/auth/logout'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
    }).catch(() => {});
  }

  notifyListeners();
}

/**
 * 清除本地缓存的 RSA 公钥
 */
export function clearCachedPublicKey() {
  cachedPublicKey = null;
}

/**
 * 获取服务端 RSA-OAEP-256 公钥
 * @param {{ forceRefresh?: boolean }} [options]
 * @returns {Promise<{ ok: boolean, keyId?: string, publicKey?: string, message?: string }>}
 */
export async function fetchAuthPublicKey({ forceRefresh = false } = {}) {
  if (!forceRefresh && cachedPublicKey?.publicKey && cachedPublicKey?.keyId) {
    return {
      ok: true,
      keyId: cachedPublicKey.keyId,
      publicKey: cachedPublicKey.publicKey,
    };
  }

  try {
    const res = await fetch(apiUrl('/api/auth/public-key'), {
      method: 'GET',
      cache: 'no-store',
    });
    const data = await safeParseJson(res);
    if (res.ok && data.ok && typeof data.publicKey === 'string' && typeof data.keyId === 'string') {
      cachedPublicKey = {
        keyId: data.keyId,
        publicKey: data.publicKey,
      };
      return { ok: true, keyId: data.keyId, publicKey: data.publicKey };
    }
    return { ok: false, message: data.message || '获取加密公钥失败' };
  } catch {
    return { ok: false, message: '无法连接认证服务，请稍后重试' };
  }
}

/**
 * 获取当前登录用户信息
 * @returns {object | null}
 */
export function getCurrentUser() {
  return currentUser;
}

/**
 * 获取当前认证 Token
 * @returns {string | null}
 */
export function getAuthToken() {
  return currentToken;
}

/**
 * 判断是否已登录
 * @returns {boolean}
 */
export function isLoggedIn() {
  return !!(currentUser && currentToken);
}

/**
 * 订阅用户登录态变化
 * @param {(user: object|null, token: string|null) => void} listener
 * @returns {() => void} 取消订阅函数
 */
export function subscribeAuth(listener) {
  authListeners.add(listener);
  listener(currentUser, currentToken);
  return () => {
    authListeners.delete(listener);
  };
}

/**
 * 内部单次 RSA 登录请求
 * @param {{ username: string, password: string, forceRefreshKey: boolean }} params
 */
async function submitEncryptedLogin({ username, password, forceRefreshKey }) {
  const keyRes = await fetchAuthPublicKey({ forceRefresh: forceRefreshKey });
  if (!keyRes.ok || !keyRes.publicKey || !keyRes.keyId) {
    return { ok: false, message: keyRes.message || '获取加密公钥失败' };
  }

  let encryptedPassword = '';
  try {
    encryptedPassword = await encryptPasswordWithRsa(password, keyRes.publicKey);
  } catch (err) {
    return { ok: false, message: err?.message || '密码加密失败，请重试' };
  }

  const res = await fetch(apiUrl('/api/auth/login'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: username.trim(),
      encryptedPassword,
      keyId: keyRes.keyId,
    }),
  });
  const data = await safeParseJson(res);

  if (res.ok && data.ok && data.user && data.token) {
    setAuthSession(data.user, data.token);
    return {
      ok: true,
      user: data.user,
      isNewUser: Boolean(data.isNewUser),
      message: data.message || '登录成功',
    };
  }

  return {
    ok: false,
    code: data.code,
    status: res.status,
    message: data.message || '登录失败，请重试',
  };
}

/**
 * 用户名 + 密码 RSA 加密登录（未注册用户首次登录自动注册）
 * 若服务端重启导致缓存公钥过期，自动刷新公钥并重试一次
 * @param {{ username: string, password: string }} params
 * @returns {Promise<{ ok: boolean, user?: object, isNewUser?: boolean, message?: string }>}
 */
export async function loginWithPassword({ username, password }) {
  try {
    const firstAttempt = await submitEncryptedLogin({
      username,
      password,
      forceRefreshKey: false,
    });

    if (
      !firstAttempt.ok &&
      (firstAttempt.code === 'PUBLIC_KEY_EXPIRED' || firstAttempt.code === 'DECRYPT_FAILED')
    ) {
      clearCachedPublicKey();
      return await submitEncryptedLogin({
        username,
        password,
        forceRefreshKey: true,
      });
    }

    return firstAttempt;
  } catch {
    return { ok: false, message: '网络请求失败，请检查连接后重试' };
  }
}

/**
 * 向服务端校验并刷新当前登录用户信息
 * @returns {Promise<{ ok: boolean, user?: object, message?: string }>}
 */
export async function fetchCurrentUser() {
  if (!currentToken) {
    return { ok: false, message: '请先登录' };
  }
  try {
    const res = await fetch(apiUrl('/api/auth/me'), {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${currentToken}`,
      },
    });
    const data = await safeParseJson(res);
    if (res.ok && data.ok && data.user) {
      setAuthSession(data.user, currentToken);
      return { ok: true, user: data.user };
    }
    if (res.status === 401 || res.status === 403) {
      currentUser = null;
      currentToken = null;
      notifyListeners();
    }
    return { ok: false, message: data.message || '获取用户信息失败' };
  } catch {
    return { ok: false, message: '网络请求失败，请稍后重试' };
  }
}

/**
 * 更新用户个人资料
 * @param {object} updates
 * @returns {Promise<{ ok: boolean, user?: object, message?: string }>}
 */
export async function updateProfile(updates) {
  if (!currentToken) {
    return { ok: false, message: '请先登录' };
  }
  try {
    const res = await fetch(apiUrl('/api/auth/update-profile'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${currentToken}`,
      },
      body: JSON.stringify(updates),
    });
    const data = await safeParseJson(res);
    if (res.ok && data.ok && data.user) {
      setAuthSession(data.user, currentToken);
      return { ok: true, user: data.user, message: data.message };
    }
    return { ok: false, message: data.message || '更新资料失败' };
  } catch {
    return { ok: false, message: '网络请求失败，请稍后重试' };
  }
}
