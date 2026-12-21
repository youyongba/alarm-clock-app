import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validateToken,
  validateWebhookPayload,
  EventDeduplicator,
  parseRawWebhookBody,
  extractWebhookToken,
  stripSensitiveWebhookFields,
  isTradingViewPayload,
  normalizeTradingViewPayload,
  normalizeIncomingWebhook,
} from './webhook-logic.js';

test('validateToken checks token correctly', () => {
  assert.deepEqual(validateToken(undefined, 'dev-token'), {
    valid: false,
    error: '缺少 X-Webhook-Token 请求头',
  });
  assert.deepEqual(validateToken('wrong-token', 'dev-token'), {
    valid: false,
    error: 'X-Webhook-Token 无效或已过期',
  });
  assert.deepEqual(validateToken('dev-token', 'dev-token'), {
    valid: true,
  });
  // Reject non-string / different length tokens safely
  assert.equal(validateToken('', 'dev-token').valid, false);
  assert.equal(validateToken('short', 'very-long-secret-token').valid, false);
  assert.equal(validateToken(['dev-token'], 'dev-token').valid, false);
});

test('validateWebhookPayload validates fields properly', () => {
  // Invalid body
  assert.equal(validateWebhookPayload(null).valid, false);
  assert.equal(validateWebhookPayload([]).valid, false);

  // Missing or invalid eventId
  assert.equal(validateWebhookPayload({ message: 'hello' }).valid, false);
  assert.equal(validateWebhookPayload({ eventId: '', message: 'hello' }).valid, false);

  // Missing or invalid message
  assert.equal(validateWebhookPayload({ eventId: 'evt-1', message: 123 }).valid, false);
  assert.equal(validateWebhookPayload({ eventId: 'evt-1', message: '   ' }).valid, false);

  // Invalid durationMs
  assert.equal(
    validateWebhookPayload({ eventId: 'evt-1', message: 'hello', durationMs: -5 }).valid,
    false
  );

  // Valid payload with defaults
  const valid = validateWebhookPayload({
    eventId: 'evt-100',
    message: '喝水提醒',
  });
  assert.equal(valid.valid, true);
  assert.equal(valid.sanitized.eventId, 'evt-100');
  assert.equal(valid.sanitized.message, '喝水提醒');
  assert.equal(valid.sanitized.durationMs, 5000);
  assert.equal(valid.sanitized.sound, 'ring');
  assert.equal(valid.sanitized.source, 'webhook');
});

test('EventDeduplicator properly detects duplicates and enforces maxSize FIFO eviction', () => {
  const dedup = new EventDeduplicator(3);

  const res1 = dedup.checkAndStore('e1', { message: 'm1' });
  assert.equal(res1.isDuplicate, false);
  assert.equal(dedup.size, 1);

  const res2 = dedup.checkAndStore('e1', { message: 'm1-again' });
  assert.equal(res2.isDuplicate, true);
  assert.equal(dedup.size, 1);

  dedup.checkAndStore('e2', { message: 'm2' });
  dedup.checkAndStore('e3', { message: 'm3' });
  assert.equal(dedup.size, 3);

  dedup.checkAndStore('e4', { message: 'm4' });
  assert.equal(dedup.size, 3);

  const resE1 = dedup.checkAndStore('e1', { message: 'm1-new' });
  assert.equal(resE1.isDuplicate, false);
});

test('parseRawWebhookBody parses JSON objects, JSON text, and plain-text alerts', () => {
  const plain = parseRawWebhookBody('  BINANCE:BTCUSDT Crossing 100000  ');
  assert.deepEqual(plain, {
    valid: true,
    isPlainText: true,
    body: { __rawText: 'BINANCE:BTCUSDT Crossing 100000' },
  });

  const jsonText = parseRawWebhookBody('{"ticker":"BTCUSDT","close":95000}');
  assert.deepEqual(jsonText, {
    valid: true,
    isPlainText: false,
    body: { ticker: 'BTCUSDT', close: 95000 },
  });

  const braceText = parseRawWebhookBody('{BTCUSDT} 触发价格警报');
  assert.equal(braceText.valid, true);
  assert.equal(braceText.isPlainText, true);

  assert.equal(parseRawWebhookBody('   ').valid, false);
  assert.equal(parseRawWebhookBody('[1, 2, 3]').valid, false);
  assert.equal(parseRawWebhookBody(null).valid, false);
});

test('extractWebhookToken respects priority order and rejects query arrays', () => {
  const all = extractWebhookToken({
    headers: { 'x-webhook-token': 'hdr', authorization: 'Bearer brr' },
    parsedBody: { token: 'bdy', secret: 'sec' },
    query: { token: 'qry' },
  });
  assert.deepEqual(all, { token: 'hdr', source: 'header' });

  const bearer = extractWebhookToken({
    headers: { authorization: 'Bearer brr-123' },
    parsedBody: { token: 'bdy' },
    query: { token: 'qry' },
  });
  assert.deepEqual(bearer, { token: 'brr-123', source: 'bearer' });

  const bodyPass = extractWebhookToken({
    parsedBody: { passphrase: 'tv-secret' },
    query: { token: 'qry' },
  });
  assert.deepEqual(bodyPass, { token: 'tv-secret', source: 'body' });

  const query = extractWebhookToken({ query: { token: 'qry-tok' } });
  assert.deepEqual(query, { token: 'qry-tok', source: 'query' });

  const queryArray = extractWebhookToken({ query: { token: ['a', 'b'] } });
  assert.deepEqual(queryArray, { token: undefined, source: null });
});

test('stripSensitiveWebhookFields removes all credential keys', () => {
  const cleaned = stripSensitiveWebhookFields({
    token: '1',
    secret: '2',
    passphrase: '3',
    webhookToken: '4',
    ticker: 'BTCUSDT',
  });
  assert.deepEqual(cleaned, { ticker: 'BTCUSDT' });
});

test('normalizeTradingViewPayload handles JSON strategy alerts, strips secrets, and deduplicates deterministically with timenow', () => {
  const raw = {
    token: 'super-secret-value',
    exchange: 'NASDAQ',
    ticker: 'AAPL',
    interval: '60',
    price: 234.5,
    strategy: {
      order: {
        action: 'buy',
        contracts: '5',
        comment: '均线金叉开多',
      },
    },
    timenow: '2026-12-17T10:00:00Z',
    durationMs: 99999,
    sound: 'focus-end',
  };

  const first = normalizeTradingViewPayload(raw, { now: 1700000000000 });
  const second = normalizeTradingViewPayload(raw, { now: 1700000009999 });

  assert.equal(first.valid, true);
  assert.equal(first.sanitized.source, 'TradingView');
  assert.equal(first.sanitized.durationMs, 30000);
  assert.equal(first.sanitized.sound, 'focus-end');
  assert.match(first.sanitized.eventId, /^tv_[a-f0-9]{16}$/);
  assert.equal(first.sanitized.eventId, second.sanitized.eventId);
  assert.equal(first.sanitized.meta.ticker, 'AAPL');
  assert.equal(first.sanitized.meta.action, 'BUY');
  assert.equal(first.sanitized.meta.price, '234.5');
  assert.ok(first.sanitized.message.includes('NASDAQ:AAPL'));
  assert.ok(first.sanitized.message.includes('均线金叉开多'));
  assert.equal(JSON.stringify(first.sanitized).includes('super-secret-value'), false);
});

test('normalizeTradingViewPayload ignores unreplaced placeholders and generates unique ids without timenow', () => {
  let seq = 0;
  const idFactory = () => `rnd${++seq}`;

  const res1 = normalizeTradingViewPayload(
    {
      ticker: 'BTCUSDT',
      action: '{{strategy.order.action}}',
      message: '突破 96000',
    },
    { now: 1700000000000, idFactory }
  );
  const res2 = normalizeTradingViewPayload(
    {
      __rawText: 'BINANCE:BTCUSDT Crossing 96000',
    },
    { now: 1700000000000, idFactory }
  );

  assert.equal(res1.valid, true);
  assert.equal(res1.sanitized.meta.action, undefined);
  assert.equal(res1.sanitized.message.includes('{{'), false);
  assert.equal(res1.sanitized.eventId, 'tv_1700000000000_rnd1');

  assert.equal(res2.valid, true);
  assert.equal(res2.sanitized.source, 'TradingView');
  assert.equal(res2.sanitized.meta.format, 'text');
  assert.equal(res2.sanitized.eventId, 'tv_1700000000000_rnd2');
});

test('normalizeIncomingWebhook keeps standard route strict and auto-detects TradingView payloads', () => {
  assert.equal(isTradingViewPayload({ ticker: 'ETHUSDT' }), true);
  assert.equal(isTradingViewPayload({ eventId: 'e1', message: 'hi' }), false);

  const strictFail = normalizeIncomingWebhook({
    parsedBody: { message: 'missing eventId' },
    isTradingViewRoute: false,
    isPlainText: false,
  });
  assert.equal(strictFail.valid, false);

  const tvOnRing = normalizeIncomingWebhook({
    parsedBody: { ticker: 'ETHUSDT', close: '3400', timenow: '2026-12-17T11:00:00Z' },
    isTradingViewRoute: false,
    isPlainText: false,
  });
  assert.equal(tvOnRing.valid, true);
  assert.equal(tvOnRing.sanitized.source, 'TradingView');

  const tvRouteSimple = normalizeIncomingWebhook({
    parsedBody: { message: '手动告警' },
    isTradingViewRoute: true,
    isPlainText: false,
  });
  assert.equal(tvRouteSimple.valid, true);
  assert.equal(tvRouteSimple.sanitized.source, 'TradingView');
});
