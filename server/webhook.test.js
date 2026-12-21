import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import http from 'http';
import { mountWebhookRoutes, deduplicator } from './webhook.js';
import { clearWebhookLogs, getWebhookLogs } from './webhook-manager.js';

async function startTestServer(expectedToken = 'tv-unit-secret-999') {
  const broadcasts = [];
  const app = express();
  app.use(express.json({ limit: '64kb' }));
  mountWebhookRoutes(
    app,
    (payload) => {
      broadcasts.push(payload);
      return 2;
    },
    { getExpectedToken: () => expectedToken }
  );

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    broadcasts,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

test('mountWebhookRoutes handles TradingView JSON, plain text, dedup, 401, 400, and strips secrets', async () => {
  deduplicator.clear();
  clearWebhookLogs();

  const SECRET = 'tv-unit-secret-999';
  const srv = await startTestServer(SECRET);

  try {
    // 1. Missing token -> 401
    const unauth = await fetch(`${srv.baseUrl}/webhook/tradingview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ticker: 'BTCUSDT', message: 'no token' }),
    });
    assert.equal(unauth.status, 401);
    assert.equal(srv.broadcasts.length, 0);

    // 2. TradingView JSON with body token (no custom header) -> 200
    const tvJsonBody = {
      token: SECRET,
      exchange: 'BINANCE',
      ticker: 'BTCUSDT',
      interval: '15',
      price: '96500',
      action: 'buy',
      message: '突破阻力位',
      timenow: '2026-12-17T12:00:00Z',
    };
    const jsonRes = await fetch(`${srv.baseUrl}/webhook/tradingview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify(tvJsonBody),
    });
    assert.equal(jsonRes.status, 200);
    const jsonData = await jsonRes.json();
    assert.equal(jsonData.ok, true);
    assert.equal(jsonData.duplicate, false);
    assert.equal(jsonData.clientsNotified, 2);
    assert.equal(jsonData.broadcastData.source, 'TradingView');
    assert.equal(jsonData.broadcastData.meta.ticker, 'BTCUSDT');
    assert.equal(JSON.stringify(jsonData).includes(SECRET), false);
    assert.equal(JSON.stringify(srv.broadcasts[0]).includes(SECRET), false);

    // 3. Same TradingView JSON payload again -> 200 duplicate: true
    const dupRes = await fetch(`${srv.baseUrl}/webhook/tradingview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(tvJsonBody),
    });
    assert.equal(dupRes.status, 200);
    const dupData = await dupRes.json();
    assert.equal(dupData.duplicate, true);
    assert.equal(dupData.eventId, jsonData.eventId);
    assert.equal(srv.broadcasts.length, 1);

    // 4. TradingView plain text with ?token= query -> 200
    const textRes = await fetch(
      `${srv.baseUrl}/webhook/tradingview?token=${encodeURIComponent(SECRET)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        body: 'BINANCE:ETHUSDT Crossing 3500',
      }
    );
    assert.equal(textRes.status, 200);
    const textData = await textRes.json();
    assert.equal(textData.ok, true);
    assert.equal(textData.broadcastData.source, 'TradingView');
    assert.equal(textData.broadcastData.message, 'BINANCE:ETHUSDT Crossing 3500');
    assert.equal(textData.broadcastData.meta.format, 'text');
    assert.equal(srv.broadcasts.length, 2);

    // 5. TradingView plain text also accepted on /webhook/ring
    const ringTextRes = await fetch(
      `${srv.baseUrl}/webhook/ring?token=${encodeURIComponent(SECRET)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain' },
        body: 'NASDAQ:AAPL Crossing 240',
      }
    );
    assert.equal(ringTextRes.status, 200);
    assert.equal(srv.broadcasts.length, 3);

    // 6. Malformed JSON returns clean JSON 400 (no stack trace)
    const badJsonRes = await fetch(
      `${srv.baseUrl}/webhook/tradingview?token=${encodeURIComponent(SECRET)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{"ticker": "BTCUSDT", bad}',
      }
    );
    assert.equal(badJsonRes.status, 400);
    const badJson = await badJsonRes.json();
    assert.ok(badJson.error);
    assert.equal(JSON.stringify(badJson).includes('SyntaxError'), false);

    // 7. Audit logs contain zero secrets
    const logs = getWebhookLogs();
    assert.equal(JSON.stringify(logs).includes(SECRET), false);
    assert.ok(logs.some((l) => l.meta?.ticker === 'BTCUSDT'));
  } finally {
    await srv.close();
    deduplicator.clear();
    clearWebhookLogs();
  }
});

test('mountWebhookRoutes enforces paid-only entitlement via resolveWebhookEntitlement', async () => {
  deduplicator.clear();
  clearWebhookLogs();

  const broadcasts = [];
  let ringIncrementCalls = 0;
  const paidToken = 'tk_paid_user_token_123456';
  const freeToken = 'tk_free_user_token_123456';
  const disabledToken = 'tk_disabled_user_token_12';

  const app = express();
  app.use(express.json({ limit: '64kb' }));
  mountWebhookRoutes(
    app,
    (payload) => {
      broadcasts.push(payload);
      return 1;
    },
    {
      resolveWebhookEntitlement: (token) => {
        if (token === paidToken) {
          return {
            allowed: true,
            user: { uid: 'uid_paid', username: 'alice', isPaid: true, disabled: false },
          };
        }
        if (token === freeToken) {
          return {
            allowed: false,
            statusCode: 403,
            code: 'PAYMENT_REQUIRED',
            error: 'Webhook 功能仅限付费会员使用，请先通过 Base 主网 USDC 开通会员',
            user: { uid: 'uid_free', username: 'bob', isPaid: false, disabled: false },
          };
        }
        if (token === disabledToken) {
          return {
            allowed: false,
            statusCode: 403,
            code: 'ACCOUNT_DISABLED',
            error: '账号已被管理员禁用，Webhook 访问已冻结',
            user: { uid: 'uid_dis', username: 'carol', isPaid: false, disabled: true },
          };
        }
        return { allowed: false, statusCode: 401, code: 'INVALID_TOKEN', error: 'Webhook Token 无效' };
      },
      onBroadcastSuccess: () => {
        ringIncrementCalls += 1;
      },
    }
  );

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Unknown token -> 401
    const unknownRes = await fetch(`${baseUrl}/webhook/ring`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Webhook-Token': 'wrong-token' },
      body: JSON.stringify({ message: 'hi' }),
    });
    assert.equal(unknownRes.status, 401);
    assert.equal(broadcasts.length, 0);

    // 2. Unpaid/free user -> 403 PAYMENT_REQUIRED & recorded in logs
    const freeRes = await fetch(`${baseUrl}/webhook/tradingview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: freeToken, ticker: 'ETHUSDT', message: 'buy' }),
    });
    assert.equal(freeRes.status, 403);
    const freeJson = await freeRes.json();
    assert.equal(freeJson.code, 'PAYMENT_REQUIRED');
    assert.equal(broadcasts.length, 0);
    assert.ok(getWebhookLogs().some((l) => l.status === 'payment_required'));

    // 3. Disabled user -> 403 ACCOUNT_DISABLED
    const disRes = await fetch(`${baseUrl}/webhook/ring`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Webhook-Token': disabledToken },
      body: JSON.stringify({ message: 'hi' }),
    });
    assert.equal(disRes.status, 403);
    const disJson = await disRes.json();
    assert.equal(disJson.code, 'ACCOUNT_DISABLED');

    // 4. Paid user -> 200 OK & increments counter
    const paidRes = await fetch(`${baseUrl}/webhook/ring`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Webhook-Token': paidToken },
      body: JSON.stringify({ eventId: 'paid-evt-1', message: '成交提醒' }),
    });
    assert.equal(paidRes.status, 200);
    const paidJson = await paidRes.json();
    assert.equal(paidJson.ok, true);
    assert.equal(broadcasts.length, 1);
    assert.equal(ringIncrementCalls, 1);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    deduplicator.clear();
    clearWebhookLogs();
  }
});
