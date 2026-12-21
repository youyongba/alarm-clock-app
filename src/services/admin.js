/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { apiUrl } from '@/services/api.js';

/**
 * 后台管理端 API 客户端（纯 JavaScript）
 * 安全规范：adminToken 仅保存在 JS 内存中，严禁持久化到 localStorage / sessionStorage
 */
let adminToken = null;
let currentAdmin = null;
const listeners = new Set();

function notifyAdminListeners() {
  listeners.forEach((fn) => {
    try {
      fn(currentAdmin, adminToken);
    } catch {
      // ignore listener errors
    }
  });
}

export function getAdminToken() {
  return adminToken;
}

export function getCurrentAdmin() {
  return currentAdmin;
}

export function setAdminSession(admin, token) {
  currentAdmin = admin || null;
  adminToken = token || null;
  notifyAdminListeners();
}

export function clearAdminSession() {
  currentAdmin = null;
  adminToken = null;
  notifyAdminListeners();
}

export function subscribeAdminAuth(listener) {
  listeners.add(listener);
  listener(currentAdmin, adminToken);
  return () => {
    listeners.delete(listener);
  };
}

async function adminRequest(path, options = {}) {
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };

  if (adminToken) {
    headers.Authorization = `Bearer ${adminToken}`;
  }

  const res = await fetch(apiUrl(path), {
    ...options,
    headers,
  });

  let data = {};
  try {
    data = await res.json();
  } catch {
    data = { ok: false, message: '服务端响应解析失败' };
  }

  if (res.status === 401 && adminToken) {
    clearAdminSession();
  }

  return { status: res.status, ok: res.ok && data.ok !== false, ...data };
}

export async function fetchAdminAuthStatus() {
  try {
    return await adminRequest('/api/admin/auth/status', { method: 'GET' });
  } catch (err) {
    return { ok: false, message: `无法连接后端服务: ${err.message}` };
  }
}

export async function setupAdminPassword({ username = 'admin', password, confirmPassword }) {
  try {
    const res = await adminRequest('/api/admin/auth/setup', {
      method: 'POST',
      body: JSON.stringify({ username, password, confirmPassword }),
    });
    if (res.ok && res.token) {
      setAdminSession(res.admin, res.token);
    }
    return res;
  } catch (err) {
    return { ok: false, message: `初始化请求失败: ${err.message}` };
  }
}

export async function loginAdmin({ username = 'admin', password }) {
  try {
    const res = await adminRequest('/api/admin/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    });
    if (res.ok && res.token) {
      setAdminSession(res.admin, res.token);
    }
    return res;
  } catch (err) {
    return { ok: false, message: `登录请求失败: ${err.message}` };
  }
}

export async function logoutAdmin() {
  try {
    if (adminToken) {
      await adminRequest('/api/admin/auth/logout', { method: 'POST' });
    }
  } finally {
    clearAdminSession();
  }
}

export async function changeAdminPassword({ currentPassword, newPassword }) {
  return adminRequest('/api/admin/auth/change-password', {
    method: 'POST',
    body: JSON.stringify({ currentPassword, newPassword }),
  });
}

export async function fetchAdminOverview() {
  return adminRequest('/api/admin/overview', { method: 'GET' });
}

export async function fetchAdminUsers({ q = '', status = 'all' } = {}) {
  const params = new URLSearchParams();
  if (q) params.set('q', q);
  if (status && status !== 'all') params.set('status', status);
  const query = params.toString();
  return adminRequest(`/api/admin/users${query ? `?${query}` : ''}`, { method: 'GET' });
}

export async function updateAdminUser(uid, updates) {
  return adminRequest(`/api/admin/users/${encodeURIComponent(uid)}`, {
    method: 'PATCH',
    body: JSON.stringify(updates),
  });
}

export async function fetchAdminClients() {
  return adminRequest('/api/admin/clients', { method: 'GET' });
}

export async function pingAdminClients() {
  return adminRequest('/api/admin/clients/ping', { method: 'POST' });
}

export async function disconnectAdminClient(clientId) {
  return adminRequest(`/api/admin/clients/${encodeURIComponent(clientId)}/disconnect`, {
    method: 'POST',
  });
}

export async function fetchAdminLogs({ status = 'all', q = '' } = {}) {
  const params = new URLSearchParams();
  if (status && status !== 'all') params.set('status', status);
  if (q) params.set('q', q);
  const query = params.toString();
  return adminRequest(`/api/admin/logs${query ? `?${query}` : ''}`, { method: 'GET' });
}

export async function clearAdminLogs() {
  return adminRequest('/api/admin/logs', { method: 'DELETE' });
}

export async function triggerAdminTestWebhook(payload = {}) {
  return adminRequest('/api/admin/webhook/test', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function fetchAdminBillingOverview({ status = 'all', q = '' } = {}) {
  const params = new URLSearchParams();
  if (status && status !== 'all') params.set('status', status);
  if (q) params.set('q', q);
  const query = params.toString();
  return adminRequest(`/api/admin/billing/overview${query ? `?${query}` : ''}`, {
    method: 'GET',
  });
}

export async function updateAdminBillingConfig(payload = {}) {
  return adminRequest('/api/admin/billing/config', {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function verifyAdminBillingOrder(orderId) {
  return adminRequest(`/api/admin/billing/orders/${encodeURIComponent(orderId)}/verify`, {
    method: 'POST',
  });
}

export async function updateAdminBillingOrder(orderId, payload = {}) {
  return adminRequest(`/api/admin/billing/orders/${encodeURIComponent(orderId)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function updateAdminUserSubscription(uid, payload = {}) {
  return adminRequest(`/api/admin/billing/users/${encodeURIComponent(uid)}/subscription`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}
