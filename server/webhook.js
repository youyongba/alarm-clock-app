/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import express from 'express';
import {
  validateToken,
  parseRawWebhookBody,
  extractWebhookToken,
  normalizeIncomingWebhook,
} from './webhook-logic.js';
import { deduplicator, recordWebhookLog } from './webhook-manager.js';

export { deduplicator };

const WEBHOOK_BODY_LIMIT = '64kb';

/**
 * 创建 Webhook 处理函数
 * @param {(data: object) => number} broadcastFn 广播函数，返回成功接收广播的客户端数量
 * @param {object} [options]
 * @param {boolean} [options.isTradingViewRoute=false] 是否为专用 TradingView 路由
 * @param {() => string} [options.getExpectedToken] 读取当前有效 Token 的函数（兼容独立单元测试）
 * @param {(token: string) => { allowed: boolean, statusCode?: number, code?: string, error?: string, user?: object }} [options.resolveWebhookEntitlement] 按用户订阅校验 Webhook 权限
 * @param {(user: object) => void} [options.onBroadcastSuccess] 广播成功后的用户统计回调
 * @returns {import('express').RequestHandler}
 */
export function createWebhookHandler(broadcastFn, options = {}) {
  const {
    isTradingViewRoute = false,
    getExpectedToken = () => process.env.WEBHOOK_TOKEN || 'dev-token',
    resolveWebhookEntitlement = null,
    onBroadcastSuccess = null,
  } = options;

  return (req, res) => {
    const routeLabel = isTradingViewRoute ? '/webhook/tradingview' : '/webhook/ring';

    try {
      const parsedResult = parseRawWebhookBody(req.body);
      const parsedBody = parsedResult.valid ? parsedResult.body : {};

      const { token } = extractWebhookToken({
        headers: req.headers || {},
        query: req.query || {},
        parsedBody,
      });

      let matchedUser = null;

      if (typeof resolveWebhookEntitlement === 'function') {
        const entitlement = resolveWebhookEntitlement(token);
        if (!entitlement?.allowed) {
          const statusCode = entitlement?.statusCode || 401;
          const isPaymentGate = entitlement?.code === 'PAYMENT_REQUIRED';
          console.warn(
            `[Webhook ${statusCode}] route=${routeLabel} code=${entitlement?.code || 'DENIED'} ip=${req.ip || 'unknown'}`
          );
          recordWebhookLog({
            eventId: isPaymentGate ? 'payment-required' : 'unauthorized',
            source: isTradingViewRoute ? 'TradingView' : 'external',
            message: isPaymentGate ? '未付费用户调用 Webhook 被拦截' : '鉴权失败未处理',
            durationMs: 0,
            sound: 'none',
            clientsNotified: 0,
            isDuplicate: false,
            status: isPaymentGate ? 'payment_required' : 'unauthorized',
            clientIp: req.ip || '127.0.0.1',
          });
          return res.status(statusCode).json({
            ok: false,
            code: entitlement?.code || 'UNAUTHORIZED',
            error: entitlement?.error || 'Webhook 鉴权失败',
            hint: isPaymentGate
              ? '请前往控制台「个人中心」或升级弹窗使用 Base 主网 USDC.transfer 开通会员'
              : '请通过 X-Webhook-Token 请求头、JSON 中的 token 字段或 URL ?token= 参数提供您的付费账号专属 Token',
          });
        }
        matchedUser = entitlement.user || null;
      } else {
        const expectedToken = getExpectedToken();
        const tokenCheck = validateToken(token, expectedToken);

        if (!tokenCheck.valid) {
          console.warn(`[Webhook 401] route=${routeLabel} reason=${tokenCheck.error} ip=${req.ip || 'unknown'}`);
          recordWebhookLog({
            eventId: 'unauthorized',
            source: isTradingViewRoute ? 'TradingView' : 'external',
            message: '鉴权失败未处理',
            durationMs: 0,
            sound: 'none',
            clientsNotified: 0,
            isDuplicate: false,
            status: 'unauthorized',
            clientIp: req.ip || '127.0.0.1',
          });
          return res.status(401).json({
            error: tokenCheck.error,
            hint: '请通过 X-Webhook-Token 请求头、JSON 中的 token 字段或 URL ?token= 参数提供有效凭证',
          });
        }
      }

      if (!parsedResult.valid) {
        console.warn(`[Webhook 400] route=${routeLabel} reason=${parsedResult.error} ip=${req.ip || 'unknown'}`);
        return res.status(400).json({
          error: parsedResult.error,
        });
      }

      const payloadCheck = normalizeIncomingWebhook({
        parsedBody: parsedResult.body,
        isPlainText: parsedResult.isPlainText,
        isTradingViewRoute,
      });

      if (!payloadCheck.valid) {
        console.warn(`[Webhook 400] route=${routeLabel} reason=${payloadCheck.error} ip=${req.ip || 'unknown'}`);
        return res.status(400).json({
          error: payloadCheck.error,
        });
      }

      const sanitized = payloadCheck.sanitized;
      const dedupResult = deduplicator.checkAndStore(sanitized.eventId, sanitized);

      if (dedupResult.isDuplicate) {
        console.log(
          `[Webhook 去重] route=${routeLabel} eventId="${sanitized.eventId}" cacheSize=${deduplicator.size}`
        );
        recordWebhookLog({
          eventId: sanitized.eventId,
          source: sanitized.source,
          message: sanitized.message,
          durationMs: sanitized.durationMs,
          sound: sanitized.sound,
          meta: sanitized.meta,
          clientsNotified: 0,
          isDuplicate: true,
          status: 'deduplicated',
          clientIp: req.ip || '127.0.0.1',
        });
        return res.status(200).json({
          ok: true,
          duplicate: true,
          message: '事件已处理（幂等去重生效，不重复广播）',
          eventId: sanitized.eventId,
        });
      }

      // 组装 WebSocket 广播载荷（绝不包含任何鉴权字段）
      const broadcastPayload = {
        type: 'ring',
        eventId: sanitized.eventId,
        source: sanitized.source,
        message: sanitized.message,
        durationMs: sanitized.durationMs,
        sound: sanitized.sound,
        mode: sanitized.mode,
        receivedAt: sanitized.receivedAt,
      };
      if (sanitized.meta) {
        broadcastPayload.meta = sanitized.meta;
      }

      const clientCount = typeof broadcastFn === 'function' ? broadcastFn(broadcastPayload) : 0;
      if (matchedUser && typeof onBroadcastSuccess === 'function') {
        try {
          onBroadcastSuccess(matchedUser);
        } catch {
          // ignore stats update error
        }
      }

      console.log(
        `[Webhook 广播成功] route=${routeLabel} source="${sanitized.source}" eventId="${sanitized.eventId}" clients=${clientCount}`
      );

      recordWebhookLog({
        eventId: sanitized.eventId,
        source: sanitized.source,
        message: sanitized.message,
        durationMs: sanitized.durationMs,
        sound: sanitized.sound,
        meta: sanitized.meta,
        clientsNotified: clientCount,
        isDuplicate: false,
        status: 'broadcasted',
        clientIp: req.ip || '127.0.0.1',
      });

      return res.status(200).json({
        ok: true,
        duplicate: false,
        eventId: sanitized.eventId,
        message: '响铃指令已接收并成功广播',
        clientsNotified: clientCount,
        broadcastData: broadcastPayload,
      });
    } catch (err) {
      console.error(`[Webhook 500] route=${routeLabel} 内部错误:`, err?.message || 'unknown error');
      return res.status(500).json({
        error: '服务端异常，无法处理 Webhook 请求',
      });
    }
  };
}

/**
 * 统一挂载 Webhook 文本解析中间件与路由（同时支持 /webhook/ring 与 /webhook/tradingview）
 * @param {import('express').Express} targetApp
 * @param {(data: object) => number} broadcastFn
 * @param {object} [options]
 */
export function mountWebhookRoutes(targetApp, broadcastFn, options = {}) {
  const ringHandler = createWebhookHandler(broadcastFn, { ...options, isTradingViewRoute: false });
  const tradingViewHandler = createWebhookHandler(broadcastFn, { ...options, isTradingViewRoute: true });

  // TradingView 默认纯文本警报发送 text/plain; charset=utf-8
  const textParser = express.text({ type: 'text/*', limit: WEBHOOK_BODY_LIMIT });
  const jsonParser = express.json({ limit: WEBHOOK_BODY_LIMIT });

  // 捕获畸形 JSON 解析错误，避免返回 HTML 或泄露堆栈
  const bodyParseErrorHandler = (err, req, res, next) => {
    if (err && (err.type === 'entity.parse.failed' || err.status === 400)) {
      console.warn(`[Webhook 400] route=${req.path} reason=invalid_json ip=${req.ip || 'unknown'}`);
      return res.status(400).json({
        error: 'JSON 请求体格式无效，请检查警报模板语法或改用纯文本发送',
      });
    }
    if (err && err.type === 'entity.too.large') {
      return res.status(413).json({
        error: 'Webhook 请求体超出大小限制（最大 64KB）',
      });
    }
    return next(err);
  };

  targetApp.post('/webhook/ring', jsonParser, textParser, ringHandler);
  targetApp.post('/webhook/tradingview', jsonParser, textParser, tradingViewHandler);
  targetApp.use('/webhook', bodyParseErrorHandler);
}
