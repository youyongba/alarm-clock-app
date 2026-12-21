/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validateAdminSetupForm,
  validateAdminLoginForm,
  filterAdminUsers,
  filterAdminLogs,
  filterAdminOrders,
  formatDurationSeconds,
} from './admin-logic.js';

test('validateAdminSetupForm checks password bounds and confirmation match', () => {
  assert.equal(validateAdminSetupForm({ password: '', confirmPassword: '' }).valid, false);
  assert.equal(validateAdminSetupForm({ password: '123', confirmPassword: '123' }).valid, false);
  assert.equal(validateAdminSetupForm({ password: 'secret123', confirmPassword: 'mismatch' }).valid, false);
  assert.equal(validateAdminSetupForm({ password: 'secret123', confirmPassword: 'secret123' }).valid, true);
});

test('validateAdminLoginForm enforces admin username and non-empty password', () => {
  assert.equal(validateAdminLoginForm({ username: 'guest', password: '123456' }).valid, false);
  assert.equal(validateAdminLoginForm({ username: 'admin', password: '' }).valid, false);
  assert.equal(validateAdminLoginForm({ username: ' ADMIN ', password: 'secret123' }).valid, true);
});

test('filterAdminUsers filters by search query, disabled state, and paid membership', () => {
  const sample = [
    { uid: 'u1', email: 'qihong1222@gmail.com', nickname: '番茄主理人', disabled: false, isPaid: true },
    { uid: 'u2', email: 'ops@example.com', nickname: '运维号', disabled: true, isPaid: false },
  ];

  assert.equal(filterAdminUsers(sample, { status: 'active' }).length, 1);
  assert.equal(filterAdminUsers(sample, { status: 'disabled' }).length, 1);
  assert.equal(filterAdminUsers(sample, { status: 'paid' })[0].uid, 'u1');
  assert.equal(filterAdminUsers(sample, { status: 'free' })[0].uid, 'u2');
  assert.equal(filterAdminUsers(sample, { query: 'qihong' })[0].uid, 'u1');
  assert.equal(filterAdminUsers(sample, { query: '运维' })[0].uid, 'u2');
});

test('filterAdminLogs filters by delivery status including payment_required and query keyword', () => {
  const logs = [
    { eventId: 'evt-1', source: 'GitHub', message: 'Deploy done', status: 'broadcasted' },
    { eventId: 'evt-2', source: 'CI', message: 'Duplicate retry', status: 'deduplicated' },
    { eventId: 'evt-3', source: 'TradingView', message: 'Paid needed', status: 'payment_required' },
  ];

  assert.equal(filterAdminLogs(logs, { status: 'broadcasted' }).length, 1);
  assert.equal(filterAdminLogs(logs, { status: 'deduplicated' }).length, 1);
  assert.equal(filterAdminLogs(logs, { status: 'payment_required' }).length, 1);
  assert.equal(filterAdminLogs(logs, { query: 'github' }).length, 1);
});

test('filterAdminOrders filters Base USDC orders by status and keyword', () => {
  const orders = [
    { orderId: 'ord_1', username: 'alice', planName: '月度专业版', status: 'pending', txHash: '0xabc' },
    { orderId: 'ord_2', username: 'bob', planName: '年度旗舰版', status: 'paid', txHash: '0xdef' },
  ];

  assert.equal(filterAdminOrders(orders, { status: 'pending' }).length, 1);
  assert.equal(filterAdminOrders(orders, { status: 'paid' }).length, 1);
  assert.equal(filterAdminOrders(orders, { query: '0xdef' })[0].orderId, 'ord_2');
  assert.equal(filterAdminOrders(orders, { query: 'alice' })[0].orderId, 'ord_1');
});

test('formatDurationSeconds renders readable tabular units', () => {
  assert.equal(formatDurationSeconds(42), '42s');
  assert.equal(formatDurationSeconds(125), '2m 5s');
  assert.equal(formatDurationSeconds(3725), '1h 2m');
});
