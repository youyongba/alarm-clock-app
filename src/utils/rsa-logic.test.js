/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import { encryptPasswordWithRsa, pemToSpkiBytes } from './rsa-logic.js';

const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});

test('pemToSpkiBytes parses valid SPKI PEM and rejects malformed input', () => {
  const bytes = pemToSpkiBytes(publicKey);
  assert.ok(bytes instanceof Uint8Array);
  assert.ok(bytes.length > 200);

  assert.throws(() => pemToSpkiBytes(''), /无效/);
  assert.throws(() => pemToSpkiBytes('-----BEGIN PUBLIC KEY-----@@@-----END PUBLIC KEY-----'), /格式不正确/);
});

test('encryptPasswordWithRsa produces RSA-OAEP-256 ciphertext decryptable by Node private key', async () => {
  const samples = ['pass1234', 'P@ssw0rd!#2026', '中文密码测试123'];

  for (const plain of samples) {
    const cipher1 = await encryptPasswordWithRsa(plain, publicKey);
    const cipher2 = await encryptPasswordWithRsa(plain, publicKey);

    assert.equal(typeof cipher1, 'string');
    assert.notEqual(cipher1, plain);
    // RSA-OAEP uses randomized padding so repeated encryptions differ
    assert.notEqual(cipher1, cipher2);

    const decrypted = crypto
      .privateDecrypt(
        {
          key: privateKey,
          padding: crypto.constants.RSA_PKCS1_OAEP_PADDING,
          oaepHash: 'sha256',
        },
        Buffer.from(cipher1, 'base64')
      )
      .toString('utf8');
    assert.equal(decrypted, plain);
  }
});

test('encryptPasswordWithRsa rejects empty password, oversized payload, and missing SubtleCrypto', async () => {
  await assert.rejects(() => encryptPasswordWithRsa('', publicKey), /不能为空/);
  await assert.rejects(() => encryptPasswordWithRsa('密'.repeat(50), publicKey), /过长/);
  await assert.rejects(() => encryptPasswordWithRsa('pass1234', publicKey, null), /HTTPS/);
});
