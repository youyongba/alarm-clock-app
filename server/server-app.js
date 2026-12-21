/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import express from 'express';
import http from 'http';
import https from 'https';
import fs from 'fs';
import path from 'path';
import cors from 'cors';
import { createServer as createViteServer } from 'vite';

/**
 * 【独立 Mobile 纯前端项目的静态托管与透明反代宿主】
 * 注意：Mobile 前端本身不包含任何独立后端或独立 WebSocketServer。
 * - 开发态推荐直接使用 `npm run dev:mobile` (vite --config mobile/vite.config.js --port 3002)
 * - 若生产环境使用本文件托管 `mobile/dist` 静态产物，它将 /api/*、/webhook/*、/health 与 /ws 透传到共用后端 (BACKEND_URL)
 */
const app = express();
app.use(cors());
app.use(express.json({ limit: '64kb' }));
app.use('/webhook', express.text({ type: 'text/*', limit: '64kb' }));

const server = http.createServer(app);

// Web前端与Mobile前端共用的统一后端地址（默认 http://localhost:3000）
export const BACKEND_URL = (process.env.BACKEND_URL || 'http://localhost:3000').replace(/\/+$/, '');
export const BACKEND_WS_URL = (process.env.BACKEND_WS_URL || BACKEND_URL.replace(/^http/, 'ws') + '/ws');

// 将 /ws WebSocket 升级请求原样透传至共用后端（不创建重复的 WebSocketServer，不伪造桥接客户端）
server.on('upgrade', (req, socket, head) => {
  try {
    const reqUrl = new URL(req.url, 'http://localhost');
    if (reqUrl.pathname !== '/ws') return;

    const target = new URL(BACKEND_URL);
    const transport = target.protocol === 'https:' ? https : http;
    const proxyReq = transport.request({
      hostname: target.hostname,
      port: target.port || (target.protocol === 'https:' ? 443 : 80),
      path: `${reqUrl.pathname}${reqUrl.search}`,
      method: req.method || 'GET',
      headers: {
        ...req.headers,
        host: target.host,
      },
    });

    proxyReq.on('upgrade', (proxyRes, proxySocket, proxyHead) => {
      const headerLines = Object.entries(proxyRes.headers)
        .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(', ') : v}`)
        .join('\r\n');
      socket.write(`HTTP/1.1 101 Switching Protocols\r\n${headerLines}\r\n\r\n`);
      if (proxyHead?.length) socket.write(proxyHead);
      if (head?.length) proxySocket.write(head);
      proxySocket.pipe(socket);
      socket.pipe(proxySocket);
      proxySocket.on('error', () => socket.destroy());
      socket.on('error', () => proxySocket.destroy());
    });

    proxyReq.on('error', (err) => {
      console.error(`[Mobile WS Proxy Error] 无法连接共用后端 ${BACKEND_WS_URL}:`, err.message);
      socket.destroy();
    });

    proxyReq.end();
  } catch {
    socket.destroy();
  }
});

// 透明代理：将 Mobile 前端的 /api/*、/webhook/* 与 /health 转发至共用后端
const proxyToSharedBackend = async (req, res) => {
  const targetUrl = `${BACKEND_URL}${req.originalUrl}`;
  const safeTargetUrl = `${BACKEND_URL}${req.path}`;
  try {
    const headers = { ...req.headers };
    delete headers.host;
    delete headers['content-length'];

    const options = {
      method: req.method,
      headers: {
        ...headers,
        'x-forwarded-for': req.ip,
        'x-frontend-origin': 'mobile-standalone-frontend',
      },
    };

    if (req.method !== 'GET' && req.method !== 'HEAD' && req.body !== undefined) {
      if (typeof req.body === 'string') {
        options.body = req.body;
        options.headers['content-type'] = req.headers['content-type'] || 'text/plain; charset=utf-8';
      } else {
        options.body = JSON.stringify(req.body);
        options.headers['content-type'] = 'application/json';
      }
    }

    const response = await fetch(targetUrl, options);
    const contentType = response.headers.get('content-type') || '';
    res.status(response.status);

    if (contentType.includes('application/json')) {
      const data = await response.json();
      res.json(data);
    } else {
      const text = await response.text();
      res.send(text);
    }
  } catch (err) {
    console.error(`[Mobile HTTP Proxy Error] 无法转发至共用后端 ${safeTargetUrl}:`, err.message);
    res.status(502).json({
      ok: false,
      message: `无法连接到共用后端服务 (${BACKEND_URL})`,
      targetUrl: safeTargetUrl,
      hint: '请确保已启动「Web前端 + 后端」服务 (npm run dev 或 npm run dev:web)',
    });
  }
};

app.get('/health', proxyToSharedBackend);
app.all('/api/*', proxyToSharedBackend);
app.all('/webhook/*', proxyToSharedBackend);

// ================= Mobile 纯前端页面托管 =================
async function setupMobileFrontend() {
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const vite = await createViteServer({
      configFile: path.resolve('mobile/vite.config.js'),
      server: {
        middlewareMode: true,
        ws: { server },
        hmr: { server },
      },
      appType: 'spa',
    });

    app.use(vite.middlewares);
  } else {
    const mobileDistDir = path.resolve('mobile/dist');
    const mobileDistHtml = path.join(mobileDistDir, 'index.html');
    const fallbackDistDir = path.resolve('dist');
    const fallbackDistHtml = path.join(fallbackDistDir, 'mobile.html');

    if (fs.existsSync(mobileDistHtml)) {
      app.use(
        express.static(mobileDistDir, {
          setHeaders: (res, filePath) => {
            if (filePath.endsWith('sw.js')) {
              res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
            }
          },
        })
      );
      app.get('*', (req, res) => {
        res.sendFile(mobileDistHtml);
      });
    } else {
      app.use(express.static(fallbackDistDir));
      app.get('*', (req, res) => {
        res.sendFile(fallbackDistHtml);
      });
    }
  }
}

export async function startServer(port = parseInt(process.env.APP_PORT || process.env.PORT || '3002', 10)) {
  await setupMobileFrontend();

  return new Promise((resolve) => {
    server.listen(port, '0.0.0.0', () => {
      console.log(`📱 [Mobile 独立纯前端托管] 启动就绪: http://localhost:${port}`);
      console.log(`   - 共用后端目标: ${BACKEND_URL}`);
      console.log(`   - WebSocket 透传目标: ${BACKEND_WS_URL}`);
      resolve({ app, server, port, backendUrl: BACKEND_URL });
    });
  });
}

const isDirectRun =
  process.argv[1]?.endsWith('server-app.js') ||
  process.argv[1]?.endsWith('server-mobile.js') ||
  process.argv[1]?.endsWith('server-app');

if (isDirectRun) {
  startServer().catch((err) => {
    console.error('Failed to start Mobile frontend host:', err);
    process.exit(1);
  });
}

export { app, server };
export default app;
