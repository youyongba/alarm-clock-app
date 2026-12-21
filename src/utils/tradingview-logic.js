/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * 构造 TradingView Webhook 接收地址
 * @param {string} baseUrl 后端基础地址（如 https://example.com）
 * @param {{ token?: string, authMode?: 'body' | 'query', path?: string }} [options]
 * @returns {string}
 */
export function buildTradingViewWebhookUrl(
  baseUrl,
  { token = '', authMode = 'body', path = '/webhook/tradingview' } = {}
) {
  const cleanBase = String(baseUrl || '').replace(/\/+$/, '');
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  const endpoint = `${cleanBase}${cleanPath}`;

  if (authMode === 'query' && token) {
    return `${endpoint}?token=${encodeURIComponent(token)}`;
  }
  return endpoint;
}

/**
 * 判断地址是否不是 TradingView 要求的公网 HTTPS 地址
 * @param {string} url
 * @returns {boolean}
 */
export function isLocalOrInsecureWebhookUrl(url) {
  const text = String(url || '').trim().toLowerCase();
  if (!text) return true;
  if (!text.startsWith('https://')) return true;
  return /^https:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(?::\d+)?(\/|$)/.test(text);
}

/**
 * 生成 TradingView JSON 警报消息模板（包含官方占位符变量）
 * @param {{ token?: string, includeToken?: boolean, templateType?: 'indicator' | 'strategy' }} [options]
 * @returns {string}
 */
export function buildTradingViewJsonTemplate({
  token = 'dev-token',
  includeToken = true,
  templateType = 'indicator',
} = {}) {
  const payload = {};

  if (includeToken) {
    payload.token = token;
  }

  payload.exchange = '{{exchange}}';
  payload.ticker = '{{ticker}}';
  payload.interval = '{{interval}}';
  payload.price = '{{close}}';

  if (templateType === 'strategy') {
    payload.action = '{{strategy.order.action}}';
    payload.contracts = '{{strategy.order.contracts}}';
    payload.message = '{{strategy.order.alert_message}}';
  } else {
    payload.alert_name = '价格突破提醒';
    payload.message = '当前收盘价触发设定条件，请及时查看图表';
  }

  payload.timenow = '{{timenow}}';
  payload.durationMs = 5000;
  payload.sound = 'ring';

  return JSON.stringify(payload, null, 2);
}

/**
 * 生成 TradingView 纯文本警报消息模板
 * @returns {string}
 */
export function buildTradingViewTextTemplate() {
  return '{{exchange}}:{{ticker}} 触发警报，周期 {{interval}}，当前价格 {{close}}';
}

/**
 * 解析当前应使用的 Webhook 凭证（优先与后端生效 Token 保持一致）
 * @param {{ serverToken?: string, userToken?: string }} params
 * @returns {string}
 */
export function resolveActiveWebhookToken({ serverToken = '', userToken = '' } = {}) {
  if (typeof serverToken === 'string' && serverToken.trim()) {
    return serverToken.trim();
  }
  if (typeof userToken === 'string' && userToken.trim()) {
    return userToken.trim();
  }
  return 'dev-token';
}

/**
 * 将 TradingView 结构化 meta 格式化为紧凑单行摘要
 * @param {object | undefined | null} meta
 * @returns {string}
 */
export function formatTradingViewMetaLine(meta) {
  if (!meta || typeof meta !== 'object') return '';
  const symbol =
    meta.exchange && meta.ticker
      ? `${meta.exchange}:${meta.ticker}`
      : meta.ticker || meta.exchange || '';
  const parts = [
    symbol,
    meta.interval || '',
    meta.action ? String(meta.action).toUpperCase() : '',
    meta.price ? `@ ${meta.price}` : '',
  ].filter(Boolean);

  return parts.join(' · ');
}

/**
 * 生成 TradingView 模拟触发器预设载荷
 * @param {number} [now]
 */
export function createTradingViewPresets(now = Date.now()) {
  const isoNow = new Date(now).toISOString();
  return {
    json: [
      {
        id: 'price-breakout',
        label: '价格突破',
        payload: JSON.stringify(
          {
            exchange: 'BINANCE',
            ticker: 'BTCUSDT',
            interval: '15',
            price: '96420.5',
            alert_name: '关键阻力突破',
            message: '放量站稳 96,000 上方',
            timenow: isoNow,
            durationMs: 4000,
            sound: 'ring',
          },
          null,
          2
        ),
      },
      {
        id: 'strategy-buy',
        label: '策略买入',
        payload: JSON.stringify(
          {
            exchange: 'NASDAQ',
            ticker: 'AAPL',
            interval: '60',
            price: '234.80',
            strategy: {
              order: {
                action: 'buy',
                contracts: '10',
                comment: 'EMA 金叉开多',
              },
            },
            timenow: isoNow,
            durationMs: 5000,
            sound: 'focus-end',
          },
          null,
          2
        ),
      },
      {
        id: 'strategy-sell',
        label: '策略卖出',
        payload: JSON.stringify(
          {
            exchange: 'BINANCE',
            ticker: 'ETHUSDT',
            interval: '30',
            action: 'sell',
            price: '3412.2',
            message: '跌破 20 周期均线，触发止盈',
            timenow: isoNow,
            durationMs: 5000,
            sound: 'ring',
          },
          null,
          2
        ),
      },
    ],
    text: [
      {
        id: 'text-breakout',
        label: '突破提醒',
        payload: 'BINANCE:BTCUSDT Crossing 96500 (15m)',
      },
      {
        id: 'text-cross',
        label: '均线交叉',
        payload: 'NASDAQ:NVDA 触发警报，周期 60，当前价格 138.45',
      },
    ],
  };
}
