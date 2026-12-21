/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * 规范化后端 Base URL（去除末尾斜杠）
 * @param {string | undefined} rawBaseUrl
 * @returns {string}
 */
export function normalizeBaseUrl(rawBaseUrl) {
  if (!rawBaseUrl || typeof rawBaseUrl !== 'string') return '';
  const trimmed = rawBaseUrl.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith('/')) {
    return trimmed;
  }
  return '';
}

/**
 * 构造请求共享后端的完整 HTTP API URL
 * - 若未指定 apiBaseUrl，返回相对路径（同源请求或由 Vite/Nginx 代理转发至共用后端）
 * - 若指定了 apiBaseUrl（如 Mobile 纯前端直连独立部署的共享后端），拼接完整域名
 * @param {string} path 以 `/` 开头的接口路径，如 `/api/auth/login`
 * @param {string | undefined} apiBaseUrl
 * @returns {string}
 */
export function buildApiUrl(path, apiBaseUrl = '') {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const base = normalizeBaseUrl(apiBaseUrl);
  if (!base) return normalizedPath;
  return `${base}${normalizedPath}`;
}

/**
 * 解析 WebSocket 连接地址（Web 前端与 Mobile 前端共用同一个后端 /ws）
 * 优先级：envWsUrl > 由 envApiBaseUrl 转换 > 当前页面 locationHost
 * @param {object} [params]
 * @param {string} [params.envWsUrl]
 * @param {string} [params.envApiBaseUrl]
 * @param {string} [params.locationProtocol]
 * @param {string} [params.locationHost]
 * @returns {string}
 */
export function resolveWsUrl({
  envWsUrl = '',
  envApiBaseUrl = '',
  locationProtocol = 'http:',
  locationHost = 'localhost:3000',
} = {}) {
  const explicitWs = typeof envWsUrl === 'string' ? envWsUrl.trim() : '';
  if (explicitWs && /^wss?:\/\//i.test(explicitWs)) {
    return explicitWs;
  }

  const apiBase = normalizeBaseUrl(envApiBaseUrl);
  if (apiBase && /^https?:\/\//i.test(apiBase)) {
    return apiBase.replace(/^http/i, 'ws') + '/ws';
  }

  const wsProtocol = locationProtocol === 'https:' ? 'wss:' : 'ws:';
  const host = locationHost || 'localhost:3000';
  return `${wsProtocol}//${host}/ws`;
}
