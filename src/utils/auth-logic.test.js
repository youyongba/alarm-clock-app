/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeUsername,
  validateUsername,
  validatePassword,
  validateLoginForm,
  createDefaultUser,
} from './auth-logic.js';

test('normalizeUsername trims and lowercases input safely', () => {
  assert.equal(normalizeUsername('  Alice_01  '), 'alice_01');
  assert.equal(normalizeUsername('User@Example.COM'), 'user@example.com');
  assert.equal(normalizeUsername(null), '');
});

test('validateUsername accepts standard usernames, Chinese names, and emails while rejecting invalid values', () => {
  assert.equal(validateUsername('alice').valid, true);
  assert.equal(validateUsername('tom_01-dev').valid, true);
  assert.equal(validateUsername('user.name+tag@sub.domain.org').valid, true);
  assert.equal(validateUsername('小明').valid, true);

  assert.equal(validateUsername('').valid, false);
  assert.equal(validateUsername('   ').valid, false);
  assert.equal(validateUsername('a').valid, false);
  assert.equal(validateUsername('has space').valid, false);
  assert.equal(validateUsername('bad/name').valid, false);
  assert.equal(validateUsername('a'.repeat(65)).valid, false);
  assert.equal(validateUsername(null).valid, false);
});

test('validatePassword enforces length and UTF-8 byte bounds', () => {
  assert.equal(validatePassword('123456').valid, true);
  assert.equal(validatePassword('StrongPassword!123').valid, true);

  const tooShort = validatePassword('12345');
  assert.equal(tooShort.valid, false);
  assert.match(tooShort.message, /不能少于 6 位/);

  const tooLongChars = validatePassword('x'.repeat(65));
  assert.equal(tooLongChars.valid, false);
  assert.match(tooLongChars.message, /不能超过 64 位/);

  // 50 CJK chars = 150 UTF-8 bytes > 128-byte RSA payload bound
  const tooLongBytes = validatePassword('密'.repeat(50));
  assert.equal(tooLongBytes.valid, false);
  assert.match(tooLongBytes.message, /128 字节/);

  assert.equal(validatePassword('').valid, false);
});

test('validateLoginForm checks both username and password', () => {
  assert.equal(validateLoginForm({ username: 'alice', password: 'secret123' }).valid, true);
  assert.equal(validateLoginForm({ username: '', password: 'secret123' }).valid, false);
  assert.equal(validateLoginForm({ username: 'alice', password: '123' }).valid, false);
});

test('createDefaultUser creates consistent user object for both username and email', () => {
  const byUsername = createDefaultUser({ username: 'AliceDev' });
  assert.equal(byUsername.username, 'alicedev');
  assert.equal(byUsername.email, 'alicedev');
  assert.equal(byUsername.nickname, 'AliceDev');
  assert.equal(typeof byUsername.uid, 'string');
  assert.equal(byUsername.webhookToken, 'dev-token');

  const byEmail = createDefaultUser({ username: 'test@domain.com' });
  assert.equal(byEmail.username, 'test@domain.com');
  assert.equal(byEmail.nickname, 'test');
  assert.equal(byEmail.stats.totalCompletedPomodoros, 0);
});
