/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import crypto from 'crypto';

const SENSITIVE_TOKEN_KEYS = new Set(['token', 'secret', 'passphrase', 'webhookToken']);
const ALLOWED_SOUNDS = new Set(['ring', 'focus-end', 'break-end']);
const UNREPLACED_PLACEHOLDER_RE = /^\{\{[^{}]+\}\}$/;

const TRADINGVIEW_HINT_KEYS = [
  'ticker',
  'symbol',
  'exchange',
  'interval',
  'timeframe',
  'timenow',
  'action',
  'side',
  'strategy',
  'close',
  'price',
  'alert_name',
  'passphrase',
  'contracts',
];

function sha256Buffer(value) {
  return crypto.createHash('sha256').update(String(value), 'utf8').digest();
}

/**
 * 常量时间字符串比较，避免长度差异导致异常或时序泄露
 * @param {string} a
 * @param {string} b
 * @returns {boolean}
 */
function safeEqualString(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  return crypto.timingSafeEqual(sha256Buffer(a), sha256Buffer(b));
}

/**
 * 规范化短文本，移除控制字符并限制长度
 * @param {any} value
 * @param {number} maxLen
 * @returns {string}
 */
function cleanText(value, maxLen = 128) {
  if (value === null || value === undefined) return '';
  if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') {
    return '';
  }
  const normalized = String(value)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!normalized || UNREPLACED_PLACEHOLDER_RE.test(normalized)) {
    return '';
  }
  return normalized.length > maxLen ? normalized.slice(0, maxLen) : normalized;
}

/**
 * 解析 TradingView 价格字段（支持数字或数字字符串）
 * @param {any} value
 * @returns {string}
 */
function cleanPrice(value) {
  const text = cleanText(value, 32);
  if (!text) return '';
  return text;
}

/**
 * 校验 Webhook Token
 * @param {string | undefined} providedToken 提供的 Token
 * @param {string} expectedToken 环境变量中的合法 Token
 * @returns {{ valid: boolean, error?: string }}
 */
export function validateToken(providedToken, expectedToken) {
  if (typeof providedToken !== 'string' || !providedToken.trim()) {
    return { valid: false, error: '缺少 X-Webhook-Token 请求头' };
  }
  if (typeof expectedToken !== 'string' || !expectedToken) {
    return { valid: false, error: 'X-Webhook-Token 无效或已过期' };
  }
  if (!safeEqualString(providedToken.trim(), expectedToken.trim())) {
    return { valid: false, error: 'X-Webhook-Token 无效或已过期' };
  }
  return { valid: true };
}

/**
 * 移除对象中的敏感鉴权字段，返回浅拷贝
 * @param {any} body
 * @returns {object}
 */
export function stripSensitiveWebhookFields(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return {};
  }
  const result = {};
  for (const [key, value] of Object.entries(body)) {
    if (!SENSITIVE_TOKEN_KEYS.has(key)) {
      result[key] = value;
    }
  }
  return result;
}

/**
 * 解析原始 Webhook 请求体（支持 JSON 对象、JSON 文本字符串以及 TradingView 纯文本）
 * @param {any} rawBody
 * @returns {{ valid: boolean, isPlainText?: boolean, body?: object, error?: string }}
 */
export function parseRawWebhookBody(rawBody) {
  if (typeof rawBody === 'string') {
    const trimmed = rawBody.trim();
    if (!trimmed) {
      return { valid: false, error: '请求体不能为空' };
    }
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          return { valid: false, error: '请求体必须是 JSON 对象或纯文本消息' };
        }
        return { valid: true, isPlainText: false, body: parsed };
      } catch {
        // TradingView 用户可能在纯文本警报中以花括号开头，回退为纯文本
        return { valid: true, isPlainText: true, body: { __rawText: trimmed } };
      }
    }
    return { valid: true, isPlainText: true, body: { __rawText: trimmed } };
  }

  if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
    return { valid: false, error: '请求体必须是 JSON 对象' };
  }

  return { valid: true, isPlainText: false, body: rawBody };
}

/**
 * 从请求头、Bearer、JSON 请求体或 URL 查询参数中提取 Webhook Token
 * 优先级：X-Webhook-Token > Authorization: Bearer > JSON body > URL ?token=
 * @param {{ headers?: object, query?: object, parsedBody?: object }} params
 * @returns {{ token: string | undefined, source: 'header' | 'bearer' | 'body' | 'query' | null }}
 */
export function extractWebhookToken({ headers = {}, query = {}, parsedBody = {} } = {}) {
  const headerToken = headers['x-webhook-token'];
  if (typeof headerToken === 'string' && headerToken.trim()) {
    return { token: headerToken.trim(), source: 'header' };
  }

  const authHeader = headers.authorization;
  if (typeof authHeader === 'string' && /^Bearer\s+/i.test(authHeader.trim())) {
    const bearer = authHeader.trim().replace(/^Bearer\s+/i, '').trim();
    if (bearer) {
      return { token: bearer, source: 'bearer' };
    }
  }

  if (parsedBody && typeof parsedBody === 'object' && !Array.isArray(parsedBody)) {
    for (const key of ['token', 'secret', 'passphrase', 'webhookToken']) {
      const val = parsedBody[key];
      if (typeof val === 'string' && val.trim()) {
        return { token: val.trim(), source: 'body' };
      }
    }
  }

  const queryToken = query.token;
  if (typeof queryToken === 'string' && queryToken.trim()) {
    return { token: queryToken.trim(), source: 'query' };
  }

  return { token: undefined, source: null };
}

/**
 * 判断请求载荷是否应按 TradingView 警报格式解析
 * @param {object} parsedBody
 * @param {{ isTradingViewRoute?: boolean, isPlainText?: boolean }} [options]
 * @returns {boolean}
 */
export function isTradingViewPayload(parsedBody, { isTradingViewRoute = false, isPlainText = false } = {}) {
  if (isTradingViewRoute || isPlainText) return true;
  if (!parsedBody || typeof parsedBody !== 'object' || Array.isArray(parsedBody)) return false;

  const sourceText = typeof parsedBody.source === 'string' ? parsedBody.source.toLowerCase() : '';
  if (sourceText.includes('tradingview')) return true;

  return TRADINGVIEW_HINT_KEYS.some((key) => Object.prototype.hasOwnProperty.call(parsedBody, key));
}

/**
 * 格式化 TradingView 响铃文案
 * @param {{ exchange: string, ticker: string, interval: string, action: string, price: string, alertName: string, bodyMessage: string }} fields
 * @returns {string}
 */
function formatTradingViewMessage({ exchange, ticker, interval, action, price, alertName, bodyMessage }) {
  const symbolLabel = exchange && ticker ? `${exchange}:${ticker}` : ticker || exchange;
  const actionLabel = action ? action.toUpperCase() : '';
  const priceLabel = price ? `@ ${price}` : '';
  const actionWithPrice = [actionLabel, priceLabel].filter(Boolean).join(' ');
  const headerParts = [symbolLabel, interval, actionWithPrice].filter(Boolean);
  const header = headerParts.length > 0 ? `[${headerParts.join(' · ')}]` : '';

  const detail = [alertName, bodyMessage]
    .filter(Boolean)
    .filter((item, idx, arr) => arr.indexOf(item) === idx)
    .join('：');

  if (header && detail) {
    return cleanText(`${header} ${detail}`, 500);
  }
  if (detail) {
    return cleanText(detail, 500);
  }
  if (header) {
    return cleanText(`${header} 触发警报`, 500);
  }
  return '';
}

/**
 * 规范化 TradingView 警报载荷（支持 JSON 指标/策略警报及纯文本警报）
 * @param {object} rawObj
 * @param {{ now?: number, idFactory?: () => string }} [options]
 * @returns {{ valid: boolean, error?: string, sanitized?: object }}
 */
export function normalizeTradingViewPayload(rawObj, { now = Date.now(), idFactory } = {}) {
  const body = stripSensitiveWebhookFields(rawObj);
  const nextRandom =
    typeof idFactory === 'function' ? idFactory : () => crypto.randomBytes(4).toString('hex');

  if (typeof body.__rawText === 'string') {
    const text = cleanText(body.__rawText, 500);
    if (!text) {
      return { valid: false, error: 'TradingView 警报内容不能为空' };
    }
    return {
      valid: true,
      sanitized: {
        eventId: `tv_${now}_${nextRandom()}`,
        source: 'TradingView',
        message: text,
        durationMs: 5000,
        sound: 'ring',
        mode: 'ring',
        receivedAt: now,
        meta: {
          provider: 'tradingview',
          format: 'text',
        },
      },
    };
  }

  if (Object.keys(body).length === 0) {
    return { valid: false, error: 'TradingView 警报请求体缺少有效字段' };
  }

  const strategyOrder =
    body.strategy && typeof body.strategy === 'object' && body.strategy.order && typeof body.strategy.order === 'object'
      ? body.strategy.order
      : {};

  const exchange = cleanText(body.exchange, 32);
  const ticker = cleanText(body.ticker ?? body.symbol, 48);
  const interval = cleanText(body.interval ?? body.timeframe, 16);
  const action = cleanText(body.action ?? body.side ?? strategyOrder.action, 24);
  const price = cleanPrice(body.price ?? body.close ?? strategyOrder.price);
  const contracts = cleanText(body.contracts ?? strategyOrder.contracts, 32);
  const alertTime = cleanText(body.timenow ?? body.time, 64);
  const alertName = cleanText(body.alert_name ?? body.alertName ?? body.title, 120);
  const bodyMessage = cleanText(
    body.message ?? body.text ?? body.comment ?? strategyOrder.comment,
    400
  );

  const formattedMessage = formatTradingViewMessage({
    exchange,
    ticker,
    interval,
    action,
    price,
    alertName,
    bodyMessage,
  });

  if (!formattedMessage) {
    return { valid: false, error: 'TradingView 警报需至少包含 message、ticker 或 symbol 字段' };
  }

  let finalDuration = 5000;
  if (body.durationMs !== undefined && body.durationMs !== null && body.durationMs !== '') {
    const parsedDuration = Number(body.durationMs);
    if (!Number.isFinite(parsedDuration) || parsedDuration <= 0) {
      return { valid: false, error: '字段 durationMs 必须为正整数（毫秒）' };
    }
    finalDuration = Math.min(30000, Math.max(1000, Math.floor(parsedDuration)));
  }

  const rawSound = cleanText(body.sound, 32);
  const sound = ALLOWED_SOUNDS.has(rawSound) ? rawSound : 'ring';
  const rawMode = cleanText(body.mode, 32);
  const mode = rawMode || 'ring';
  const source = cleanText(body.source, 64) || 'TradingView';

  const explicitEventId = cleanText(body.eventId ?? body.id, 128);
  let eventId = explicitEventId;
  if (!eventId) {
    if (alertTime) {
      const fingerprint = [exchange, ticker, interval, action, alertTime, price, bodyMessage || alertName].join('|');
      const digest = crypto.createHash('sha256').update(fingerprint, 'utf8').digest('hex').slice(0, 16);
      eventId = `tv_${digest}`;
    } else {
      eventId = `tv_${now}_${nextRandom()}`;
    }
  }

  const meta = {
    provider: 'tradingview',
    format: 'json',
  };
  if (exchange) meta.exchange = exchange;
  if (ticker) meta.ticker = ticker;
  if (action) meta.action = action.toUpperCase();
  if (price) meta.price = price;
  if (interval) meta.interval = interval;
  if (contracts) meta.contracts = contracts;
  if (alertTime) meta.alertTime = alertTime;
  if (alertName) meta.alertName = alertName;

  return {
    valid: true,
    sanitized: {
      eventId,
      source,
      message: formattedMessage,
      durationMs: finalDuration,
      sound,
      mode,
      receivedAt: now,
      meta,
    },
  };
}

/**
 * 运行时校验标准 Webhook Payload（保持原有严格契约）
 * @param {any} body
 * @returns {{ valid: boolean, error?: string, sanitized?: object }}
 */
export function validateWebhookPayload(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { valid: false, error: '请求体必须是 JSON 对象' };
  }

  const { eventId, source, message, durationMs, sound, mode } = body;

  if (typeof eventId !== 'string' || eventId.trim() === '') {
    return { valid: false, error: '字段 eventId 必须为非空字符串' };
  }

  if (typeof message !== 'string' || message.trim() === '') {
    return { valid: false, error: '字段 message 必须为非空字符串' };
  }

  let finalDuration = 5000;
  if (durationMs !== undefined) {
    if (typeof durationMs !== 'number' || Number.isNaN(durationMs) || !Number.isFinite(durationMs) || durationMs <= 0) {
      return { valid: false, error: '字段 durationMs 必须为正整数（毫秒）' };
    }
    finalDuration = Math.min(30000, Math.max(1000, Math.floor(durationMs)));
  }

  return {
    valid: true,
    sanitized: {
      eventId: eventId.trim().slice(0, 128),
      source: typeof source === 'string' && source.trim() ? source.trim().slice(0, 64) : 'webhook',
      message: cleanText(message, 500) || message.trim().slice(0, 500),
      durationMs: finalDuration,
      sound: typeof sound === 'string' && sound.trim() ? sound.trim().slice(0, 32) : 'ring',
      mode: typeof mode === 'string' && mode.trim() ? mode.trim().slice(0, 32) : 'ring',
      receivedAt: Date.now(),
    },
  };
}

/**
 * 统一解析并归一化已解析的 Webhook 载荷（自动识别 TradingView 与标准格式）
 * @param {{ parsedBody: object, isPlainText?: boolean, isTradingViewRoute?: boolean, now?: number, idFactory?: () => string }} params
 * @returns {{ valid: boolean, error?: string, sanitized?: object }}
 */
export function normalizeIncomingWebhook({
  parsedBody,
  isPlainText = false,
  isTradingViewRoute = false,
  now = Date.now(),
  idFactory,
}) {
  if (isTradingViewPayload(parsedBody, { isTradingViewRoute, isPlainText })) {
    return normalizeTradingViewPayload(parsedBody, { now, idFactory });
  }
  return validateWebhookPayload(stripSensitiveWebhookFields(parsedBody));
}

/**
 * 内存幂等去重管理器，最多保留最近 1000 条
 */
export class EventDeduplicator {
  constructor(maxSize = 1000) {
    this.maxSize = maxSize;
    this.map = new Map();
  }

  /**
   * 检查并存入事件
   * @param {string} eventId
   * @param {object} payload
   * @returns {{ isDuplicate: boolean, event: object }}
   */
  checkAndStore(eventId, payload) {
    if (this.map.has(eventId)) {
      return {
        isDuplicate: true,
        event: this.map.get(eventId),
      };
    }

    // 若容量超出，淘汰最老的一条（Map 遍历顺序按插入顺序）
    if (this.map.size >= this.maxSize) {
      const oldestKey = this.map.keys().next().value;
      this.map.delete(oldestKey);
    }

    const record = { ...payload, processedAt: Date.now() };
    this.map.set(eventId, record);

    return {
      isDuplicate: false,
      event: record,
    };
  }

  get size() {
    return this.map.size;
  }

  clear() {
    this.map.clear();
  }
}
