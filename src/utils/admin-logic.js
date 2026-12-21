/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * 后台管理端纯业务逻辑工具模块（纯 JavaScript）
 * 涵盖管理员表单校验、用户检索过滤、审计日志过滤与时长格式化
 */

/**
 * 校验首次初始化管理员密码表单
 * @param {{ password?: string, confirmPassword?: string }} params
 * @returns {{ valid: boolean, message?: string }}
 */
export function validateAdminSetupForm({ password = '', confirmPassword = '' } = {}) {
  if (!password || typeof password !== 'string') {
    return { valid: false, message: '请设置管理员密码' };
  }
  if (password.length < 6) {
    return { valid: false, message: '管理员密码长度不能少于 6 位' };
  }
  if (password.length > 64) {
    return { valid: false, message: '管理员密码长度不能超过 64 位' };
  }
  if (password !== confirmPassword) {
    return { valid: false, message: '两次输入的密码不一致' };
  }
  return { valid: true };
}

/**
 * 校验管理员登录表单
 * @param {{ username?: string, password?: string }} params
 * @returns {{ valid: boolean, message?: string }}
 */
export function validateAdminLoginForm({ username = '', password = '' } = {}) {
  const cleanUser = String(username || '').trim().toLowerCase();
  if (!cleanUser) {
    return { valid: false, message: '请输入管理员账号' };
  }
  if (cleanUser !== 'admin') {
    return { valid: false, message: '仅支持 admin 管理员账号登录' };
  }
  if (!password || typeof password !== 'string') {
    return { valid: false, message: '请输入管理员密码' };
  }
  return { valid: true };
}

/**
 * 根据关键词与状态筛选用户列表
 * @param {Array<object>} users
 * @param {{ query?: string, status?: 'all' | 'active' | 'disabled' | 'paid' | 'free' }} options
 * @returns {Array<object>}
 */
export function filterAdminUsers(users = [], { query = '', status = 'all' } = {}) {
  if (!Array.isArray(users)) return [];
  const q = String(query || '').trim().toLowerCase();

  return users.filter((u) => {
    const isDisabled = Boolean(u?.disabled);
    const isPaid = Boolean(u?.isPaid);
    if (status === 'active' && isDisabled) return false;
    if (status === 'disabled' && !isDisabled) return false;
    if (status === 'paid' && !isPaid) return false;
    if (status === 'free' && isPaid) return false;

    if (!q) return true;
    const username = String(u?.username || '').toLowerCase();
    const email = String(u?.email || '').toLowerCase();
    const nickname = String(u?.nickname || '').toLowerCase();
    const uid = String(u?.uid || '').toLowerCase();
    return username.includes(q) || email.includes(q) || nickname.includes(q) || uid.includes(q);
  });
}

/**
 * 筛选 Webhook 审计日志
 * @param {Array<object>} logs
 * @param {{ status?: 'all' | 'broadcasted' | 'deduplicated' | 'payment_required', query?: string }} options
 * @returns {Array<object>}
 */
export function filterAdminLogs(logs = [], { status = 'all', query = '' } = {}) {
  if (!Array.isArray(logs)) return [];
  const q = String(query || '').trim().toLowerCase();

  return logs.filter((item) => {
    if (status !== 'all' && item?.status !== status) return false;
    if (!q) return true;
    const eventId = String(item?.eventId || '').toLowerCase();
    const source = String(item?.source || '').toLowerCase();
    const message = String(item?.message || '').toLowerCase();
    return eventId.includes(q) || source.includes(q) || message.includes(q);
  });
}

/**
 * 筛选后台支付订单列表
 * @param {Array<object>} orders
 * @param {{ status?: 'all' | 'paid' | 'pending' | 'closed', query?: string }} options
 * @returns {Array<object>}
 */
export function filterAdminOrders(orders = [], { status = 'all', query = '' } = {}) {
  if (!Array.isArray(orders)) return [];
  const q = String(query || '').trim().toLowerCase();

  return orders.filter((order) => {
    if (status !== 'all' && order?.status !== status) return false;
    if (!q) return true;
    const orderId = String(order?.orderId || '').toLowerCase();
    const username = String(order?.username || '').toLowerCase();
    const txHash = String(order?.txHash || '').toLowerCase();
    const planName = String(order?.planName || '').toLowerCase();
    return orderId.includes(q) || username.includes(q) || txHash.includes(q) || planName.includes(q);
  });
}

/**
 * 格式化在线时长（秒 -> 易读文本）
 * @param {number} seconds
 * @returns {string}
 */
export function formatDurationSeconds(seconds = 0) {
  const sec = Math.max(0, Math.floor(Number(seconds) || 0));
  if (sec < 60) return `${sec}s`;
  const mins = Math.floor(sec / 60);
  const remSec = sec % 60;
  if (mins < 60) return `${mins}m ${remSec}s`;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  return `${hrs}h ${remMins}m`;
}
