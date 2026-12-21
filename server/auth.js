/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import crypto from 'crypto';
import {
  normalizeUsername,
  validateUsername,
  validatePassword,
  createDefaultUser,
} from '../src/utils/auth-logic.js';
import {
  createDefaultSubscription,
  getSubscriptionSummary,
} from '../src/utils/billing-logic.js';

const USER_SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const ALLOWED_SOUND_TYPES = new Set(['ring', 'focus-end', 'break-end']);

/**
 * 内存用户数据存储（与进程生命周期绑定，生产环境可替换为持久化数据库）
 */
const usersByUsername = new Map();
// 存储用户的 scrypt 密码哈希：normalizedUsername -> "saltHex:derivedHex"
const passwordsByUsername = new Map();
// 存储用户的活跃会话 Token：token -> { username, createdAt, expiresAt }
const tokensMap = new Map();

// 延迟生成的进程级 2048 位 RSA-OAEP-256 密钥对（私钥仅驻留服务端内存）
let defaultRsaKeyPair = null;

/**
 * 生成 2048 位 RSA 密钥对与指纹标识
 * @returns {{ publicKey: string, privateKey: string, keyId: string }}
 */
export function generateRsaKeyPair() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  const keyId = crypto.createHash('sha256').update(publicKey).digest('hex').slice(0, 16);
  return { publicKey, privateKey, keyId };
}

/**
 * 获取共享默认 RSA 密钥对
 * @returns {{ publicKey: string, privateKey: string, keyId: string }}
 */
function getDefaultRsaKeyPair() {
  if (!defaultRsaKeyPair) {
    defaultRsaKeyPair = generateRsaKeyPair();
  }
  return defaultRsaKeyPair;
}

/**
 * 使用 scrypt + 随机盐生成不可逆密码哈希
 * @param {string} password
 * @returns {string}
 */
function hashPassword(password) {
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
 * 使用服务端 RSA 私钥解密 Base64 密文（RSA-OAEP + SHA-256）
 * @param {string} encryptedBase64
 * @param {string} privateKey
 * @returns {string}
 */
function decryptRsaPassword(encryptedBase64, privateKey) {
  if (!encryptedBase64 || typeof encryptedBase64 !== 'string' || encryptedBase64.length > 1024) {
    throw new Error('INVALID_CIPHERTEXT');
  }
  const trimmed = encryptedBase64.trim();
  if (!/^[A-Za-z0-9+/=]+$/.test(trimmed)) {
    throw new Error('INVALID_CIPHERTEXT');
  }
  const encryptedBuffer = Buffer.from(trimmed, 'base64');
  const decryptedBuffer = crypto.privateDecrypt(
    {
      key: privateKey,
      padding: crypto.constants.RSA_PKCS1_OAEP_PADDING,
      oaepHash: 'sha256',
    },
    encryptedBuffer
  );
  return decryptedBuffer.toString('utf8');
}

/**
 * 生成随机 Bearer 认证 Token 并写入会话表
 * @param {string} normalizedUsername
 * @returns {string}
 */
function issueSessionToken(normalizedUsername) {
  const token = crypto.randomBytes(32).toString('hex');
  const now = Date.now();
  tokensMap.set(token, {
    username: normalizedUsername,
    createdAt: now,
    expiresAt: now + USER_SESSION_TTL_MS,
  });
  return token;
}

/**
 * 生成每用户独立的 Webhook 专属 Token（不可猜解，避免全局共享 dev-token）
 * @returns {string}
 */
export function generateUserWebhookToken() {
  return `tk_${crypto.randomBytes(12).toString('hex')}`;
}

/**
 * 常量时间比对两个字符串（用于 Webhook Token 校验）
 * @param {string} candidate
 * @param {string} expected
 * @returns {boolean}
 */
function timingSafeStringMatch(candidate, expected) {
  if (!candidate || !expected || typeof candidate !== 'string' || typeof expected !== 'string') {
    return false;
  }
  const a = crypto.createHash('sha256').update(candidate).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

/**
 * 序列化返回给前端/后台的用户对象，实时计算会员到期状态与 Webhook 权限
 * @param {object} user
 * @returns {object}
 */
export function serializeUserSafe(user) {
  if (!user) return null;
  const subSummary = getSubscriptionSummary(user);
  const rawSub = user.subscription || createDefaultSubscription();
  return {
    ...user,
    disabled: Boolean(user.disabled),
    role: user.role || 'member',
    subscription: {
      ...rawSub,
      status: subSummary.status,
    },
    isPaid: subSummary.isPaid,
    subscriptionSummary: subSummary,
  };
}

/**
 * 从请求头解析并校验当前会话对应的用户
 * @param {import('express').Request} req
 * @returns {{ token: string, user: object } | { errorStatus: number, errorMessage: string }}
 */
export function resolveAuthenticatedUserFromRequest(req) {
  const authHeader = String(req?.headers?.authorization || '');
  const token = authHeader.replace(/^Bearer\s+/i, '').trim();

  if (!token || !tokensMap.has(token)) {
    return { errorStatus: 401, errorMessage: '未登录或登录已失效' };
  }

  const session = tokensMap.get(token);
  if (!session || Date.now() > session.expiresAt) {
    tokensMap.delete(token);
    return { errorStatus: 401, errorMessage: '登录已过期，请重新登录' };
  }

  const user = usersByUsername.get(session.username);
  if (!user) {
    tokensMap.delete(token);
    return { errorStatus: 404, errorMessage: '用户不存在' };
  }
  if (user.disabled) {
    tokensMap.delete(token);
    return { errorStatus: 403, errorMessage: '该账号已被管理员禁用' };
  }

  return { token, user };
}

/**
 * 解析并校验请求中的用户会话，并返回含实时付费状态的序列化用户对象
 * @param {import('express').Request} req
 * @returns {{ token?: string, user?: object, errorStatus?: number, errorMessage?: string }}
 */
export function resolveSerializedUserFromRequest(req) {
  const res = resolveAuthenticatedUserFromRequest(req);
  if (res.errorStatus) return res;
  return { token: res.token, user: serializeUserSafe(res.user) };
}

/**
 * 判断来源 Origin 是否受信任（支持同源、APP_URL、ALLOWED_ORIGINS 与本地开发端口，禁止通配符 *）
 * @param {string} origin
 * @param {import('express').Request} req
 * @returns {boolean}
 */
export function isAllowedAuthOrigin(origin, req) {
  if (!origin) return true;
  try {
    const originUrl = new URL(origin);
    const reqHost = String(req.headers?.['x-forwarded-host'] || req.headers?.host || '')
      .split(',')[0]
      .trim();
    if (reqHost && originUrl.host === reqHost) return true;

    const appUrl = (process.env.APP_URL || '').trim();
    if (appUrl && appUrl !== 'MY_APP_URL') {
      try {
        if (originUrl.origin === new URL(appUrl).origin) return true;
      } catch {
        // 忽略格式异常的 APP_URL
      }
    }

    const extraOrigins = String(process.env.ALLOWED_ORIGINS || '')
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
    if (extraOrigins.includes(originUrl.origin)) return true;

    if (originUrl.hostname === 'localhost' || originUrl.hostname === '127.0.0.1') {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * 过滤并合并允许更新的用户偏好设置
 * @param {object} current
 * @param {object} incoming
 * @returns {object}
 */
function sanitizeSettingsUpdate(current, incoming) {
  const next = { ...(current || {}) };
  if (
    typeof incoming.defaultRingDurationMs === 'number' &&
    Number.isFinite(incoming.defaultRingDurationMs)
  ) {
    next.defaultRingDurationMs = Math.min(60000, Math.max(500, Math.round(incoming.defaultRingDurationMs)));
  }
  if (typeof incoming.soundType === 'string' && ALLOWED_SOUND_TYPES.has(incoming.soundType)) {
    next.soundType = incoming.soundType;
  }
  if (typeof incoming.obeyMuteSwitch === 'boolean') {
    next.obeyMuteSwitch = incoming.obeyMuteSwitch;
  }
  if (typeof incoming.keepScreenOn === 'boolean') {
    next.keepScreenOn = incoming.keepScreenOn;
  }
  return next;
}

/**
 * 过滤并合并允许更新的用户统计数据
 * @param {object} current
 * @param {object} incoming
 * @returns {object}
 */
function sanitizeStatsUpdate(current, incoming) {
  const next = { ...(current || {}) };
  const numericKeys = [
    'totalFocusMinutes',
    'totalCompletedPomodoros',
    'totalWebhookRings',
    'totalCyclingKm',
    'totalCaloriesKcal',
  ];
  for (const key of numericKeys) {
    if (typeof incoming[key] === 'number' && Number.isFinite(incoming[key]) && incoming[key] >= 0) {
      next[key] = incoming[key];
    }
  }
  return next;
}

/**
 * 创建 Express 用户认证路由处理器
 * 仅保留：RSA 公钥获取、用户名+RSA加密密码登录（首次登录自动注册）、当前用户信息、更新资料、退出登录
 * @param {{ keyPair?: { publicKey: string, privateKey: string, keyId: string } }} [options]
 */
export function createAuthRouter(options = {}) {
  const rsaKeyPair = options.keyPair || getDefaultRsaKeyPair();

  return {
    /**
     * 认证路由 CORS 守卫（覆盖全局 cors() 的通配符响应头，拦截非受信任跨源）
     */
    corsGuard(req, res, next) {
      if (typeof res.removeHeader === 'function') {
        res.removeHeader('Access-Control-Allow-Origin');
      }
      const origin = req.headers?.origin;
      if (origin) {
        if (!isAllowedAuthOrigin(origin, req)) {
          return res.status(403).json({ ok: false, message: '拒绝来自未授权来源的请求' });
        }
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      }
      if (req.method === 'OPTIONS') {
        return res.status(204).end();
      }
      return next();
    },

    /**
     * GET /api/auth/public-key
     * 下发 RSA-OAEP-256 公钥用于前端加密登录密码
     */
    getPublicKey(req, res) {
      if (typeof res.setHeader === 'function') {
        res.setHeader('Cache-Control', 'no-store');
      }
      return res.json({
        ok: true,
        keyId: rsaKeyPair.keyId,
        algorithm: 'RSA-OAEP-256',
        publicKey: rsaKeyPair.publicKey,
      });
    },

    /**
     * POST /api/auth/login
     * 用户名 + RSA 加密密码登录；若用户名尚未注册，首次登录自动创建账号
     */
    login(req, res) {
      try {
        if (typeof res.setHeader === 'function') {
          res.setHeader('Cache-Control', 'no-store');
        }
        const { username, encryptedPassword, keyId } = req.body || {};

        const userCheck = validateUsername(username);
        if (!userCheck.valid) {
          return res.status(400).json({ ok: false, message: userCheck.message });
        }

        if (!encryptedPassword || typeof encryptedPassword !== 'string') {
          return res.status(400).json({
            ok: false,
            code: 'ENCRYPTION_REQUIRED',
            message: '请使用 RSA 公钥加密密码后登录',
          });
        }

        if (typeof keyId === 'string' && keyId.trim() && keyId.trim() !== rsaKeyPair.keyId) {
          return res.status(400).json({
            ok: false,
            code: 'PUBLIC_KEY_EXPIRED',
            message: '加密公钥已更新，请重试',
          });
        }

        let password = '';
        try {
          password = decryptRsaPassword(encryptedPassword, rsaKeyPair.privateKey);
        } catch {
          return res.status(400).json({
            ok: false,
            code: 'DECRYPT_FAILED',
            message: '密码解密失败，请重试',
          });
        }

        const pwdCheck = validatePassword(password);
        if (!pwdCheck.valid) {
          return res.status(400).json({ ok: false, message: pwdCheck.message });
        }

        const rawUsername = username.trim();
        const normalized = normalizeUsername(rawUsername);
        const existingUser = usersByUsername.get(normalized);

        // 未注册账号：首次登录即自动注册，并签发个人专属 Webhook Token（默认免费版）
        if (!existingUser) {
          const newUser = createDefaultUser({
            username: rawUsername,
            email: rawUsername,
            nickname: rawUsername.includes('@') ? rawUsername.split('@')[0] : rawUsername,
            webhookToken: generateUserWebhookToken(),
            subscription: createDefaultSubscription(),
          });
          usersByUsername.set(normalized, newUser);
          passwordsByUsername.set(normalized, hashPassword(password));

          const token = issueSessionToken(normalized);
          return res.json({
            ok: true,
            isNewUser: true,
            message: '已自动注册并登录',
            user: serializeUserSafe(newUser),
            token,
          });
        }

        const storedHash = passwordsByUsername.get(normalized);
        if (!storedHash || !verifyScryptPassword(password, storedHash)) {
          return res.status(401).json({ ok: false, message: '用户名或密码错误' });
        }

        if (existingUser.disabled) {
          return res.status(403).json({
            ok: false,
            message: '该账号已被管理员禁用，请联系管理员处理',
          });
        }

        existingUser.lastLoginAt = Date.now();
        const token = issueSessionToken(normalized);

        return res.json({
          ok: true,
          isNewUser: false,
          message: '登录成功',
          user: serializeUserSafe(existingUser),
          token,
        });
      } catch (err) {
        console.error('[Auth Login Error]:', err);
        return res.status(500).json({ ok: false, message: '登录失败，服务器异常' });
      }
    },

    /**
     * GET /api/auth/me
     * 获取当前登录用户信息
     */
    getMe(req, res) {
      try {
        const auth = resolveAuthenticatedUserFromRequest(req);
        if (auth.errorStatus) {
          return res.status(auth.errorStatus).json({ ok: false, message: auth.errorMessage });
        }
        return res.json({ ok: true, user: serializeUserSafe(auth.user) });
      } catch {
        return res.status(500).json({ ok: false, message: '获取用户信息失败' });
      }
    },

    /**
     * POST /api/auth/update-profile
     * 更新当前用户资料与统计数据（仅允许白名单字段；付费用户可申请轮换专属 Token）
     */
    updateProfile(req, res) {
      try {
        const auth = resolveAuthenticatedUserFromRequest(req);
        if (auth.errorStatus) {
          return res.status(auth.errorStatus).json({ ok: false, message: auth.errorMessage });
        }

        const { user } = auth;
        const { nickname, avatar, avatarId, rotateWebhookToken, settings, stats } = req.body || {};

        if (typeof nickname === 'string' && nickname.trim()) {
          user.nickname = nickname.trim().slice(0, 30);
        }
        if (typeof avatar === 'string' && avatar.trim()) {
          user.avatar = avatar.trim().slice(0, 16);
        }
        if (typeof avatarId === 'string') {
          user.avatarId = avatarId.trim().slice(0, 32);
        }
        if (rotateWebhookToken === true) {
          if (!getSubscriptionSummary(user).isPaid) {
            return res.status(403).json({
              ok: false,
              code: 'PAYMENT_REQUIRED',
              message: '仅付费会员可重置专属 Webhook Token',
            });
          }
          user.webhookToken = generateUserWebhookToken();
        }
        if (settings && typeof settings === 'object' && !Array.isArray(settings)) {
          user.settings = sanitizeSettingsUpdate(user.settings, settings);
        }
        if (stats && typeof stats === 'object' && !Array.isArray(stats)) {
          user.stats = sanitizeStatsUpdate(user.stats, stats);
        }

        return res.json({
          ok: true,
          message: '用户资料更新成功',
          user: serializeUserSafe(user),
        });
      } catch (err) {
        console.error('[Auth UpdateProfile Error]:', err);
        return res.status(500).json({ ok: false, message: '更新资料失败' });
      }
    },

    /**
     * POST /api/auth/logout
     * 注销当前会话 Token
     */
    logout(req, res) {
      const authHeader = String(req.headers?.authorization || '');
      const token = authHeader.replace(/^Bearer\s+/i, '').trim();
      if (token) {
        tokensMap.delete(token);
      }
      return res.json({ ok: true, message: '已退出登录' });
    },
  };
}

/**
 * 统一向 Express App 挂载 /api/auth/* 路由
 * @param {import('express').Express} targetApp
 * @param {ReturnType<typeof createAuthRouter>} authRouter
 */
export function mountAuthRoutes(targetApp, authRouter) {
  targetApp.use('/api/auth', (req, res, next) => authRouter.corsGuard(req, res, next));
  targetApp.get('/api/auth/public-key', (req, res) => authRouter.getPublicKey(req, res));
  targetApp.post('/api/auth/login', (req, res) => authRouter.login(req, res));
  targetApp.get('/api/auth/me', (req, res) => authRouter.getMe(req, res));
  targetApp.post('/api/auth/update-profile', (req, res) => authRouter.updateProfile(req, res));
  targetApp.post('/api/auth/logout', (req, res) => authRouter.logout(req, res));
}

/**
 * 根据 UID 查找用户并返回安全序列化对象
 * @param {string} uid
 * @returns {object | null}
 */
export function getUserByUid(uid) {
  if (!uid) return null;
  for (const user of usersByUsername.values()) {
    if (user.uid === uid) {
      return serializeUserSafe(user);
    }
  }
  return null;
}

/**
 * 通过 Webhook Token 常量时间检索对应用户与订阅有效性
 * @param {string} incomingToken
 * @returns {{ matched: boolean, user?: object, isPaid?: boolean, disabled?: boolean }}
 */
export function findUserByWebhookToken(incomingToken) {
  if (!incomingToken || typeof incomingToken !== 'string') {
    return { matched: false };
  }
  const candidate = incomingToken.trim();
  if (!candidate) {
    return { matched: false };
  }

  let matchedUser = null;
  for (const user of usersByUsername.values()) {
    if (user?.webhookToken && timingSafeStringMatch(candidate, user.webhookToken)) {
      matchedUser = user;
    }
  }

  if (!matchedUser) {
    return { matched: false };
  }

  const serialized = serializeUserSafe(matchedUser);
  return {
    matched: true,
    user: serialized,
    isPaid: serialized.isPaid,
    disabled: Boolean(matchedUser.disabled),
  };
}

/**
 * 更新指定用户的订阅状态（由付费核验模块或后台管理端调用）
 * @param {string} uid
 * @param {object} nextSubscription
 * @returns {object | null}
 */
export function updateUserSubscription(uid, nextSubscription) {
  for (const user of usersByUsername.values()) {
    if (user.uid === uid) {
      user.subscription = {
        ...createDefaultSubscription(),
        ...(user.subscription || {}),
        ...(nextSubscription || {}),
      };
      if (!user.webhookToken || user.webhookToken === 'dev-token') {
        user.webhookToken = generateUserWebhookToken();
      }
      return serializeUserSafe(user);
    }
  }
  return null;
}

/**
 * 累加指定用户的 Webhook 响铃次数统计
 * @param {string} uid
 */
export function incrementUserWebhookRingCount(uid) {
  if (!uid) return;
  for (const user of usersByUsername.values()) {
    if (user.uid === uid) {
      user.stats = {
        ...(user.stats || {}),
        totalWebhookRings: (user.stats?.totalWebhookRings || 0) + 1,
      };
      return;
    }
  }
}

/**
 * 校验外部 Webhook Token 是否属于处于有效付费期且未禁用的用户
 * @param {string} token
 * @returns {{ allowed: boolean, statusCode?: number, code?: string, error?: string, user?: object }}
 */
export function resolveWebhookEntitlementByToken(token) {
  if (!token || typeof token !== 'string' || !token.trim()) {
    return {
      allowed: false,
      statusCode: 401,
      code: 'MISSING_TOKEN',
      error: '缺少 Webhook 身份验证 Token',
    };
  }
  const found = findUserByWebhookToken(token);
  if (!found.matched) {
    return {
      allowed: false,
      statusCode: 401,
      code: 'INVALID_TOKEN',
      error: 'Webhook Token 无效或尚未开通',
    };
  }
  if (found.disabled) {
    return {
      allowed: false,
      statusCode: 403,
      code: 'ACCOUNT_DISABLED',
      error: '该账号已被管理员禁用',
    };
  }
  if (!found.isPaid) {
    return {
      allowed: false,
      statusCode: 403,
      code: 'PAYMENT_REQUIRED',
      error: 'Webhook 功能仅限付费会员使用，请先通过 Base 主网 USDC 订阅开通',
      user: found.user,
    };
  }
  return {
    allowed: true,
    user: found.user,
  };
}

/**
 * 供后台管理端查询全部用户列表（按最近登录倒序）
 * @returns {Array<object>}
 */
export function listUsersForAdmin() {
  return Array.from(usersByUsername.values())
    .map((user) => serializeUserSafe(user))
    .sort((a, b) => (b.lastLoginAt || 0) - (a.lastLoginAt || 0));
}

/**
 * 供后台管理端更新用户状态、角色或重置 Webhook Token
 * @param {string} uid
 * @param {{ disabled?: boolean, webhookToken?: string, role?: string, nickname?: string }} updates
 * @returns {object | null}
 */
export function updateUserByAdmin(uid, updates = {}) {
  for (const [username, user] of usersByUsername.entries()) {
    if (user.uid === uid) {
      if (typeof updates.disabled === 'boolean') {
        user.disabled = updates.disabled;
        if (updates.disabled) {
          for (const [token, session] of tokensMap.entries()) {
            if (session.username === username) {
              tokensMap.delete(token);
            }
          }
        }
      }
      if (typeof updates.webhookToken === 'string' && updates.webhookToken.trim()) {
        user.webhookToken = updates.webhookToken.trim().slice(0, 60);
      }
      if (updates.role === 'member' || updates.role === 'operator') {
        user.role = updates.role;
      }
      if (typeof updates.nickname === 'string' && updates.nickname.trim()) {
        user.nickname = updates.nickname.trim().slice(0, 30);
      }
      return serializeUserSafe(user);
    }
  }
  return null;
}
