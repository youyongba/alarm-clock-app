import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeBaseUrl, buildApiUrl, resolveWsUrl } from './endpoint-logic.js';

test('normalizeBaseUrl trims whitespace and trailing slashes', () => {
  assert.equal(normalizeBaseUrl('http://localhost:3000/'), 'http://localhost:3000');
  assert.equal(normalizeBaseUrl('  https://api.tomato.com///  '), 'https://api.tomato.com');
  assert.equal(normalizeBaseUrl(''), '');
  assert.equal(normalizeBaseUrl(undefined), '');
});

test('buildApiUrl uses relative path for same-origin/proxy and prefixes shared backend base URL when set', () => {
  assert.equal(buildApiUrl('/api/auth/login'), '/api/auth/login');
  assert.equal(buildApiUrl('webhook/ring', ''), '/webhook/ring');
  assert.equal(
    buildApiUrl('/api/auth/login', 'http://localhost:3000/'),
    'http://localhost:3000/api/auth/login'
  );
  assert.equal(
    buildApiUrl('/webhook/ring', 'https://api.example.com'),
    'https://api.example.com/webhook/ring'
  );
});

test('resolveWsUrl prioritizes explicit WS URL, then API base URL, then browser location', () => {
  assert.equal(
    resolveWsUrl({
      envWsUrl: 'wss://ws.tomato.com/ws',
      envApiBaseUrl: 'https://api.tomato.com',
      locationProtocol: 'http:',
      locationHost: 'localhost:3002',
    }),
    'wss://ws.tomato.com/ws'
  );

  assert.equal(
    resolveWsUrl({
      envWsUrl: '',
      envApiBaseUrl: 'http://localhost:3000/',
      locationProtocol: 'http:',
      locationHost: 'localhost:3002',
    }),
    'ws://localhost:3000/ws'
  );

  assert.equal(
    resolveWsUrl({
      envWsUrl: '',
      envApiBaseUrl: 'https://backend.example.com',
      locationProtocol: 'http:',
      locationHost: 'localhost:3002',
    }),
    'wss://backend.example.com/ws'
  );

  assert.equal(
    resolveWsUrl({
      envWsUrl: '',
      envApiBaseUrl: '',
      locationProtocol: 'https:',
      locationHost: 'm.example.com',
    }),
    'wss://m.example.com/ws'
  );

  assert.equal(normalizeBaseUrl('12'), '');
  assert.equal(buildApiUrl('/api/admin/auth/status', '12'), '/api/admin/auth/status');
  assert.equal(
    resolveWsUrl({
      envWsUrl: '12',
      envApiBaseUrl: '12',
      locationProtocol: 'http:',
      locationHost: 'localhost:3000',
    }),
    'ws://localhost:3000/ws'
  );
});
