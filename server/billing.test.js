/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import express from 'express';
import http from 'http';
import { BASE_MAINNET } from '../src/utils/billing-logic.js';
import { createAuthRouter, generateRsaKeyPair } from './auth.js';
import { createBillingService, createBillingRouter, mountBillingRoutes } from './billing.js';

const TREASURY = '0x1111111111111111111111111111111111111111';
const PAYER = '0x2222222222222222222222222222222222222222';
const TX_VALID = `0x${'b'.repeat(64)}`;
const TX_PENDING = `0x${'c'.repeat(64)}`;
const TX_UNDERPAID = `0x${'d'.repeat(64)}`;

function topicAddr(addr) {
  return `0x000000000000000000000000${addr.slice(2).toLowerCase()}`;
}

function wordUnits(units) {
  return `0x${BigInt(units).toString(16).padStart(64, '0')}`;
}

function makeMockRes() {
  const headers = {};
  return {
    statusCode: 200,
    headers,
    body: null,
    setHeader(k, v) {
      headers[k] = v;
    },
    removeHeader(k) {
      delete headers[k];
    },
    status(c) {
      this.statusCode = c;
      return this;
    },
    json(p) {
      this.body = p;
      return this;
    },
    end() {
      return this;
    },
  };
}

function registerUserForBillingTest(username) {
  const keyPair = generateRsaKeyPair();
  const auth = createAuthRouter({ keyPair });
  const encryptedPassword = crypto
    .publicEncrypt(
      { key: keyPair.publicKey, padding: crypto.constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' },
      Buffer.from('billingPass123', 'utf8')
    )
    .toString('base64');
  const res = makeMockRes();
  auth.login({ body: { username, encryptedPassword, keyId: keyPair.keyId } }, res);
  assert.equal(res.statusCode, 200);
  return { user: res.body.user, token: res.body.token };
}

test('createBillingService handles treasury config, Base RPC receipt verification, replay protection, and admin overrides', async () => {
  const { user } = registerUserForBillingTest(`bill_user_${Date.now()}`);
  const { user: user2 } = registerUserForBillingTest(`bill_user2_${Date.now()}`);

  const billing = createBillingService({
    treasuryAddress: '',
    minConfirmations: 1,
    rpcCall: async (method, params) => {
      if (method === 'eth_blockNumber') return '0x105';
      if (method === 'eth_getTransactionReceipt') {
        const hash = String(params[0] || '').toLowerCase();
        if (hash === TX_PENDING) return null;
        if (hash === TX_UNDERPAID) {
          return {
            status: '0x1',
            blockNumber: '0x100',
            logs: [
              {
                address: BASE_MAINNET.usdcAddress,
                topics: [BASE_MAINNET.transferEventTopic, topicAddr(PAYER), topicAddr(TREASURY)],
                data: wordUnits('1000000'), // 1 USDC < 5 USDC
              },
            ],
          };
        }
        if (hash === TX_VALID) {
          return {
            status: '0x1',
            blockNumber: '0x100',
            logs: [
              {
                address: BASE_MAINNET.usdcAddress,
                topics: [BASE_MAINNET.transferEventTopic, topicAddr(PAYER), topicAddr(TREASURY)],
                data: wordUnits('5000000'), // 5 USDC
              },
            ],
          };
        }
      }
      return null;
    },
  });

  // 1. Unconfigured treasury rejects order creation
  const noTreasuryRes = billing.createOrderForUser(user, { planId: 'monthly' });
  assert.equal(noTreasuryRes.ok, false);
  assert.equal(noTreasuryRes.status, 400);

  // 2. Configure valid treasury + WalletConnect Project ID
  const cfgRes = billing.updateAdminConfig({
    treasuryAddress: TREASURY,
    minConfirmations: 2,
    walletConnectProjectId: 'wc_test_project_123456',
  });
  assert.equal(cfgRes.ok, true);
  assert.equal(cfgRes.config.configured, true);
  assert.equal(cfgRes.config.walletConnectConfigured, true);
  assert.equal(cfgRes.plans.length, 3);
  assert.deepEqual(
    cfgRes.plans.map((p) => [p.id, p.priceUsdc, p.durationDays]),
    [
      ['daily', '1', 1],
      ['weekly', '5', 7],
      ['monthly', '15', 30],
    ]
  );

  // 3. Create weekly order (5 USDC / 7 days)
  const ordRes = billing.createOrderForUser(user, { planId: 'weekly', payerAddress: PAYER });
  assert.equal(ordRes.ok, true);
  const orderId = ordRes.order.orderId;
  assert.equal(ordRes.order.amountUsdc, '5');
  assert.equal(ordRes.order.amountUnits, '5000000');
  assert.equal(ordRes.order.durationDays, 7);

  // 4. Pending receipt returns 202
  const pendRes = await billing.verifyOrderPayment(user, orderId, { txHash: TX_PENDING });
  assert.equal(pendRes.ok, false);
  assert.equal(pendRes.status, 202);
  assert.equal(pendRes.pending, true);

  // 5. Underpaid receipt returns 400
  const underRes = await billing.verifyOrderPayment(user, orderId, { txHash: TX_UNDERPAID });
  assert.equal(underRes.ok, false);
  assert.equal(underRes.status, 400);

  // 6. Valid receipt activates paid membership
  const validRes = await billing.verifyOrderPayment(user, orderId, { txHash: TX_VALID });
  assert.equal(validRes.ok, true);
  assert.equal(validRes.isPaid, true);
  assert.equal(validRes.order.status, 'paid');

  // 7. Replay attack with same txHash on second user's order returns 409
  const ord2 = billing.createOrderForUser(user2, { planId: 'daily' });
  assert.equal(ord2.ok, true);
  assert.equal(ord2.order.amountUsdc, '1');
  const replayRes = await billing.verifyOrderPayment(user2, ord2.order.orderId, { txHash: TX_VALID });
  assert.equal(replayRes.ok, false);
  assert.equal(replayRes.status, 409);

  // 8. Admin manual mark_paid & grant/revoke works cleanly
  const manualRes = billing.updateOrderAsAdmin(ord2.order.orderId, {
    action: 'mark_paid',
    note: 'Manual verification',
  });
  assert.equal(manualRes.ok, true);
  assert.equal(manualRes.user.isPaid, true);

  const revokeRes = billing.updateUserSubscriptionAsAdmin(user2.uid, { action: 'revoke' });
  assert.equal(revokeRes.ok, true);
  assert.equal(revokeRes.user.isPaid, false);

  const grantRes = billing.updateUserSubscriptionAsAdmin(user2.uid, { action: 'grant', days: 45 });
  assert.equal(grantRes.ok, true);
  assert.equal(grantRes.user.isPaid, true);
  assert.equal(grantRes.user.subscriptionSummary.remainingDays, 45);
});

test('mountBillingRoutes enforces Bearer auth, CORS allowlist, and returns live billing state', async () => {
  const { user, token } = registerUserForBillingTest(`bill_http_${Date.now()}`);
  const billing = createBillingService({ treasuryAddress: TREASURY });
  const router = createBillingRouter(billing);

  const app = express();
  app.use(express.json());
  mountBillingRoutes(app, router);

  const srv = http.createServer(app);
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const { port } = srv.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // Public plans endpoint
    const plansRes = await fetch(`${baseUrl}/api/billing/plans`);
    assert.equal(plansRes.status, 200);
    const plansJson = await plansRes.json();
    assert.equal(plansJson.config.configured, true);
    assert.equal(plansJson.plans.length, 3);
    assert.equal(plansJson.plans[0].priceUsdc, '1');
    assert.equal(plansJson.plans[1].priceUsdc, '5');
    assert.equal(plansJson.plans[2].priceUsdc, '15');

    // Unauthenticated /api/billing/me -> 401
    const unauthMe = await fetch(`${baseUrl}/api/billing/me`);
    assert.equal(unauthMe.status, 401);

    // Untrusted Origin -> 403
    const evilCors = await fetch(`${baseUrl}/api/billing/plans`, {
      headers: { Origin: 'https://evil.example.com' },
    });
    assert.equal(evilCors.status, 403);

    // Authenticated user /api/billing/me -> 200
    const meRes = await fetch(`${baseUrl}/api/billing/me`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(meRes.status, 200);
    const meJson = await meRes.json();
    assert.equal(meJson.isPaid, false);

    // Authenticated user order creation -> 200 (monthly 15 USDC)
    const createRes = await fetch(`${baseUrl}/api/billing/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ planId: 'monthly' }),
    });
    assert.equal(createRes.status, 200);
    const createJson = await createRes.json();
    assert.equal(createJson.order.uid, user.uid);
    assert.equal(createJson.order.amountUsdc, '15');
  } finally {
    await new Promise((r) => srv.close(r));
  }
});
