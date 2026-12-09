import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ARC_TESTNET_DEPLOYMENT, EIP712_TYPES } from '@sidequest/shared';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { createSignerServer } from '../src/server.mjs';
import { allowedTypes, contractAddresses } from '../src/policy.mjs';

// Test-only key, generated in memory for this run. Production signing goes through Circle.
const account = privateKeyToAccount(generatePrivateKey());
const other = privateKeyToAccount(generatePrivateKey());
const TOKEN = 'x'.repeat(40);
const addresses = contractAddresses({});
const now = Math.floor(Date.now() / 1000);

function start(signWith = account) {
  const server = createSignerServer({
    sign: (td) => signWith.signTypedData({ domain: td.domain, types: { [td.primaryType]: td.types[td.primaryType] }, primaryType: td.primaryType, message: td.message }),
    verifierAddress: account.address, token: TOKEN, addresses, allowed: allowedTypes({}), log: () => {},
  });
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r({ server, url: `http://127.0.0.1:${server.address().port}` })));
}
const quote = (over = {}) => ({
  primaryType: 'PayQuote',
  domain: { name: 'SideQuest PaymentVault', version: '1', chainId: 5042002, verifyingContract: ARC_TESTNET_DEPLOYMENT.PaymentVault.address },
  types: { PayQuote: EIP712_TYPES.PayQuote },
  message: { orderRef: `0x${'11'.repeat(32)}`, payer: other.address, amount: '1500000', merchantCommitment: `0x${'22'.repeat(32)}`, feeBps: 30,
    autoReleaseAt: String(now + 86400), expiresAt: String(now + 600), nonce: '123' },
  ...over,
});
const post = (url, typedData, token = TOKEN) =>
  fetch(`${url}/sign`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ typedData }) });

test('signs a valid PayQuote and the signature recovers to the verifier', async () => {
  const { server, url } = await start();
  try {
    const res = await post(url, quote());
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.signer, account.address);
  } finally { server.close(); }
});

test('refuses: bad token, wrong contract, wrong chain, long lifetime, disallowed type, extra field', async () => {
  const { server, url } = await start();
  try {
    assert.equal((await post(url, quote(), 'y'.repeat(40))).status, 401);
    const q = quote();
    assert.equal((await post(url, { ...q, domain: { ...q.domain, verifyingContract: ARC_TESTNET_DEPLOYMENT.DepositEscrow.address } })).status, 422);
    assert.equal((await post(url, { ...q, domain: { ...q.domain, chainId: 1 } })).status, 422);
    assert.equal((await post(url, { ...q, message: { ...q.message, expiresAt: String(now + 7200) } })).status, 422);
    assert.equal((await post(url, { ...q, message: { ...q.message, expiresAt: String(now - 1) } })).status, 422);
    assert.equal((await post(url, { ...q, primaryType: 'JoinPermit' })).status, 422);
    assert.equal((await post(url, { ...q, message: { ...q.message, extra: '1' } })).status, 422);
    assert.equal((await post(url, { ...q, message: { ...q.message, feeBps: 500 } })).status, 422);
  } finally { server.close(); }
});

test('refuses to return a signature from the wrong key', async () => {
  const { server, url } = await start(other);
  try { assert.equal((await post(url, quote())).status, 502); } finally { server.close(); }
});
