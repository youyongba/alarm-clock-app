/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import { createAuthRouter, generateRsaKeyPair, updateUserByAdmin } from './auth.js';

function mockRes() {
  const headers = {};
  return {
    statusCode: 200,
    headers,
    body: null,
    setHeader(name, value) {
      headers[name] = value;
    },
    removeHeader(name) {
      delete headers[name];
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(data) {
      this.body = data;
      return this;
    },
    end() {
      return this;
    },
  };
}

function encryptForTest(password, publicKey) {
  return crypto
    .publicEncrypt(
      {
        key: publicKey,
        padding: crypto.constants.RSA_PKCS1_OAEP_PADDING,
        oaepHash: 'sha256',
      },
      Buffer.from(password, 'utf8')
    )
    .toString('base64');
}

test('createAuthRouter exposes only RSA login and session handlers (no register/code/reset)', () => {
  const auth = createAuthRouter();
  assert.equal(typeof auth.getPublicKey, 'function');
  assert.equal(typeof auth.login, 'function');
  assert.equal(typeof auth.getMe, 'function');
  assert.equal(typeof auth.updateProfile, 'function');
  assert.equal(typeof auth.logout, 'function');

  assert.equal(auth.register, undefined);
  assert.equal(auth.sendCode, undefined);
  assert.equal(auth.loginWithCode, undefined);
  assert.equal(auth.forgotPassword, undefined);
  assert.equal(auth.resetPassword, undefined);
});

test('getPublicKey returns SPKI PEM, keyId, and no-store header', () => {
  const keyPair = generateRsaKeyPair();
  const auth = createAuthRouter({ keyPair });
  const res = mockRes();
  auth.getPublicKey({}, res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.ok, true);
  assert.equal(res.body.algorithm, 'RSA-OAEP-256');
  assert.equal(res.body.keyId, keyPair.keyId);
  assert.match(res.body.publicKey, /BEGIN PUBLIC KEY/);
  assert.equal(res.headers['Cache-Control'], 'no-store');
});

test('login rejects plaintext passwords, expired keyId, and invalid ciphertext', () => {
  const keyPair = generateRsaKeyPair();
  const otherPair = generateRsaKeyPair();
  const auth = createAuthRouter({ keyPair });

  // Plaintext password rejected
  const plainRes = mockRes();
  auth.login({ body: { username: 'alice_plain', password: 'secret123' } }, plainRes);
  assert.equal(plainRes.statusCode, 400);
  assert.equal(plainRes.body.code, 'ENCRYPTION_REQUIRED');

  // Mismatched keyId rejected with PUBLIC_KEY_EXPIRED
  const expiredRes = mockRes();
  auth.login(
    {
      body: {
        username: 'alice_plain',
        encryptedPassword: encryptForTest('secret123', keyPair.publicKey),
        keyId: 'stale-key-id',
      },
    },
    expiredRes
  );
  assert.equal(expiredRes.statusCode, 400);
  assert.equal(expiredRes.body.code, 'PUBLIC_KEY_EXPIRED');

  // Encrypted with wrong key rejected with DECRYPT_FAILED
  const wrongKeyRes = mockRes();
  auth.login(
    {
      body: {
        username: 'alice_plain',
        encryptedPassword: encryptForTest('secret123', otherPair.publicKey),
        keyId: keyPair.keyId,
      },
    },
    wrongKeyRes
  );
  assert.equal(wrongKeyRes.statusCode, 400);
  assert.equal(wrongKeyRes.body.code, 'DECRYPT_FAILED');
});

test('first login auto-registers new username and subsequent login verifies password', () => {
  const keyPair = generateRsaKeyPair();
  const auth = createAuthRouter({ keyPair });
  const uniqueUser = `AutoReg_${Date.now()}`;

  // 1. First login auto-registers
  const firstRes = mockRes();
  auth.login(
    {
      body: {
        username: uniqueUser,
        encryptedPassword: encryptForTest('myPass123!', keyPair.publicKey),
        keyId: keyPair.keyId,
      },
    },
    firstRes
  );
  assert.equal(firstRes.statusCode, 200);
  assert.equal(firstRes.body.ok, true);
  assert.equal(firstRes.body.isNewUser, true);
  assert.equal(firstRes.body.user.username, uniqueUser.toLowerCase());
  assert.equal(firstRes.body.user.nickname, uniqueUser);
  assert.equal(typeof firstRes.body.token, 'string');
  const token = firstRes.body.token;
  const uid = firstRes.body.user.uid;

  // 2. Second login with wrong password returns 401
  const wrongRes = mockRes();
  auth.login(
    {
      body: {
        username: uniqueUser.toLowerCase(),
        encryptedPassword: encryptForTest('wrongPass999', keyPair.publicKey),
        keyId: keyPair.keyId,
      },
    },
    wrongRes
  );
  assert.equal(wrongRes.statusCode, 401);
  assert.equal(wrongRes.body.ok, false);

  // 3. Second login with correct password returns isNewUser: false
  const okRes = mockRes();
  auth.login(
    {
      body: {
        username: uniqueUser.toLowerCase(),
        encryptedPassword: encryptForTest('myPass123!', keyPair.publicKey),
        keyId: keyPair.keyId,
      },
    },
    okRes
  );
  assert.equal(okRes.statusCode, 200);
  assert.equal(okRes.body.ok, true);
  assert.equal(okRes.body.isNewUser, false);
  assert.equal(okRes.body.user.uid, uid);

  // 4. getMe works with Bearer token
  const meRes = mockRes();
  auth.getMe({ headers: { authorization: `Bearer ${token}` } }, meRes);
  assert.equal(meRes.statusCode, 200);
  assert.equal(meRes.body.user.uid, uid);

  // 5. updateProfile allowlists settings/stats and ignores unknown keys
  const updateRes = mockRes();
  auth.updateProfile(
    {
      headers: { authorization: `Bearer ${token}` },
      body: {
        nickname: 'UpdatedName',
        settings: { soundType: 'focus-end', evilKey: 'nope' },
        stats: { totalCompletedPomodoros: 3, hacked: 999 },
      },
    },
    updateRes
  );
  assert.equal(updateRes.statusCode, 200);
  assert.equal(updateRes.body.user.nickname, 'UpdatedName');
  assert.equal(updateRes.body.user.settings.soundType, 'focus-end');
  assert.equal(updateRes.body.user.settings.evilKey, undefined);
  assert.equal(updateRes.body.user.stats.totalCompletedPomodoros, 3);
  assert.equal(updateRes.body.user.stats.hacked, undefined);

  // 6. Disabling user blocks login and revokes session
  updateUserByAdmin(uid, { disabled: true });
  const disabledLogin = mockRes();
  auth.login(
    {
      body: {
        username: uniqueUser,
        encryptedPassword: encryptForTest('myPass123!', keyPair.publicKey),
        keyId: keyPair.keyId,
      },
    },
    disabledLogin
  );
  assert.equal(disabledLogin.statusCode, 403);

  const disabledMe = mockRes();
  auth.getMe({ headers: { authorization: `Bearer ${token}` } }, disabledMe);
  assert.equal(disabledMe.statusCode, 401);

  // 7. Re-enable and verify logout revokes token
  updateUserByAdmin(uid, { disabled: false });
  const reloginRes = mockRes();
  auth.login(
    {
      body: {
        username: uniqueUser,
        encryptedPassword: encryptForTest('myPass123!', keyPair.publicKey),
        keyId: keyPair.keyId,
      },
    },
    reloginRes
  );
  const logoutRes = mockRes();
  auth.logout({ headers: { authorization: `Bearer ${reloginRes.body.token}` } }, logoutRes);
  assert.equal(logoutRes.statusCode, 200);

  const afterLogoutMe = mockRes();
  auth.getMe({ headers: { authorization: `Bearer ${reloginRes.body.token}` } }, afterLogoutMe);
  assert.equal(afterLogoutMe.statusCode, 401);
});

test('corsGuard blocks untrusted cross-origin requests and permits same-origin and localhost', () => {
  const auth = createAuthRouter();

  const evilRes = mockRes();
  let evilCalled = false;
  auth.corsGuard(
    { method: 'POST', headers: { origin: 'https://evil.example.com', host: 'localhost:3000' } },
    evilRes,
    () => {
      evilCalled = true;
    }
  );
  assert.equal(evilCalled, false);
  assert.equal(evilRes.statusCode, 403);
  assert.equal(evilRes.headers['Access-Control-Allow-Origin'], undefined);

  const mobileLocalRes = mockRes();
  let mobileCalled = false;
  auth.corsGuard(
    { method: 'POST', headers: { origin: 'http://localhost:3002', host: 'localhost:3000' } },
    mobileLocalRes,
    () => {
      mobileCalled = true;
    }
  );
  assert.equal(mobileCalled, true);
  assert.equal(mobileLocalRes.headers['Access-Control-Allow-Origin'], 'http://localhost:3002');
});
