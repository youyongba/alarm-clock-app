/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BASE_MAINNET,
  isValidEvmAddress,
  isValidTxHash,
  isValidWalletConnectProjectId,
  buildMobileWalletPaymentLinks,
  parseUsdcToUnits,
  formatUnitsToUsdc,
  encodeErc20TransferCalldata,
  buildEip681UsdcTransferUri,
  extractUsdcTransfersFromReceipt,
  verifyUsdcTransferReceipt,
  createDefaultSubscription,
  isSubscriptionActive,
  computeExtendedExpiry,
  getSubscriptionSummary,
} from './billing-logic.js';

const TREASURY = '0x1111111111111111111111111111111111111111';
const PAYER = '0x2222222222222222222222222222222222222222';

function addressToTopic(addr) {
  return `0x000000000000000000000000${addr.slice(2).toLowerCase()}`;
}

function unitsToWordHex(units) {
  return `0x${BigInt(units).toString(16).padStart(64, '0')}`;
}

test('EVM address, txHash, USDC unit conversion and calldata encoding work accurately', () => {
  assert.equal(isValidEvmAddress(TREASURY), true);
  assert.equal(isValidEvmAddress('0x123'), false);
  assert.equal(isValidTxHash(`0x${'a'.repeat(64)}`), true);
  assert.equal(isValidTxHash(`0x${'a'.repeat(63)}`), false);

  assert.equal(parseUsdcToUnits('5'), '5000000');
  assert.equal(parseUsdcToUnits('12.345678'), '12345678');
  assert.equal(parseUsdcToUnits('0'), null);
  assert.equal(parseUsdcToUnits('1.1234567'), null);
  assert.equal(formatUnitsToUsdc('5000000'), '5');
  assert.equal(formatUnitsToUsdc('12500000'), '12.5');

  const calldata = encodeErc20TransferCalldata(TREASURY, '5000000');
  assert.equal(calldata.startsWith('0xa9059cbb'), true);
  assert.equal(calldata.length, 138);
  assert.ok(calldata.endsWith(BigInt('5000000').toString(16).padStart(64, '0')));

  const uri = buildEip681UsdcTransferUri({ treasuryAddress: TREASURY, amountUnits: '5000000' });
  assert.equal(
    uri,
    `ethereum:${BASE_MAINNET.usdcAddress}@8453/transfer?address=${TREASURY}&uint256=5000000`
  );
});

test('extractUsdcTransfersFromReceipt and verifyUsdcTransferReceipt enforce strict Base USDC checks', () => {
  const validReceipt = {
    status: '0x1',
    blockNumber: '0x100',
    logs: [
      {
        address: BASE_MAINNET.usdcAddress,
        topics: [BASE_MAINNET.transferEventTopic, addressToTopic(PAYER), addressToTopic(TREASURY)],
        data: unitsToWordHex('5000000'),
      },
    ],
  };

  assert.equal(extractUsdcTransfersFromReceipt(validReceipt).length, 1);

  // Pending null receipt
  assert.equal(
    verifyUsdcTransferReceipt({
      receipt: null,
      expectedTo: TREASURY,
      expectedMinAmountUnits: '5000000',
    }).pending,
    true
  );

  // Reverted tx
  assert.equal(
    verifyUsdcTransferReceipt({
      receipt: { ...validReceipt, status: '0x0' },
      currentBlockHex: '0x105',
      expectedTo: TREASURY,
      expectedMinAmountUnits: '5000000',
    }).verified,
    false
  );

  // Insufficient confirmations
  const confFail = verifyUsdcTransferReceipt({
    receipt: validReceipt,
    currentBlockHex: '0x100',
    expectedTo: TREASURY,
    expectedMinAmountUnits: '5000000',
    minConfirmations: 2,
  });
  assert.equal(confFail.verified, false);
  assert.equal(confFail.pending, true);

  // Wrong contract
  const wrongContractReceipt = {
    ...validReceipt,
    logs: [{ ...validReceipt.logs[0], address: '0x3333333333333333333333333333333333333333' }],
  };
  assert.equal(
    verifyUsdcTransferReceipt({
      receipt: wrongContractReceipt,
      currentBlockHex: '0x102',
      expectedTo: TREASURY,
      expectedMinAmountUnits: '5000000',
    }).verified,
    false
  );

  // Wrong recipient
  assert.equal(
    verifyUsdcTransferReceipt({
      receipt: validReceipt,
      currentBlockHex: '0x102',
      expectedTo: '0x4444444444444444444444444444444444444444',
      expectedMinAmountUnits: '5000000',
    }).verified,
    false
  );

  // Underpayment
  assert.equal(
    verifyUsdcTransferReceipt({
      receipt: validReceipt,
      currentBlockHex: '0x102',
      expectedTo: TREASURY,
      expectedMinAmountUnits: '6000000',
    }).verified,
    false
  );

  // Valid Base Mainnet USDC transfer
  const ok = verifyUsdcTransferReceipt({
    receipt: validReceipt,
    currentBlockHex: '0x105',
    expectedTo: TREASURY,
    expectedMinAmountUnits: '5000000',
    expectedFrom: PAYER,
    minConfirmations: 2,
  });
  assert.equal(ok.verified, true);
  assert.equal(ok.amountUsdc, '5');
  assert.equal(ok.from, PAYER.toLowerCase());
  assert.equal(ok.confirmations, 6);
});

test('subscription expiry calculation and summary handle free, active, additive, and expired states', () => {
  const now = 1_700_000_000_000;
  const freeSub = createDefaultSubscription();
  assert.equal(isSubscriptionActive(freeSub, now), false);
  assert.equal(getSubscriptionSummary({ subscription: freeSub }, now).isPaid, false);

  const firstExpiry = computeExtendedExpiry(freeSub, 30, now);
  assert.equal(firstExpiry, now + 30 * 24 * 60 * 60 * 1000);

  const activeSub = {
    ...freeSub,
    planId: 'monthly',
    planName: '月度专业版',
    status: 'active',
    activatedAt: now,
    expiresAt: firstExpiry,
  };
  assert.equal(isSubscriptionActive(activeSub, now + 1000), true);
  assert.equal(getSubscriptionSummary({ subscription: activeSub }, now).remainingDays, 30);

  // Extending while active stacks additively on top of existing expiresAt
  const extendedExpiry = computeExtendedExpiry(activeSub, 90, now + 5 * 24 * 60 * 60 * 1000);
  assert.equal(extendedExpiry, firstExpiry + 90 * 24 * 60 * 60 * 1000);

  // After expiry
  const expiredSummary = getSubscriptionSummary({ subscription: activeSub }, firstExpiry + 1000);
  assert.equal(expiredSummary.isPaid, false);
  assert.equal(expiredSummary.status, 'expired');
});

test('WalletConnect Project ID validation, mobile payment deep-links, and 24h remainingHours work accurately', () => {
  assert.equal(isValidWalletConnectProjectId('a1b2c3d4e5f6g7h8'), true);
  assert.equal(isValidWalletConnectProjectId(''), false);
  assert.equal(isValidWalletConnectProjectId('short'), false);
  assert.equal(isValidWalletConnectProjectId('bad space id!'), false);

  const wcUri = 'wc:00e46b692d01916a@2?relay-protocol=irn&symKey=abcdef';
  const eip681Uri = buildEip681UsdcTransferUri({ treasuryAddress: TREASURY, amountUnits: '1000000' });

  const wcLinks = buildMobileWalletPaymentLinks({ wcUri, eip681Uri });
  assert.equal(wcLinks.length, 4);
  assert.ok(wcLinks.some((item) => item.id === 'metamask-wc' && item.href.includes(encodeURIComponent(wcUri))));
  assert.ok(wcLinks.some((item) => item.id === 'coinbase-wc' && item.href.includes(encodeURIComponent(wcUri))));
  assert.ok(wcLinks.some((item) => item.id === 'trust-wc' && item.href.includes(encodeURIComponent(wcUri))));
  assert.ok(wcLinks.some((item) => item.id === 'okx-wc' && item.href.includes(encodeURIComponent(wcUri))));

  const eipLinks = buildMobileWalletPaymentLinks({ eip681Uri });
  assert.equal(eipLinks.length, 2);
  assert.equal(eipLinks[0].href, eip681Uri);
  assert.ok(eipLinks[1].href.includes('metamask.app.link/send/'));

  const now = 1_700_000_000_000;
  const daySub = {
    ...createDefaultSubscription(),
    planId: 'daily',
    planName: '24小时体验版',
    status: 'active',
    activatedAt: now,
    expiresAt: now + 24 * 60 * 60 * 1000,
  };
  const summary24h = getSubscriptionSummary({ subscription: daySub }, now);
  assert.equal(summary24h.isPaid, true);
  assert.equal(summary24h.remainingDays, 1);
  assert.equal(summary24h.remainingHours, 24);
});

