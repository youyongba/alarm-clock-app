/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * 客户端 RSA-OAEP (SHA-256) 加密工具（基于标准 Web Crypto API）
 * 同时兼容现代浏览器与 Node.js 19+ 运行环境
 */

import { MAX_PASSWORD_BYTES } from './auth-logic.js';

/**
 * 将 Base64 字符串解码为 Uint8Array
 * @param {string} base64
 * @returns {Uint8Array}
 */
function base64ToBytes(base64) {
  if (typeof globalThis.atob === 'function') {
    const binary = globalThis.atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(base64, 'base64'));
  }
  throw new Error('当前环境不支持 Base64 解码');
}

/**
 * 将 ArrayBuffer / Uint8Array 编码为 Base64 字符串
 * @param {ArrayBuffer | Uint8Array} input
 * @returns {string}
 */
function bytesToBase64(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (typeof globalThis.btoa === 'function') {
    let binary = '';
    for (let i = 0; i < bytes.length; i += 1) {
      binary += String.fromCharCode(bytes[i]);
    }
    return globalThis.btoa(binary);
  }
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  throw new Error('当前环境不支持 Base64 编码');
}

/**
 * 提取 SPKI PEM 公钥中的 DER 二进制字节
 * @param {string} pem
 * @returns {Uint8Array}
 */
export function pemToSpkiBytes(pem) {
  if (!pem || typeof pem !== 'string') {
    throw new Error('无效的 RSA 公钥');
  }
  const normalized = pem
    .replace(/-----BEGIN PUBLIC KEY-----/g, '')
    .replace(/-----END PUBLIC KEY-----/g, '')
    .replace(/\s+/g, '');

  if (!normalized || !/^[A-Za-z0-9+/=]+$/.test(normalized)) {
    throw new Error('RSA 公钥格式不正确');
  }
  return base64ToBytes(normalized);
}

/**
 * 使用服务端下发的 RSA SPKI 公钥对密码执行 RSA-OAEP-256 加密，返回 Base64 密文
 * @param {string} plaintext
 * @param {string} publicKeyPem
 * @param {SubtleCrypto} [subtleCrypto]
 * @returns {Promise<string>}
 */
export async function encryptPasswordWithRsa(
  plaintext,
  publicKeyPem,
  subtleCrypto = globalThis.crypto?.subtle
) {
  if (!plaintext || typeof plaintext !== 'string') {
    throw new Error('待加密的密码不能为空');
  }
  if (!subtleCrypto) {
    throw new Error('当前环境不支持加密组件，请通过 HTTPS 或 localhost 访问');
  }

  const encoded = new TextEncoder().encode(plaintext);
  if (encoded.length > MAX_PASSWORD_BYTES) {
    throw new Error('密码内容过长，无法完成加密');
  }

  const spkiBytes = pemToSpkiBytes(publicKeyPem);
  const cryptoKey = await subtleCrypto.importKey(
    'spki',
    spkiBytes,
    { name: 'RSA-OAEP', hash: 'SHA-256' },
    false,
    ['encrypt']
  );

  const encryptedBuffer = await subtleCrypto.encrypt(
    { name: 'RSA-OAEP' },
    cryptoKey,
    encoded
  );

  return bytesToBase64(encryptedBuffer);
}
