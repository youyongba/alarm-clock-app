import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTradingViewWebhookUrl,
  isLocalOrInsecureWebhookUrl,
  buildTradingViewJsonTemplate,
  buildTradingViewTextTemplate,
  resolveActiveWebhookToken,
  formatTradingViewMetaLine,
  createTradingViewPresets,
} from './tradingview-logic.js';

test('buildTradingViewWebhookUrl formats body and encoded query URLs', () => {
  assert.equal(
    buildTradingViewWebhookUrl('https://example.com/', { token: 'abc+123', authMode: 'body' }),
    'https://example.com/webhook/tradingview'
  );
  assert.equal(
    buildTradingViewWebhookUrl('https://example.com/', { token: 'abc+123', authMode: 'query' }),
    'https://example.com/webhook/tradingview?token=abc%2B123'
  );
});

test('isLocalOrInsecureWebhookUrl flags http and localhost origins', () => {
  assert.equal(isLocalOrInsecureWebhookUrl('http://localhost:3000'), true);
  assert.equal(isLocalOrInsecureWebhookUrl('http://example.com'), true);
  assert.equal(isLocalOrInsecureWebhookUrl('https://127.0.0.1:3000'), true);
  assert.equal(isLocalOrInsecureWebhookUrl('https://alerts.example.com'), false);
});

test('buildTradingViewJsonTemplate produces valid JSON with placeholders and optional token', () => {
  const indicator = JSON.parse(
    buildTradingViewJsonTemplate({ token: 'tok-1', includeToken: true, templateType: 'indicator' })
  );
  assert.equal(indicator.token, 'tok-1');
  assert.equal(indicator.ticker, '{{ticker}}');
  assert.equal(indicator.timenow, '{{timenow}}');

  const strategy = JSON.parse(
    buildTradingViewJsonTemplate({ token: 'tok-1', includeToken: false, templateType: 'strategy' })
  );
  assert.equal(strategy.token, undefined);
  assert.equal(strategy.action, '{{strategy.order.action}}');

  const textTpl = buildTradingViewTextTemplate();
  assert.ok(textTpl.includes('{{ticker}}'));
  assert.ok(textTpl.includes('{{close}}'));
});

test('resolveActiveWebhookToken prefers serverToken over userToken and fallback', () => {
  assert.equal(resolveActiveWebhookToken({ serverToken: 'srv', userToken: 'usr' }), 'srv');
  assert.equal(resolveActiveWebhookToken({ serverToken: '', userToken: 'usr' }), 'usr');
  assert.equal(resolveActiveWebhookToken({ serverToken: '', userToken: '' }), 'dev-token');
});

test('formatTradingViewMetaLine and presets work cleanly', () => {
  assert.equal(
    formatTradingViewMetaLine({
      exchange: 'BINANCE',
      ticker: 'BTCUSDT',
      interval: '15',
      action: 'buy',
      price: '96420.5',
    }),
    'BINANCE:BTCUSDT · 15 · BUY · @ 96420.5'
  );
  assert.equal(formatTradingViewMetaLine({ provider: 'tradingview', format: 'text' }), '');
  assert.equal(formatTradingViewMetaLine(null), '');

  const presets = createTradingViewPresets(1700000000000);
  assert.ok(presets.json.length >= 3);
  assert.ok(presets.text.length >= 2);
  for (const item of presets.json) {
    const parsed = JSON.parse(item.payload);
    assert.ok(parsed.ticker);
    assert.equal(parsed.timenow, '2023-11-14T22:13:20.000Z');
  }
});
