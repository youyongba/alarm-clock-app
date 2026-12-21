/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * 用户鉴权、账号与密码校验核心工具（纯 JavaScript）
 * 支持用户名或邮箱作为登录账号，配合 RSA-OAEP 加密传输与首次登录自动注册
 */

import { createDefaultSubscription } from './billing-logic.js';

const USERNAME_PATTERN = /^[a-zA-Z0-9._@+\-\u4e00-\u9fa5]{2,64}$/;
export const MAX_PASSWORD_BYTES = 128;

/**
 * 规范化登录用户名（去除首尾空格并转为小写，用于唯一索引与比对）
 * @param {string} username
 * @returns {string}
 */
export function normalizeUsername(username) {
  if (typeof username !== 'string') return '';
  return username.trim().toLowerCase();
}

/**
 * 校验用户名格式（2-64 位，支持字母、数字、中文及 ._@+-，不含空白字符）
 * @param {string} username
 * @returns {{ valid: boolean, message?: string }}
 */
export function validateUsername(username) {
  if (!username || typeof username !== 'string') {
    return { valid: false, message: '请输入用户名' };
  }
  const trimmed = username.trim();
  if (!trimmed) {
    return { valid: false, message: '请输入用户名' };
  }
  if (/\s/.test(trimmed)) {
    return { valid: false, message: '用户名不能包含空格' };
  }
  if (trimmed.length < 2) {
    return { valid: false, message: '用户名长度不能少于 2 位' };
  }
  if (trimmed.length > 64) {
    return { valid: false, message: '用户名长度不能超过 64 位' };
  }
  if (!USERNAME_PATTERN.test(trimmed)) {
    return { valid: false, message: '用户名仅支持中文、字母、数字及 ._@+-' };
  }
  return { valid: true };
}

/**
 * 校验密码强度（6-64 个字符，且 UTF-8 字节长度不超过 128 字节以适配 RSA-OAEP-256 载荷上限）
 * @param {string} password
 * @returns {{ valid: boolean, message?: string }}
 */
export function validatePassword(password) {
  if (!password || typeof password !== 'string') {
    return { valid: false, message: '请输入密码' };
  }
  if (password.length < 6) {
    return { valid: false, message: '密码长度不能少于 6 位' };
  }
  if (password.length > 64) {
    return { valid: false, message: '密码长度不能超过 64 位' };
  }
  const byteLength = new TextEncoder().encode(password).length;
  if (byteLength > MAX_PASSWORD_BYTES) {
    return { valid: false, message: '密码内容过长，请控制在 128 字节以内' };
  }
  return { valid: true };
}

/**
 * 校验用户名密码登录表单
 * @param {{ username?: string, password?: string }} params
 * @returns {{ valid: boolean, message?: string }}
 */
export function validateLoginForm({ username = '', password = '' } = {}) {
  const userCheck = validateUsername(username);
  if (!userCheck.valid) return userCheck;
  return validatePassword(password);
}

/**
 * 生成安全简短的用户 UID
 * @returns {string}
 */
export function generateUserId() {
  const rand = Math.random().toString(36).substring(2, 8);
  return `user_${Date.now().toString(36)}_${rand}`;
}

/**
 * 默认头像列表预设
 */
export const AVATAR_PRESETS = [
  { id: 'tomato_1', emoji: '🍅', name: '经典番茄' },
  { id: 'tomato_chef', emoji: '👨‍🍳', name: '专注大厨' },
  { id: 'tomato_rider', emoji: '🚴', name: '破风骑手' },
  { id: 'tomato_cat', emoji: '🐱', name: '咕噜猫咪' },
  { id: 'tomato_bot', emoji: '🤖', name: '自律助手' },
  { id: 'tomato_fire', emoji: '🔥', name: '超能先锋' },
  { id: 'tomato_leaf', emoji: '🍃', name: '清新慢活' },
  { id: 'tomato_star', emoji: '⭐', name: '效率之星' },
];

/**
 * 获取默认用户资料对象
 * @param {object} params
 * @returns {object}
 */
export function createDefaultUser(params = {}) {
  const rawAccount = String(params.username || params.email || 'user').trim();
  const normalizedAccount = rawAccount.toLowerCase();
  const defaultNickname = rawAccount.includes('@') ? rawAccount.split('@')[0] : rawAccount;
  const nickname = String(params.nickname || defaultNickname || '用户').trim().slice(0, 30);
  const now = Date.now();

  return {
    uid: params.uid || generateUserId(),
    username: normalizedAccount,
    email: normalizedAccount,
    nickname,
    avatar: params.avatar || '🍅',
    avatarId: params.avatarId || 'tomato_1',
    webhookToken: params.webhookToken || 'dev-token',
    subscription: createDefaultSubscription(params.subscription),
    createdAt: params.createdAt || now,
    lastLoginAt: now,
    settings: {
      defaultRingDurationMs: 3000,
      soundType: 'ring',
      obeyMuteSwitch: false,
      keepScreenOn: true,
      ...(params.settings || {}),
    },
    stats: {
      totalFocusMinutes: params.stats?.totalFocusMinutes || 0,
      totalCompletedPomodoros: params.stats?.totalCompletedPomodoros || 0,
      totalWebhookRings: params.stats?.totalWebhookRings || 0,
      totalCyclingKm: params.stats?.totalCyclingKm || 0,
      totalCaloriesKcal: params.stats?.totalCaloriesKcal || 0,
      ...(params.stats || {}),
    },
  };
}
