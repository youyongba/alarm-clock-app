/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import crypto from 'crypto';
import { validatePassword } from '../src/utils/auth-logic.js';
import { filterAdminUsers, filterAdminLogs } from '../src/utils/admin-logic.js';
import { listUsersForAdmin, updateUserByAdmin } from './auth.js';
import { createBillingService } from './billing.js';
import {
  deduplicator,
  getActiveClientsList,
  getWebhookLogs,
  clearWebhookLogs,
  recordWebhookLog,
  disconnectClientById,
} from './webhook-manager.js';

const ADMIN_SESSION_TTL_MS = 12 * 60 * 60 * 1000;

/**
 * 使用 scrypt + 随机盐生成不可逆密码哈希
 * @param {string} password
 * @returns {string}
 */
function hashAdminPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

/**
 * 常量时间校验 scrypt 哈希密码
 * @param {string} password
 * @param {string} storedHash
 * @returns {boolean}
 */
function verifyScryptPassword(password, storedHash) {
  if (!password || !storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  try {
    const keyBuf = Buffer.from(keyHex, 'hex');
    const derivedBuf = crypto.scryptSync(password, salt, 64);
    if (keyBuf.length !== derivedBuf.length) return false;
    return crypto.timingSafeEqual(keyBuf, derivedBuf);
  } catch {
    return false;
  }
}

/**
 * 常量时间比对环境变量管理口令
 * @param {string} candidate
 * @param {string} expected
 * @returns {boolean}
 */
function verifyPlainPasscodeTimingSafe(candidate, expected) {
  if (!candidate || !expected) return false;
  const a = crypto.createHash('sha256').update(String(candidate)).digest();
  const b = crypto.createHash('sha256').update(String(expected)).digest();
  return crypto.timingSafeEqual(a, b);
}

/**
 * 判断来源 Origin 是否属于受信任同源或本地开发环境（严禁在鉴权接口返回 * 通配 CORS）
 * @param {string} origin
 * @param {import('express').Request} req
 * @returns {boolean}
 */
function isAllowedAdminOrigin(origin, req) {
  if (!origin) return true;
  try {
    const originUrl = new URL(origin);
    const reqHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
    if (reqHost && originUrl.host === reqHost) return true;

    const appUrl = (process.env.APP_URL || '').trim();
    if (appUrl && appUrl !== 'MY_APP_URL') {
      try {
        if (originUrl.origin === new URL(appUrl).origin) return true;
      } catch {
        // ignore malformed APP_URL
      }
    }

    if (originUrl.hostname === 'localhost' || originUrl.hostname === '127.0.0.1') {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * 创建后台管理鉴权与管理 API 路由工厂
 * @param {{ broadcastFn?: (data: object) => number, getEnvPasscode?: () => string, billingService?: ReturnType<typeof createBillingService> }} [options]
 */
export function createAdminRouter(options = {}) {
  const {
    broadcastFn = () => 0,
    getEnvPasscode = () => (process.env.ADMIN_PASSCODE || '').trim(),
    billingService = createBillingService(),
  } = options;

  // 服务端内存状态：首次声明后的 scrypt 密码哈希与会话 Map（与 JWT/Bearer 会话隔离）
  let claimedPasswordHash = null;
  let claimedAt = null;
  const adminSessions = new Map();

  const getAuthConfigState = () => {
    const envPasscode = getEnvPasscode();
    if (envPasscode) {
      return { configured: true, requiresSetup: false, authSource: 'env' };
    }
    if (claimedPasswordHash) {
      return { configured: true, requiresSetup: false, authSource: 'claimed' };
    }
    return { configured: false, requiresSetup: true, authSource: 'unconfigured' };
  };

  const issueSession = (req, authSource) => {
    const token = crypto.randomBytes(32).toString('hex');
    const now = Date.now();
    const session = {
      token,
      username: 'admin',
      role: 'superadmin',
      authSource,
      createdAt: now,
      lastSeenAt: now,
      expiresAt: now + ADMIN_SESSION_TTL_MS,
      ip: String(req?.ip || req?.headers?.['x-forwarded-for'] || '127.0.0.1').replace(/^::ffff:/, ''),
    };
    adminSessions.set(token, session);
    return session;
  };

  const extractSession = (req) => {
    const authHeader = String(req?.headers?.authorization || '');
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();
    if (!token) return null;
    const session = adminSessions.get(token);
    if (!session) return null;
    if (Date.now() > session.expiresAt) {
      adminSessions.delete(token);
      return null;
    }
    session.lastSeenAt = Date.now();
    return session;
  };

  /**
   * 后台接口严格 CORS 守卫：覆盖全局 cors() 通配符，禁止任意第三方源携带凭证访问 /api/admin/*
   */
  const corsGuard = (req, res, next) => {
    const origin = req.headers.origin;
    if (origin) {
      if (!isAllowedAdminOrigin(origin, req)) {
        res.removeHeader('Access-Control-Allow-Origin');
        return res.status(403).json({ ok: false, message: '禁止非受信任来源访问后台管理接口' });
      }
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
    } else {
      res.removeHeader('Access-Control-Allow-Origin');
    }

    if (req.method === 'OPTIONS') {
      return res.status(204).end();
    }
    return next();
  };

  /**
   * 服务端强制管理员认证中间件
   */
  const requireAdmin = (req, res, next) => {
    const session = extractSession(req);
    if (!session) {
      return res.status(401).json({ ok: false, message: '管理员未登录或会话已过期，请重新登录' });
    }
    req.adminSession = session;
    return next();
  };

  return {
    corsGuard,
    requireAdmin,

    /**
     * GET /api/admin/auth/status
     * 返回管理员初始化状态（严禁暴露任何密码或哈希）
     */
    getAuthStatus(req, res) {
      const state = getAuthConfigState();
      return res.json({
        ok: true,
        adminUsername: 'admin',
        configured: state.configured,
        requiresSetup: state.requiresSetup,
        authSource: state.authSource,
        claimedAt,
      });
    },

    /**
     * POST /api/admin/auth/setup
     * 首次未配置 ADMIN_PASSCODE 时，允许一次性设置 admin 初始密码并锁定初始化接口
     */
    setupAdmin(req, res) {
      const state = getAuthConfigState();
      if (!state.requiresSetup) {
        return res.status(409).json({
          ok: false,
          message: '管理员密码已设置或已由环境变量锁定，请直接使用 admin 登录',
        });
      }

      const { username = 'admin', password, confirmPassword } = req.body || {};
      const cleanUser = String(username || 'admin').trim().toLowerCase();
      if (cleanUser !== 'admin') {
        return res.status(400).json({ ok: false, message: '后台超级管理员账号固定为 admin' });
      }

      const pwdCheck = validatePassword(password);
      if (!pwdCheck.valid) {
        return res.status(400).json({ ok: false, message: pwdCheck.message });
      }

      if (typeof confirmPassword === 'string' && confirmPassword !== password) {
        return res.status(400).json({ ok: false, message: '两次输入的密码不一致' });
      }

      claimedPasswordHash = hashAdminPassword(password);
      claimedAt = Date.now();

      const session = issueSession(req, 'claimed');
      return res.json({
        ok: true,
        message: 'admin 管理员初始密码设置成功，已自动登录后台',
        token: session.token,
        admin: {
          username: session.username,
          role: session.role,
          authSource: session.authSource,
          loginAt: session.createdAt,
        },
      });
    },

    /**
     * POST /api/admin/auth/login
     * 校验 admin 账号与密码，签发服务端 Bearer 会话令牌
     */
    login(req, res) {
      const state = getAuthConfigState();
      if (state.requiresSetup) {
        return res.status(409).json({
          ok: false,
          requiresSetup: true,
          message: '后台尚未设置管理员初始密码，请先完成首次初始化设置',
        });
      }

      const { username, password } = req.body || {};
      const cleanUser = String(username || '').trim().toLowerCase();
      if (cleanUser !== 'admin' || !password || typeof password !== 'string') {
        return res.status(401).json({ ok: false, message: '管理员账号或密码错误' });
      }

      const envPasscode = getEnvPasscode();
      const verified = envPasscode
        ? verifyPlainPasscodeTimingSafe(password, envPasscode)
        : verifyScryptPassword(password, claimedPasswordHash);

      if (!verified) {
        return res.status(401).json({ ok: false, message: '管理员账号或密码错误' });
      }

      const session = issueSession(req, state.authSource);
      return res.json({
        ok: true,
        message: '管理员登录成功',
        token: session.token,
        admin: {
          username: session.username,
          role: session.role,
          authSource: session.authSource,
          loginAt: session.createdAt,
        },
      });
    },

    /**
     * GET /api/admin/auth/me
     */
    getMe(req, res) {
      const session = req.adminSession;
      return res.json({
        ok: true,
        admin: {
          username: session.username,
          role: session.role,
          authSource: session.authSource,
          loginAt: session.createdAt,
          lastSeenAt: session.lastSeenAt,
          expiresAt: session.expiresAt,
          ip: session.ip,
        },
        activeSessionsCount: adminSessions.size,
      });
    },

    /**
     * POST /api/admin/auth/change-password
     */
    changePassword(req, res) {
      const envPasscode = getEnvPasscode();
      if (envPasscode) {
        return res.status(403).json({
          ok: false,
          message: '当前由服务端环境变量 ADMIN_PASSCODE 托管密码，请在部署环境中修改',
        });
      }

      const { currentPassword, newPassword } = req.body || {};
      if (!verifyScryptPassword(currentPassword, claimedPasswordHash)) {
        return res.status(401).json({ ok: false, message: '当前管理员密码不正确' });
      }

      const pwdCheck = validatePassword(newPassword);
      if (!pwdCheck.valid) {
        return res.status(400).json({ ok: false, message: pwdCheck.message });
      }

      claimedPasswordHash = hashAdminPassword(newPassword);

      // 使其他旧会话失效，保留当前会话或签发新令牌
      const currentToken = req.adminSession.token;
      for (const token of adminSessions.keys()) {
        if (token !== currentToken) {
          adminSessions.delete(token);
        }
      }

      return res.json({
        ok: true,
        message: '管理员密码已更新，其他已登录会话已自动下线',
      });
    },

    /**
     * POST /api/admin/auth/logout
     */
    logout(req, res) {
      const session = req.adminSession;
      if (session?.token) {
        adminSessions.delete(session.token);
      }
      return res.json({ ok: true, message: '管理员已安全退出登录' });
    },

    /**
     * GET /api/admin/overview
     * 汇总服务端真实运行指标
     */
    getOverview(req, res) {
      const users = listUsersForAdmin();
      const activeClients = getActiveClientsList();
      const logs = getWebhookLogs();
      const disabledCount = users.filter((u) => u.disabled).length;
      const billingSummary = billingService.getAdminOverview();

      return res.json({
        ok: true,
        metrics: {
          totalUsers: users.length,
          activeUsers: users.length - disabledCount,
          disabledUsers: disabledCount,
          paidUsers: billingSummary.stats.paidUsersCount,
          freeUsers: billingSummary.stats.freeUsersCount,
          revenueUsdc: billingSummary.stats.revenueUsdc,
          paidOrdersCount: billingSummary.stats.paidOrdersCount,
          pendingOrdersCount: billingSummary.stats.pendingOrdersCount,
          clientsOnline: activeClients.length,
          totalLogsCount: logs.length,
          dedupCacheCount: deduplicator.size,
          adminSessionsCount: adminSessions.size,
        },
        recentLogs: logs.slice(0, 10),
        activeClients: activeClients.slice(0, 10),
        uptimeSec: Math.floor(process.uptime()),
        timestamp: Date.now(),
      });
    },

    /**
     * GET /api/admin/users
     */
    getUsers(req, res) {
      const q = String(req.query?.q || '');
      const status = String(req.query?.status || 'all');
      const allUsers = listUsersForAdmin();
      const filtered = filterAdminUsers(allUsers, { query: q, status });
      return res.json({
        ok: true,
        total: allUsers.length,
        filteredCount: filtered.length,
        users: filtered,
      });
    },

    /**
     * PATCH /api/admin/users/:uid
     */
    updateUser(req, res) {
      const uid = String(req.params?.uid || '').trim();
      const { disabled, role, regenerateWebhookToken, nickname } = req.body || {};
      const updates = {};

      if (typeof disabled === 'boolean') updates.disabled = disabled;
      if (role === 'member' || role === 'operator') updates.role = role;
      if (typeof nickname === 'string' && nickname.trim()) updates.nickname = nickname.trim();
      if (regenerateWebhookToken === true) {
        updates.webhookToken = `tk_${crypto.randomBytes(8).toString('hex')}`;
      }

      const updated = updateUserByAdmin(uid, updates);
      if (!updated) {
        return res.status(404).json({ ok: false, message: '未找到指定用户' });
      }
      return res.json({
        ok: true,
        message: '用户配置已更新',
        user: updated,
      });
    },

    /**
     * GET /api/admin/clients
     */
    getClients(req, res) {
      const clients = getActiveClientsList();
      return res.json({
        ok: true,
        clientsOnline: clients.length,
        clients,
      });
    },

    /**
     * POST /api/admin/clients/ping
     */
    pingClients(req, res) {
      const count = broadcastFn({ type: 'ping', timestamp: Date.now(), source: 'Admin Console' });
      return res.json({
        ok: true,
        notified: count,
        message: `已向 ${count} 台在线设备发送心跳探测`,
      });
    },

    /**
     * POST /api/admin/clients/:clientId/disconnect
     */
    disconnectClient(req, res) {
      const clientId = String(req.params?.clientId || '').trim();
      const removed = disconnectClientById(clientId);
      if (!removed) {
        return res.status(404).json({ ok: false, message: '设备已离线或连接不存在' });
      }
      return res.json({ ok: true, message: '已断开该设备连接' });
    },

    /**
     * GET /api/admin/logs
     */
    getLogs(req, res) {
      const status = String(req.query?.status || 'all');
      const q = String(req.query?.q || '');
      const logs = filterAdminLogs(getWebhookLogs(), { status, query: q });
      return res.json({
        ok: true,
        total: logs.length,
        logs,
      });
    },

    /**
     * DELETE /api/admin/logs
     */
    clearLogs(req, res) {
      clearWebhookLogs();
      return res.json({ ok: true, message: '已清空 Webhook 审计日志' });
    },

    /**
     * POST /api/admin/webhook/test
     */
    triggerTestWebhook(req, res) {
      const body = req.body || {};
      const eventId = `admin-test-${Date.now().toString().slice(-6)}`;
      const message = String(body.message || '后台管理页发起的测试响铃').slice(0, 120);
      const durationMs = Math.min(30000, Math.max(1000, Number(body.durationMs) || 3000));
      const sound = ['ring', 'focus-end', 'break-end'].includes(body.sound) ? body.sound : 'ring';

      const payload = {
        type: 'ring',
        eventId,
        source: 'Admin 后台控制台',
        message,
        durationMs,
        sound,
        receivedAt: Date.now(),
      };

      const notified = broadcastFn(payload);
      recordWebhookLog({
        eventId,
        source: payload.source,
        message,
        durationMs,
        sound,
        clientsNotified: notified,
        isDuplicate: false,
        status: 'broadcasted',
        clientIp: req.ip || '127.0.0.1',
      });

      return res.json({
        ok: true,
        message: `测试响铃已下发至 ${notified} 台设备`,
        eventId,
        clientsNotified: notified,
      });
    },

    /**
     * GET /api/admin/billing/overview
     */
    getBillingOverview(req, res) {
      const status = String(req.query?.status || 'all');
      const q = String(req.query?.q || '');
      return res.json(billingService.getAdminOverview({ status, q }));
    },

    /**
     * PATCH /api/admin/billing/config
     */
    updateBillingConfig(req, res) {
      const result = billingService.updateAdminConfig(req.body || {});
      if (!result.ok) {
        return res.status(result.status || 400).json(result);
      }
      return res.json(result);
    },

    /**
     * POST /api/admin/billing/orders/:orderId/verify
     */
    async verifyBillingOrder(req, res) {
      const orderId = String(req.params?.orderId || '').trim();
      const result = await billingService.verifyOrderAsAdmin(orderId);
      if (!result.ok) {
        return res.status(result.status || 400).json(result);
      }
      return res.json(result);
    },

    /**
     * PATCH /api/admin/billing/orders/:orderId
     */
    updateBillingOrder(req, res) {
      const orderId = String(req.params?.orderId || '').trim();
      const { action, txHash, note } = req.body || {};
      const result = billingService.updateOrderAsAdmin(orderId, { action, txHash, note });
      if (!result.ok) {
        return res.status(result.status || 400).json(result);
      }
      return res.json(result);
    },

    /**
     * POST /api/admin/billing/users/:uid/subscription
     */
    updateUserSubscription(req, res) {
      const uid = String(req.params?.uid || '').trim();
      const { action, days, planId, note } = req.body || {};
      const result = billingService.updateUserSubscriptionAsAdmin(uid, {
        action,
        days,
        planId,
        note,
      });
      if (!result.ok) {
        return res.status(result.status || 400).json(result);
      }
      return res.json(result);
    },
  };
}

/**
 * 统一向 Express App 挂载 /api/admin/* 路由
 * @param {import('express').Express} targetApp
 * @param {ReturnType<typeof createAdminRouter>} adminRouter
 */
export function mountAdminRoutes(targetApp, adminRouter) {
  targetApp.use('/api/admin', adminRouter.corsGuard);

  targetApp.get('/api/admin/auth/status', (req, res) => adminRouter.getAuthStatus(req, res));
  targetApp.post('/api/admin/auth/setup', (req, res) => adminRouter.setupAdmin(req, res));
  targetApp.post('/api/admin/auth/login', (req, res) => adminRouter.login(req, res));

  targetApp.get('/api/admin/auth/me', adminRouter.requireAdmin, (req, res) => adminRouter.getMe(req, res));
  targetApp.post('/api/admin/auth/change-password', adminRouter.requireAdmin, (req, res) =>
    adminRouter.changePassword(req, res)
  );
  targetApp.post('/api/admin/auth/logout', adminRouter.requireAdmin, (req, res) => adminRouter.logout(req, res));

  targetApp.get('/api/admin/overview', adminRouter.requireAdmin, (req, res) => adminRouter.getOverview(req, res));
  targetApp.get('/api/admin/users', adminRouter.requireAdmin, (req, res) => adminRouter.getUsers(req, res));
  targetApp.patch('/api/admin/users/:uid', adminRouter.requireAdmin, (req, res) => adminRouter.updateUser(req, res));
  targetApp.get('/api/admin/clients', adminRouter.requireAdmin, (req, res) => adminRouter.getClients(req, res));
  targetApp.post('/api/admin/clients/ping', adminRouter.requireAdmin, (req, res) => adminRouter.pingClients(req, res));
  targetApp.post('/api/admin/clients/:clientId/disconnect', adminRouter.requireAdmin, (req, res) =>
    adminRouter.disconnectClient(req, res)
  );
  targetApp.get('/api/admin/logs', adminRouter.requireAdmin, (req, res) => adminRouter.getLogs(req, res));
  targetApp.delete('/api/admin/logs', adminRouter.requireAdmin, (req, res) => adminRouter.clearLogs(req, res));
  targetApp.post('/api/admin/webhook/test', adminRouter.requireAdmin, (req, res) =>
    adminRouter.triggerTestWebhook(req, res)
  );

  // 付费与 Base 主网 USDC 收款管理接口
  targetApp.get('/api/admin/billing/overview', adminRouter.requireAdmin, (req, res) =>
    adminRouter.getBillingOverview(req, res)
  );
  targetApp.patch('/api/admin/billing/config', adminRouter.requireAdmin, (req, res) =>
    adminRouter.updateBillingConfig(req, res)
  );
  targetApp.post('/api/admin/billing/orders/:orderId/verify', adminRouter.requireAdmin, (req, res) =>
    adminRouter.verifyBillingOrder(req, res)
  );
  targetApp.patch('/api/admin/billing/orders/:orderId', adminRouter.requireAdmin, (req, res) =>
    adminRouter.updateBillingOrder(req, res)
  );
  targetApp.post('/api/admin/billing/users/:uid/subscription', adminRouter.requireAdmin, (req, res) =>
    adminRouter.updateUserSubscription(req, res)
  );
}
