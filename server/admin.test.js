/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import { createAdminRouter } from './admin.js';
import { createAuthRouter, generateRsaKeyPair } from './auth.js';

function createMockRes() {
  const headers = {};
  return {
    statusCode: 200,
    headers,
    body: null,
    setHeader(name, val) {
      headers[name] = val;
    },
    removeHeader(name) {
      delete headers[name];
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
    end() {
      return this;
    },
  };
}

test('admin setup flow initializes scrypt credential once and locks thereafter', () => {
  const admin = createAdminRouter({ getEnvPasscode: () => '' });

  // 1. Initial status requires setup
  const statusRes1 = createMockRes();
  admin.getAuthStatus({ headers: {} }, statusRes1);
  assert.equal(statusRes1.body.requiresSetup, true);
  assert.equal(statusRes1.body.configured, false);

  // 2. Login before setup returns 409
  const preLoginRes = createMockRes();
  admin.login({ body: { username: 'admin', password: 'password123' } }, preLoginRes);
  assert.equal(preLoginRes.statusCode, 409);

  // 3. Setup with non-admin username fails
  const badUserRes = createMockRes();
  admin.setupAdmin({ body: { username: 'root', password: 'password123' } }, badUserRes);
  assert.equal(badUserRes.statusCode, 400);

  // 4. Setup with valid admin password succeeds and issues Bearer token
  const setupRes = createMockRes();
  admin.setupAdmin({ body: { username: 'admin', password: 'adminPass123' }, ip: '127.0.0.1' }, setupRes);
  assert.equal(setupRes.statusCode, 200);
  assert.equal(setupRes.body.ok, true);
  assert.equal(typeof setupRes.body.token, 'string');

  // 5. Subsequent setup attempt is locked with 409
  const repeatSetupRes = createMockRes();
  admin.setupAdmin({ body: { username: 'admin', password: 'anotherPass123' } }, repeatSetupRes);
  assert.equal(repeatSetupRes.statusCode, 409);

  // 6. Standard login succeeds with claimed password and fails with wrong password
  const wrongLogin = createMockRes();
  admin.login({ body: { username: 'admin', password: 'wrong' } }, wrongLogin);
  assert.equal(wrongLogin.statusCode, 401);

  const okLogin = createMockRes();
  admin.login({ body: { username: 'admin', password: 'adminPass123' }, ip: '127.0.0.1' }, okLogin);
  assert.equal(okLogin.statusCode, 200);
  assert.equal(okLogin.body.admin.username, 'admin');
});

test('requireAdmin enforces Bearer authentication and logout revokes session', () => {
  const admin = createAdminRouter({ getEnvPasscode: () => 'env-secret-pass' });

  // Unauthenticated request returns 401
  const unauthRes = createMockRes();
  let nextCalled = false;
  admin.requireAdmin({ headers: {} }, unauthRes, () => {
    nextCalled = true;
  });
  assert.equal(nextCalled, false);
  assert.equal(unauthRes.statusCode, 401);

  // Login with env passcode
  const loginRes = createMockRes();
  admin.login({ body: { username: 'admin', password: 'env-secret-pass' }, ip: '127.0.0.1' }, loginRes);
  assert.equal(loginRes.statusCode, 200);
  const token = loginRes.body.token;

  // Protected route passes
  const authReq = { headers: { authorization: `Bearer ${token}` } };
  const authRes = createMockRes();
  let passed = false;
  admin.requireAdmin(authReq, authRes, () => {
    passed = true;
  });
  assert.equal(passed, true);

  // Logout revokes token
  const logoutRes = createMockRes();
  admin.logout(authReq, logoutRes);
  assert.equal(logoutRes.statusCode, 200);

  const afterLogoutRes = createMockRes();
  let passedAfterLogout = false;
  admin.requireAdmin(authReq, afterLogoutRes, () => {
    passedAfterLogout = true;
  });
  assert.equal(passedAfterLogout, false);
  assert.equal(afterLogoutRes.statusCode, 401);
});

test('admin user management lists and updates disabled status', () => {
  const keyPair = generateRsaKeyPair();
  const auth = createAuthRouter({ keyPair });
  const encryptedPassword = crypto
    .publicEncrypt(
      { key: keyPair.publicKey, padding: crypto.constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' },
      Buffer.from('adminTestPass123', 'utf8')
    )
    .toString('base64');
  const seedRes = createMockRes();
  auth.login(
    { body: { username: 'qihong_admin_test', encryptedPassword, keyId: keyPair.keyId } },
    seedRes
  );
  assert.equal(seedRes.statusCode, 200);

  const admin = createAdminRouter({ getEnvPasscode: () => 'env-secret-pass' });
  const usersRes = createMockRes();
  admin.getUsers({ query: { q: 'qihong_admin_test', status: 'all' } }, usersRes);
  assert.equal(usersRes.statusCode, 200);
  assert.ok(usersRes.body.users.length >= 1);
  const uid = usersRes.body.users[0].uid;

  const patchRes = createMockRes();
  admin.updateUser({ params: { uid }, body: { disabled: true, regenerateWebhookToken: true } }, patchRes);
  assert.equal(patchRes.statusCode, 200);
  assert.equal(patchRes.body.user.disabled, true);
  assert.ok(patchRes.body.user.webhookToken.startsWith('tk_'));

  // Restore active state so shared test state stays clean
  const restoreRes = createMockRes();
  admin.updateUser({ params: { uid }, body: { disabled: false } }, restoreRes);
  assert.equal(restoreRes.body.user.disabled, false);
});

test('corsGuard blocks untrusted cross-origin requests and avoids wildcard', () => {
  const admin = createAdminRouter({ getEnvPasscode: () => 'env-secret-pass' });

  const evilRes = createMockRes();
  let called = false;
  admin.corsGuard(
    { method: 'GET', headers: { origin: 'https://evil.example.com', host: 'localhost:3000' } },
    evilRes,
    () => {
      called = true;
    }
  );
  assert.equal(called, false);
  assert.equal(evilRes.statusCode, 403);
  assert.equal(evilRes.headers['Access-Control-Allow-Origin'], undefined);

  const sameOriginRes = createMockRes();
  let sameOriginCalled = false;
  admin.corsGuard(
    { method: 'GET', headers: { origin: 'http://localhost:3000', host: 'localhost:3000' } },
    sameOriginRes,
    () => {
      sameOriginCalled = true;
    }
  );
  assert.equal(sameOriginCalled, true);
  assert.equal(sameOriginRes.headers['Access-Control-Allow-Origin'], 'http://localhost:3000');
});

test('admin billing routes manage treasury config, orders, and user paid permissions', () => {
  const keyPair = generateRsaKeyPair();
  const auth = createAuthRouter({ keyPair });
  const encryptedPassword = crypto
    .publicEncrypt(
      { key: keyPair.publicKey, padding: crypto.constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' },
      Buffer.from('adminBilling123', 'utf8')
    )
    .toString('base64');
  const seedRes = createMockRes();
  auth.login(
    { body: { username: `bill_admin_target_${Date.now()}`, encryptedPassword, keyId: keyPair.keyId } },
    seedRes
  );
  assert.equal(seedRes.statusCode, 200);
  const targetUser = seedRes.body.user;

  const admin = createAdminRouter({ getEnvPasscode: () => 'env-secret-pass' });
  const TREASURY = '0x9999999999999999999999999999999999999999';

  const cfgRes = createMockRes();
  admin.updateBillingConfig(
    { body: { treasuryAddress: TREASURY, minConfirmations: 3 } },
    cfgRes
  );
  assert.equal(cfgRes.statusCode, 200);
  assert.equal(cfgRes.body.config.treasuryAddress, TREASURY);
  assert.equal(cfgRes.body.config.minConfirmations, 3);

  const grantRes = createMockRes();
  admin.updateUserSubscription(
    { params: { uid: targetUser.uid }, body: { action: 'grant', days: 15, note: 'Test VIP' } },
    grantRes
  );
  assert.equal(grantRes.statusCode, 200);
  assert.equal(grantRes.body.user.isPaid, true);
  assert.equal(grantRes.body.user.subscriptionSummary.remainingDays, 15);

  const overviewRes = createMockRes();
  admin.getBillingOverview({ query: { status: 'all', q: '' } }, overviewRes);
  assert.equal(overviewRes.statusCode, 200);
  assert.ok(overviewRes.body.stats.paidUsersCount >= 1);

  const revokeRes = createMockRes();
  admin.updateUserSubscription(
    { params: { uid: targetUser.uid }, body: { action: 'revoke' } },
    revokeRes
  );
  assert.equal(revokeRes.statusCode, 200);
  assert.equal(revokeRes.body.user.isPaid, false);
});
