/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import express from 'express';
import cors from 'cors';
import http from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import { mountWebhookRoutes } from './webhook.js';
import {
  createAuthRouter,
  mountAuthRoutes,
  resolveSerializedUserFromRequest,
  resolveWebhookEntitlementByToken,
  incrementUserWebhookRingCount,
} from './auth.js';
import { createBillingService, createBillingRouter, mountBillingRoutes } from './billing.js';
import { createAdminRouter, mountAdminRoutes } from './admin.js';
import {
  registerClient,
  unregisterClient,
  createWebhookManagerRouter,
} from './webhook-manager.js';

const app = express();

// 允许跨域请求，方便 Taro H5、开发预览以及外部调用
app.use(cors());
app.use(express.json({ limit: '64kb' }));

// 创建 HTTP 服务器与 WebSocket 服务器
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

/**
 * 向所有已连接的活跃客户端广播数据
 * @param {object} data
 * @returns {number} 成功接收的客户端数量
 */
export function broadcast(data) {
  const messageStr = JSON.stringify(data);
  let activeClients = 0;

  wss.clients.forEach((client) => {
    if (client.readyState === WebSocket.OPEN) {
      try {
        client.send(messageStr);
        activeClients += 1;
      } catch (err) {
        console.error('[WebSocket] 发送消息失败:', err);
      }
    }
  });

  return activeClients;
}

// 注册健康检查
app.get('/health', (req, res) => {
  res.json({
    ok: true,
    service: 'pomodoro-webhook-server',
    timestamp: Date.now(),
    wsClientsCount: wss.clients.size,
  });
});

// 注册 Webhook 接口（严格要求付费会员专属 Token）
mountWebhookRoutes(app, broadcast, {
  resolveWebhookEntitlement: resolveWebhookEntitlementByToken,
  onBroadcastSuccess: (user) => incrementUserWebhookRingCount(user?.uid),
});

// 注册 Webhook 客户端与连接管理路由
const webhookManager = createWebhookManagerRouter(broadcast, {
  resolveAuthUser: resolveSerializedUserFromRequest,
  onBroadcastSuccess: (user) => incrementUserWebhookRingCount(user?.uid),
});
app.get('/api/webhook/status', (req, res) => webhookManager.getStatus(req, res));
app.post('/api/webhook/test-trigger', (req, res) => webhookManager.testTrigger(req, res));
app.post('/api/webhook/clear-logs', (req, res) => webhookManager.clearLogs(req, res));
app.delete('/api/webhook/logs', (req, res) => webhookManager.clearLogs(req, res));
app.post('/api/webhook/ping-clients', (req, res) => webhookManager.pingClients(req, res));

// 注册用户认证、Base USDC 计费与后台管理 API
const billingService = createBillingService();
const billingRouter = createBillingRouter(billingService);
const authRouter = createAuthRouter();
const adminRouter = createAdminRouter({ broadcastFn: broadcast, billingService });
mountAuthRoutes(app, authRouter);
mountBillingRoutes(app, billingRouter);
mountAdminRoutes(app, adminRouter);

// WebSocket 连接生命周期管理
wss.on('connection', (ws, req) => {
  const remoteIp = req.socket.remoteAddress;
  registerClient(ws, req, 'Standalone-Server');
  console.log(`[WebSocket] 新客户端连接成功 (${remoteIp}), 当前在线客户端数: ${wss.clients.size}`);

  // 发送欢迎与心跳包
  ws.send(
    JSON.stringify({
      type: 'connected',
      message: '成功连接到番茄钟 Webhook 响铃服务',
      timestamp: Date.now(),
      clientsOnline: wss.clients.size,
    })
  );

  ws.isAlive = true;
  ws.on('pong', () => {
    ws.isAlive = true;
  });

  ws.on('message', (data) => {
    try {
      const parsed = JSON.parse(data.toString());
      if (parsed.type === 'ping') {
        ws.send(JSON.stringify({ type: 'pong', timestamp: Date.now() }));
      }
    } catch {
      // 忽略普通字符串输入
    }
  });

  ws.on('close', () => {
    unregisterClient(ws);
    console.log(`[WebSocket] 客户端断开连接, 剩余在线数: ${wss.clients.size}`);
  });

  ws.on('error', (err) => {
    console.error('[WebSocket 错误]:', err);
  });
});

// 定时心跳清理假死连接（30秒一次）
const heartbeatInterval = setInterval(() => {
  wss.clients.forEach((ws) => {
    if (ws.isAlive === false) {
      console.log('[WebSocket] 检测到僵尸连接，执行清理断开');
      return ws.terminate();
    }
    ws.isAlive = false;
    ws.ping();
  });
}, 30000);

wss.on('close', () => {
  clearInterval(heartbeatInterval);
});

export { app, server, wss };

// 当直接通过 node server/index.js 启动时执行监听
const isDirectRun = process.argv[1]?.endsWith('server/index.js') || process.argv[1]?.endsWith('server/index');
if (isDirectRun) {
  const PORT = process.env.PORT || 3001;
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`🍅 [Pomodoro Webhook Server] 正在监听端口: http://0.0.0.0:${PORT}`);
    console.log(`   - 健康检查: http://localhost:${PORT}/health`);
    console.log(`   - Webhook 接口: POST http://localhost:${PORT}/webhook/ring | /webhook/tradingview`);
    console.log(`   - WebSocket 地址: ws://localhost:${PORT}/ws`);
    console.log(`   - Webhook Token: ${process.env.WEBHOOK_TOKEN ? '已通过环境变量 WEBHOOK_TOKEN 配置' : '使用默认开发凭证'}`);
  });
}
