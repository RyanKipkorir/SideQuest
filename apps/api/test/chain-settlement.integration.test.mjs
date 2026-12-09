import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { after, before, describe, test } from 'node:test';
import { ARC_TESTNET_DEPLOYMENT } from '@sidequest/shared';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { createSignerServer } from '../../verifier-signer/src/server.mjs';
import { allowedTypes, contractAddresses } from '../../verifier-signer/src/policy.mjs';
import { skip, startHarness } from './harness.mjs';

const require = createRequire(import.meta.url);
const { OrdersService } = require('../dist/orders/orders.service.js');

const ALWAYS_OPEN = Object.fromEntries(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((d) => [d, [['00:00', '00:00']]]));
const key = () => `test-${randomUUID()}`;
const order = (who, body) => who.call('/v1/orders', { method: 'POST', body, headers: { 'idempotency-key': key() } });
const tx = () => `0x${randomBytes(32).toString('hex')}`;

async function business(h, owner, name) {
  const m = await owner.call('/v1/merchant', { method: 'POST', body: { name, phone: '+254 700 000 444' } });
  const ch = await owner.call('/v1/merchant/payout-wallet/challenge', { method: 'POST', body: { address: owner.wallet.address } });
  await owner.call('/v1/merchant/payout-wallet', { method: 'POST', body: { challengeId: ch.body.challengeId, signature: await owner.wallet.signMessage({ message: ch.body.message }) } });
  const loc = await owner.call('/v1/merchant/locations', { method: 'POST', body: { name: 'Main', address: 'Test Rd', latitude: -1.3, longitude: 36.8, openingHours: ALWAYS_OPEN } });
  const food = await owner.call('/v1/merchant/listings', { method: 'POST', body: { locationId: loc.body.id, type: 'food', name: 'Mandazi', priceMinor: '2000000', currency: 'USDC' } });
  const stay = await owner.call('/v1/merchant/listings', {
    method: 'POST',
    body: { locationId: loc.body.id, type: 'stay', name: 'Cabin', priceMinor: '20000000', currency: 'USDC', depositMinor: '10000000', freeCancelHours: 24, lateRefundPct: 50, damageCapPct: 50 },
  });
  await h.db.query(`UPDATE merchants SET status = 'approved', registration_paid_at = now() WHERE id = $1`, [m.body.merchant.id]);
  return { merchantId: m.body.merchant.id, food: food.body, stay: stay.body };
}

describe('chain settlement (contract events applied to orders)', { skip }, () => {
  let h, owner, buyer, biz;
  const svc = new OrdersService(null, null);
  const apply = (ev) => svc.applyChainEvent(h.db, { contract: ARC_TESTNET_DEPLOYMENT.PaymentVault.address, txHash: tx(), logIndex: 0, blockNumber: 1n, blockTime: new Date(), ...ev });

  before(async () => {
    if (skip) return;
    h = await startHarness({ RECEIPT_REF_KEY: randomBytes(32).toString('hex') });
    owner = h.player();
    buyer = h.player();
    biz = await business(h, owner, 'Chain Kiosk');
  });
  after(async () => {
    if (!skip) await h.stop();
  });

  test('chain config is public and says SIMULATED when no contracts are set', async () => {
    const res = await buyer.call('/v1/chain/config', { auth: false });
    assert.equal(res.status, 200);
    assert.equal(res.body.chainId, 5042002);
    assert.equal(res.body.purchases, 'simulated');
    assert.equal(res.body.contracts.paymentVault, null);
  });

  test('purchase: completing an on-chain order waits for PaymentReleased before the ledger says released', async () => {
    const o = await order(buyer, { listingId: biz.food.id });
    await buyer.call(`/v1/orders/${o.body.id}/simulate-payment`, { method: 'POST' });
    // Treat it as paid into the vault on chain.
    await h.db.query(`UPDATE orders SET payment_mode = 'chain', chain_state = 'held', contract_address = $2 WHERE id = $1`, [o.body.id, ARC_TESTNET_DEPLOYMENT.PaymentVault.address.toLowerCase()]);
    await h.db.query(`UPDATE order_payments SET tx_hash = $2, log_index = 0, simulated = false WHERE order_id = $1`, [o.body.id, tx()]);
    for (const action of ['accept', 'ready', 'complete']) {
      assert.equal((await owner.call(`/v1/merchant/orders/${o.body.id}/actions`, { method: 'POST', body: { action } })).status, 200, action);
    }
    let { rows } = await h.db.query(`SELECT status FROM merchant_transactions WHERE order_id = $1`, [o.body.id]);
    assert.equal(rows[0].status, 'held');

    // No signer configured: the attestation cannot be made, and a customer cannot ask for a release.
    assert.equal((await owner.call(`/v1/merchant/orders/${o.body.id}/release-attestation`, { method: 'POST' })).status, 503);
    assert.equal((await buyer.call(`/v1/orders/${o.body.id}/refund-attestation`, { method: 'POST' })).status, 409);

    const paymentId = (await h.db.query(`SELECT payment_id FROM orders WHERE id = $1`, [o.body.id])).rows[0].payment_id;
    const ev = { name: 'PaymentReleased', ref: paymentId, args: { paymentId, merchant: owner.wallet.address, net: 1994000n, fee: 6000n }, txHash: tx(), logIndex: 3 };
    assert.equal(await apply(ev), 'applied');
    assert.equal(await apply(ev), 'duplicate');
    ({ rows } = await h.db.query(`SELECT status, chain_state, merchant_net_minor, fee_paid_minor FROM orders WHERE id = $1`, [o.body.id]));
    assert.deepEqual(rows[0], { status: 'completed', chain_state: 'released', merchant_net_minor: '1994000', fee_paid_minor: '6000' });
    ({ rows } = await h.db.query(`SELECT status, platform_fee_minor FROM merchant_transactions WHERE order_id = $1`, [o.body.id]));
    assert.deepEqual(rows[0], { status: 'released', platform_fee_minor: '6000' });
    const notes = await h.db.query(`SELECT kind FROM notifications WHERE merchant_id = $1 AND kind = 'payout.ready'`, [biz.merchantId]);
    assert.equal(notes.rows.length, 1);
  });

  test('purchase: PaymentRefunded marks a declined order refunded and tells the customer', async () => {
    const o = await order(buyer, { listingId: biz.food.id });
    await buyer.call(`/v1/orders/${o.body.id}/simulate-payment`, { method: 'POST' });
    await h.db.query(`UPDATE orders SET payment_mode = 'chain', chain_state = 'held' WHERE id = $1`, [o.body.id]);
    assert.equal((await owner.call(`/v1/merchant/orders/${o.body.id}/actions`, { method: 'POST', body: { action: 'decline', reason: 'Sold out' } })).status, 200);
    const paymentId = (await h.db.query(`SELECT payment_id FROM orders WHERE id = $1`, [o.body.id])).rows[0].payment_id;
    assert.equal(await apply({ name: 'PaymentRefunded', ref: paymentId, args: { paymentId, amount: 2000000n } }), 'applied');
    const view = await buyer.call(`/v1/orders/${o.body.id}`);
    assert.equal(view.body.status, 'declined');
    assert.equal(view.body.chainState, 'refunded');
    assert.equal(view.body.refundMinor, '2000000');
    // Already refunded on chain: no new attestation.
    assert.equal((await buyer.call(`/v1/orders/${o.body.id}/refund-attestation`, { method: 'POST' })).status, 409);
  });

  test('booking: escrow actions go through the wallet; BookingAccepted / BookingCompleted update the order', async () => {
    const start = new Date(Date.now() + 3 * 86_400_000);
    const b = await order(buyer, { listingId: biz.stay.id, startsAt: start.toISOString(), endsAt: new Date(start.getTime() + 86_400_000).toISOString() });
    assert.equal(b.status, 201);
    await buyer.call(`/v1/orders/${b.body.id}/simulate-payment`, { method: 'POST' });
    await h.db.query(`UPDATE orders SET payment_mode = 'chain', chain_state = 'funded' WHERE id = $1`, [b.body.id]);
    assert.equal((await owner.call(`/v1/merchant/orders/${b.body.id}/actions`, { method: 'POST', body: { action: 'accept' } })).status, 409);
    assert.equal((await buyer.call(`/v1/orders/${b.body.id}/cancel`, { method: 'POST' })).status, 409);

    const ref = (await h.db.query(`SELECT ref FROM orders WHERE id = $1`, [b.body.id])).rows[0].ref;
    const at = { contract: ARC_TESTNET_DEPLOYMENT.DepositEscrow.address };
    assert.equal(await apply({ ...at, name: 'BookingAccepted', ref, args: { bookingRef: ref, merchant: owner.wallet.address } }), 'applied');
    assert.equal((await buyer.call(`/v1/orders/${b.body.id}`)).body.status, 'accepted');
    // Check-in stays an off-chain step.
    assert.equal((await owner.call(`/v1/merchant/orders/${b.body.id}/actions`, { method: 'POST', body: { action: 'check_in' } })).status, 200);
    const done = { bookingRef: ref, merchantNet: 24925000n, damageClaim: 5000000n, customerRefund: 5000000n, fee: 75000n };
    assert.equal(await apply({ ...at, name: 'BookingCompleted', ref, args: done }), 'applied');
    const view = (await buyer.call(`/v1/orders/${b.body.id}`)).body;
    assert.equal(view.status, 'completed');
    assert.equal(view.chainState, 'completed');
    assert.equal(view.refundMinor, '5000000');
  });

  test('an event for an unknown ref is recorded once and ignored', async () => {
    const ref = tx();
    assert.equal(await apply({ name: 'PaymentReleased', ref, args: {} }), 'unknown_order');
    await h.db.query(`DELETE FROM chain_events WHERE ref = $1`, [ref]);
  });
});

describe('chain mode with a local test signer (needs Arc Testnet RPC)', { skip }, () => {
  let h, signer, buyer, biz;
  const TOKEN = randomBytes(24).toString('hex');
  // Test-only key, generated in memory. It is NOT Authority.verifier(), so quotes must be refused.
  const testKey = privateKeyToAccount(generatePrivateKey());

  before(async () => {
    if (skip) return;
    signer = createSignerServer({
      sign: (td) => testKey.signTypedData({ domain: td.domain, types: { [td.primaryType]: td.types[td.primaryType] }, primaryType: td.primaryType, message: td.message }),
      verifierAddress: testKey.address, token: TOKEN, addresses: contractAddresses({}), allowed: allowedTypes({}), log: () => {},
    });
    await new Promise((r) => signer.listen(0, '127.0.0.1', r));
    const D = ARC_TESTNET_DEPLOYMENT;
    h = await startHarness({
      PAYMENT_VAULT_ADDRESS: D.PaymentVault.address, DEPOSIT_ESCROW_ADDRESS: D.DepositEscrow.address, AUTHORITY_ADDRESS: D.Authority.address,
      VERIFIER_SIGNER_URL: `http://127.0.0.1:${signer.address().port}/sign`, VERIFIER_SIGNER_TOKEN: TOKEN,
    });
    const owner = h.player();
    buyer = h.player();
    biz = await business(h, owner, 'Chain Mode Kiosk');
    // The buyer needs a wallet on file for chain mode.
    await buyer.call('/v1/me');
  });
  after(async () => {
    if (skip) return;
    await h.stop();
    signer.close();
  });

  test('chain config reads Authority: chain mode, not paused, 0.3% fee', async () => {
    const res = await buyer.call('/v1/chain/config', { auth: false });
    assert.equal(res.body.purchases, 'chain');
    assert.equal(res.body.paused, false);
    assert.equal(res.body.feeBps, 30);
  });

  test('a quote signed by a key that is not Authority.verifier() is refused and nothing is kept', async () => {
    const res = await order(buyer, { listingId: biz.food.id });
    assert.equal(res.status, 503);
    assert.match(res.body.message, /not switched on/);
    const { rows } = await h.db.query(`SELECT count(*)::int AS n FROM orders WHERE merchant_id = $1`, [biz.merchantId]);
    assert.equal(rows[0].n, 0);
  });
});
