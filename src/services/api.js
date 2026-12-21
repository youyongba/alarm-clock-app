/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { normalizeBaseUrl, buildApiUrl, resolveWsUrl } from '@/utils/endpoint-logic.js';

const ENV_API_BASE_URL = normalizeBaseUrl(
  (typeof import.meta !== 'undefined' && import.meta.env?.VITE_API_BASE_URL) || ''
);

const ENV_BACKEND_URL = normalizeBaseUrl(
  (typeof import.meta !== 'undefined' && import.meta.env?.VITE_BACKEND_URL) || ''
);

const ENV_WS_URL = (typeof import.meta !== 'undefined' && import.meta.env?.VITE_WS_URL) || '';

/**
 * 获取实际发起 HTTP 请求时使用的共享后端 Base URL
 * - 若为空（默认同源或开发态 Vite 代理），返回 ''
 * - 若配置了 VITE_API_BASE_URL（如 Mobile 独立静态托管直连远程后端），返回规范化后的后端域名
 * @returns {string}
 */
export function getApiBaseUrl() {
  return ENV_API_BASE_URL;
}

/**
 * 构造请求共享后端的 API 地址（Web 前端与 Mobile 前端共用同一个后端）
 * @param {string} path 如 '/api/auth/login' 或 '/webhook/ring'
 * @returns {string}
 */
export function apiUrl(path) {
  return buildApiUrl(path, ENV_API_BASE_URL);
}

/**
 * 解析共用后端的 WebSocket 连接地址
 * @returns {string}
 */
export function getSharedWsUrl() {
  const locationProtocol =
    typeof window !== 'undefined' ? window.location.protocol : 'http:';
  const locationHost =
    typeof window !== 'undefined' ? window.location.host : 'localhost:3000';

  return resolveWsUrl({
    envWsUrl: ENV_WS_URL,
    envApiBaseUrl: ENV_API_BASE_URL,
    locationProtocol,
    locationHost,
  });
}

/**
 * 获取用于文档展示 / cURL 示例复制的共享后端公网或开发地址
 * @returns {string}
 */
export function getDisplayBackendBaseUrl() {
  if (ENV_API_BASE_URL) return ENV_API_BASE_URL;
  if (ENV_BACKEND_URL) return ENV_BACKEND_URL;
  if (typeof window !== 'undefined' && window.location?.origin) {
    return window.location.origin;
  }
  return 'http://localhost:3000';
}
