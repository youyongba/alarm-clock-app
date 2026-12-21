/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import express from 'express';
import http from 'http';
import path from 'path';
import cors from 'cors';
import { WebSocketServer, WebSocket } from 'ws';
import { createServer as createViteServer } from 'vite';
import { mountWebhookRoutes, deduplicator } from './webhook.js';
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

/**
 * 【服务一：后端 + Web 控制台融合服务】
 * 统一提供：
 * 1. 后端核心 API (POST /webhook/ring, /health, /api/webhook/*, /api/auth/*)
 * 2. WebSocket 实时多设备响铃广播服务 (/ws)
 * 3. Web / PC 控制台前端界面 (开发环境通过 Vite 中间件热更新，生产环境静态托管 web.html)
 */
const app = express();
app.use(cors());
app.use(express.json({ limit: '64kb' }));

const server = http.createServer(app);
const wss = new WebSocketServer({ noServer: true });

// 路由 /ws 协议升级请求
server.on('upgrade', (req, socket, head) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/ws') {
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
      });
    }
  } catch {
    // 忽略异常 URL
  }
});

/**
 * 向当前已连接的所有活跃客户端广播消息
 * @param {object} data
 * @returns {number} 接收到广播的设备数量
 */
export function broadcast(data) {
  const messageStr = JSON.stringify(data);
  let count = 0;
  wss.clients.forEach((client) => {
    if (client.readyState === WebSocket.OPEN) {
      try {
        client.send(messageStr);
        count += 1;
      } catch (err) {
        console.error('[WS Web+Backend Broadcast Error]:', err);
      }
    }
  });
  return count;
}

const billingService = createBillingService();
const billingRouter = createBillingRouter(billingService);
const webhookManager = createWebhookManagerRouter(broadcast, {
  resolveAuthUser: resolveSerializedUserFromRequest,
  onBroadcastSuccess: (user) => incrementUserWebhookRingCount(user?.uid),
});
const authRouter = createAuthRouter();
const adminRouter = createAdminRouter({ broadcastFn: broadcast, billingService });

// ================= 后端核心 API 路由 =================

// 1. 服务健康检查
app.get('/health', (req, res) => {
  res.json({
    ok: true,
    service: 'backend-and-web-service',
    role: 'backend_plus_web_console',
    timestamp: Date.now(),
    wsClientsCount: wss.clients.size,
    dedupCacheSize: deduplicator.size,
  });
});

// 2. Webhook 触发与广播（严格要求付费会员专属 Token）
mountWebhookRoutes(app, broadcast, {
  resolveWebhookEntitlement: resolveWebhookEntitlementByToken,
  onBroadcastSuccess: (user) => incrementUserWebhookRingCount(user?.uid),
});

// 3. Webhook 运行监控与模拟调试接口
app.get('/api/webhook/status', (req, res) => webhookManager.getStatus(req, res));
app.post('/api/webhook/test-trigger', (req, res) => webhookManager.testTrigger(req, res));
app.post('/api/webhook/clear-logs', (req, res) => webhookManager.clearLogs(req, res));
app.delete('/api/webhook/logs', (req, res) => webhookManager.clearLogs(req, res));
app.post('/api/webhook/ping-clients', (req, res) => webhookManager.pingClients(req, res));

// 4. 用户认证与 Base 主网 USDC 计费接口
mountAuthRoutes(app, authRouter);
mountBillingRoutes(app, billingRouter);

// 5. 后台管理端认证与管理接口 (/api/admin/*)
mountAdminRoutes(app, adminRouter);

// ================= WebSocket 连接处理 =================
wss.on('connection', (ws, req) => {
  registerClient(ws, req, 'Web-Backend-Server');
  ws.isAlive = true;

  ws.send(
    JSON.stringify({
      type: 'connected',
      server: 'Web-Backend-Server',
      message: '成功连接到「后端 + Web 控制台」核心服务',
      timestamp: Date.now(),
      clientsOnline: wss.clients.size,
    })
  );

  ws.on('pong', () => {
    ws.isAlive = true;
  });

  ws.on('message', (msg) => {
    try {
      const parsed = JSON.parse(msg.toString());
      if (parsed.type === 'ping') {
        ws.send(JSON.stringify({ type: 'pong', timestamp: Date.now() }));
      }
    } catch {
      // 忽略普通消息
    }
  });

  ws.on('close', () => {
    unregisterClient(ws);
  });
});

// ================= Web PC 控制台前端页面托管 =================
async function setupWebFrontend() {
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    // 开发环境使用 Vite 中间件
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server },
        hmr: { server },
      },
      appType: 'spa',
    });

    // 将根路径或 /web 或 /pc 引导至 web.html，/admin 引导至 admin.html
    app.use((req, res, next) => {
      const pathname = req.url.split('?')[0];
      if (pathname === '/admin' || pathname.startsWith('/admin/')) {
        req.url = '/admin.html' + (req.url.includes('?') ? '?' + req.url.split('?')[1] : '');
      } else if (
        pathname === '/' ||
        pathname === '/web' ||
        pathname === '/pc' ||
        pathname.startsWith('/web/') ||
        pathname.startsWith('/pc/')
      ) {
        req.url = '/web.html' + (req.url.includes('?') ? '?' + req.url.split('?')[1] : '');
      }
      next();
    });

    app.use(vite.middlewares);
  } else {
    // 生产环境直接托管编译后的静态资源
    app.get(['/admin', '/admin/*'], (req, res) => {
      res.sendFile(path.resolve('dist/admin.html'));
    });
    app.use(express.static('dist'));
    app.get('*', (req, res) => {
      res.sendFile(path.resolve('dist/web.html'));
    });
  }
}

// 启动独立监听函数
export async function startServer(port = parseInt(process.env.PORT || '3000', 10)) {
  await setupWebFrontend();
  return new Promise((resolve) => {
    server.listen(port, '0.0.0.0', () => {
      console.log(`🌐 [后端 + Web 控制台服务] 启动就绪: http://localhost:${port}`);
      console.log(`   - Web PC 控制台: http://localhost:${port}/web`);
      console.log(`   - Webhook 接收: POST http://localhost:${port}/webhook/ring | /webhook/tradingview`);
      console.log(`   - WebSocket: ws://localhost:${port}/ws`);
      console.log(`   - 账户认证 API: http://localhost:${port}/api/auth/*`);
      resolve({ app, server, wss, port });
    });
  });
}

const isDirectRun =
  process.argv[1]?.endsWith('server-web.js') ||
  process.argv[1]?.endsWith('server-web-backend.js') ||
  process.argv[1]?.endsWith('server-web');

if (isDirectRun) {
  startServer().catch((err) => {
    console.error('Failed to start Web + Backend server:', err);
    process.exit(1);
  });
}

export { app, server, wss };
export default app;
