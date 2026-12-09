import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { decryptReceiptRef, encryptReceiptRef } from '../dist/receipts/receipt-ref.js';

const key = randomBytes(32);
const hash = '0x' + 'c4'.repeat(32);
const binding = { chainId: 5042002, contract: '0x00000000000000000000000000000000000000AA', tokenId: 7n };

test('round trip, and the same hash never encrypts the same way twice', () => {
  const a = encryptReceiptRef(hash, binding, key);
  const b = encryptReceiptRef(hash, binding, key);
  assert.notEqual(a, b);
  assert.ok(!a.includes('c4c4'));
  assert.equal(decryptReceiptRef(a, binding, key), hash);
  assert.equal(decryptReceiptRef(b, { ...binding, contract: binding.contract.toLowerCase() }, key), hash);
});

test('a ref cannot be moved to another receipt, altered, or opened with another key', () => {
  const ref = encryptReceiptRef(hash, binding, key);
  assert.throws(() => decryptReceiptRef(ref, { ...binding, tokenId: 8n }, key));
  assert.throws(() => decryptReceiptRef(ref, binding, randomBytes(32)));
  const raw = Buffer.from(ref.slice(3), 'base64url');
  raw[20] ^= 1;
  assert.throws(() => decryptReceiptRef('v1.' + raw.toString('base64url'), binding, key));
  assert.throws(() => encryptReceiptRef('0x12', binding, key));
});
