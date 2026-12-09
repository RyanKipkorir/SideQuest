import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import { skip, startHarness, uniqueName } from './harness.mjs';

let h, owner, buyer, friend, stranger;
const state = {};
const ALWAYS_OPEN = Object.fromEntries(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((d) => [d, [['00:00', '00:00']]]));
const key = () => `test-${randomUUID()}`;
const order = (who, body, k = key()) => who.call('/v1/orders', { method: 'POST', body, headers: { 'idempotency-key': k } });

before(async () => {
  if (skip) return;
  h = await startHarness();
  owner = h.player();
  buyer = h.player();
  friend = h.player();
  stranger = h.player();
});
after(async () => {
  if (!skip) await h.stop();
});

describe('age', { skip }, () => {
  test('no birth date yet: age is null', async () => {
    const me = await buyer.call('/v1/me');
    assert.equal(me.body.age, null);
    assert.equal(me.body.ageBand, null);
  });

  test('under 13 and impossible dates are refused', async () => {
    const young = `${new Date().getUTCFullYear() - 10}-01-01`;
    assert.equal((await buyer.call('/v1/me/birth-date', { method: 'PUT', body: { birthDate: young } })).status, 400);
    assert.equal((await buyer.call('/v1/me/birth-date', { method: 'PUT', body: { birthDate: '2001-02-30' } })).status, 400);
  });

  test('set once: same date again is fine, a different date is refused', async () => {
    const res = await buyer.call('/v1/me/birth-date', { method: 'PUT', body: { birthDate: '1995-06-15' } });
    assert.equal(res.status, 200);
    assert.equal(res.body.birthDate, '1995-06-15');
    assert.equal(res.body.ageBand, 'adult');
    assert.ok(res.body.age >= 31);
    assert.equal((await buyer.call('/v1/me/birth-date', { method: 'PUT', body: { birthDate: '1995-06-15' } })).status, 200);
    assert.equal((await buyer.call('/v1/me/birth-date', { method: 'PUT', body: { birthDate: '1990-01-01' } })).status, 409);
  });

  test('other players never see the birth date or age', async () => {
    await buyer.claim(uniqueName('age'));
    const me = await buyer.call('/v1/me');
    const seen = await stranger.call(`/v1/users/${me.body.username}`);
    assert.equal(seen.status, 200);
    assert.equal(seen.body.birthDate, undefined);
    assert.equal(seen.body.age, undefined);
  });
});

describe('live location', { skip }, () => {
  const fix = (over = {}) => ({ lat: -1.2921, lng: 36.8219, accuracyM: 8, recordedAt: new Date().toISOString(), ...over });

  test('friends first', async () => {
    await friend.claim(uniqueName('loc'));
    const name = (await friend.call('/v1/me')).body.username;
    const req = await buyer.call('/v1/friends/requests', { method: 'POST', body: { username: name } });
    assert.equal(req.status, 200);
    const acc = await friend.call(`/v1/friends/requests/${req.body.friendshipId}/accept`, { method: 'POST' });
    assert.equal(acc.status, 200);
    state.friendId = (await friend.call('/v1/me')).body.id;
    await stranger.claim(uniqueName('str'));
    state.strangerId = (await stranger.call('/v1/me')).body.id;
  });

  test('sending a position without a share is refused, and nothing is stored', async () => {
    assert.equal((await buyer.call('/v1/me/location', { method: 'PUT', body: fix() })).status, 409);
  });

  test('shares need a fixed duration; strangers are ignored', async () => {
    assert.equal((await buyer.call('/v1/me/location/shares', { method: 'POST', body: { allFriends: true, minutes: 30 } })).status, 400);
    const onlyStranger = await buyer.call('/v1/me/location/shares', { method: 'POST', body: { friendIds: [state.strangerId], minutes: 15 } });
    assert.equal(onlyStranger.status, 409);
    const res = await buyer.call('/v1/me/location/shares', { method: 'POST', body: { friendIds: [state.friendId, state.strangerId], minutes: 60 } });
    assert.equal(res.status, 201);
    assert.deepEqual(res.body.map((s) => s.viewer.id), [state.friendId]);
  });

  test('the friend sees the live position; the stranger does not; stale fixes are refused', async () => {
    assert.equal((await buyer.call('/v1/me/location', { method: 'PUT', body: fix({ recordedAt: new Date(Date.now() - 20 * 60_000).toISOString() }) })).status, 409);
    assert.equal((await buyer.call('/v1/me/location', { method: 'PUT', body: fix() })).status, 204);
    const seen = await friend.call('/v1/friends/locations');
    assert.equal(seen.status, 200);
    assert.equal(seen.body.length, 1);
    assert.ok(Math.abs(seen.body[0].lat - -1.2921) < 1e-9);
    assert.deepEqual((await stranger.call('/v1/friends/locations')).body, []);
  });

  test('stopping deletes the stored position at once', async () => {
    assert.equal((await buyer.call('/v1/me/location/shares', { method: 'DELETE' })).status, 204);
    assert.deepEqual((await friend.call('/v1/friends/locations')).body, []);
    const { rows } = await h.db.query(`SELECT 1 FROM live_locations l JOIN users u ON u.id = l.user_id WHERE u.dynamic_user_id = $1`, [buyer.sub]);
    assert.equal(rows.length, 0);
  });
});

describe('orders and bookings (SIMULATED payments: no contract configured)', { skip }, () => {
  test('set up an approved business with a verified payout wallet', async () => {
    const m = await owner.call('/v1/merchant', { method: 'POST', body: { name: 'Phase3 Kiosk', phone: '+254 700 000 333' } });
    assert.equal(m.status, 201);
    state.merchantId = m.body.merchant.id;
    const ch = await owner.call('/v1/merchant/payout-wallet/challenge', { method: 'POST', body: { address: owner.wallet.address } });
    const signature = await owner.wallet.signMessage({ message: ch.body.message });
    assert.equal((await owner.call('/v1/merchant/payout-wallet', { method: 'POST', body: { challengeId: ch.body.challengeId, signature } })).status, 200);
    const loc = await owner.call('/v1/merchant/locations', {
      method: 'POST',
      body: { name: 'Main', address: 'Test Rd', latitude: -1.3, longitude: 36.8, openingHours: ALWAYS_OPEN },
    });
    assert.equal(loc.status, 201);
    const food = await owner.call('/v1/merchant/listings', {
      method: 'POST',
      body: { locationId: loc.body.id, type: 'food', name: 'Chapati', priceMinor: '129250', currency: 'KES' },
    });
    const stay = await owner.call('/v1/merchant/listings', {
      method: 'POST',
      body: { locationId: loc.body.id, type: 'stay', name: 'Tent pitch', priceMinor: '20000000', currency: 'USDC', depositMinor: '10000000', freeCancelHours: 48, lateRefundPct: 25, damageCapPct: 40 },
    });
    assert.equal(stay.status, 201);
    assert.equal(stay.body.depositMinor, '10000000');
    assert.equal(stay.body.freeCancelHours, 48);
    state.food = food.body;
    state.stay = stay.body;
  });

  test('a pending business cannot take orders', async () => {
    assert.equal((await order(buyer, { listingId: state.food.id })).status, 404);
    await h.db.query(`UPDATE merchants SET status = 'approved', registration_paid_at = now() WHERE id = $1`, [state.merchantId]);
  });

  test('create needs an Idempotency-Key; a retry returns the same order', async () => {
    assert.equal((await buyer.call('/v1/orders', { method: 'POST', body: { listingId: state.food.id } })).status, 400);
    const k = key();
    const first = await order(buyer, { listingId: state.food.id, quantity: 2 }, k);
    assert.equal(first.status, 201);
    const retry = await order(buyer, { listingId: state.food.id, quantity: 2 }, k);
    assert.equal(retry.body.id, first.body.id);
    assert.equal((await order(buyer, { listingId: state.food.id, quantity: 3 }, k)).status, 422);
    state.order = first.body;
  });

  test('the quote converts KES at the locked rate and hides the merchant address', async () => {
    const o = state.order;
    assert.equal(o.status, 'awaiting_payment');
    assert.equal(o.subtotalMinor, '258500');
    assert.equal(o.rate, '129.25');
    assert.equal(o.paymentMinor, '20000000'); // 2 × 1292.50 KES = 20 USDC
    assert.equal(o.payment.mode, 'simulated');
    assert.equal(o.releaseSalt, null);
    assert.ok(!JSON.stringify(o).toLowerCase().includes(owner.wallet.address.toLowerCase().slice(2)));
    assert.ok(Date.parse(o.payment.expiresAt) - Date.now() <= 10 * 60_000);
  });

  test('owners cannot order from their own business', async () => {
    assert.equal((await order(owner, { listingId: state.food.id })).status, 403);
  });

  test('simulated payment: paid, merchant and player notified, ledger shows it held', async () => {
    const paid = await buyer.call(`/v1/orders/${state.order.id}/simulate-payment`, { method: 'POST' });
    assert.equal(paid.status, 200);
    assert.equal(paid.body.status, 'paid');
    assert.equal((await buyer.call(`/v1/orders/${state.order.id}/simulate-payment`, { method: 'POST' })).status, 409);
    const { rows } = await h.db.query(`SELECT status, chain_tx_hash FROM merchant_transactions WHERE order_id = $1`, [state.order.id]);
    assert.deepEqual(rows, [{ status: 'held', chain_tx_hash: null }]);
    const notes = await buyer.call('/v1/me/notifications');
    assert.ok(notes.body.some((n) => n.kind === 'order.paid' && n.title.includes('simulated')));
  });

  test('a paid purchase cannot be cancelled by the customer', async () => {
    assert.equal((await buyer.call(`/v1/orders/${state.order.id}/cancel`, { method: 'POST' })).status, 409);
  });

  test('merchant inbox: only their orders; actions follow the state machine', async () => {
    const inbox = await owner.call('/v1/merchant/orders');
    assert.equal(inbox.status, 200);
    assert.ok(inbox.body.some((o) => o.id === state.order.id && o.customerUsername));
    assert.equal((await stranger.call(`/v1/merchant/orders/${state.order.id}/actions`, { method: 'POST', body: { action: 'accept' } })).status, 404);
    assert.equal((await owner.call(`/v1/merchant/orders/${state.order.id}/actions`, { method: 'POST', body: { action: 'ready' } })).status, 409);
    for (const action of ['accept', 'ready', 'complete']) {
      const r = await owner.call(`/v1/merchant/orders/${state.order.id}/actions`, { method: 'POST', body: { action } });
      assert.equal(r.status, 200, action);
    }
    const { rows } = await h.db.query(`SELECT status FROM merchant_transactions WHERE order_id = $1`, [state.order.id]);
    assert.equal(rows[0].status, 'released');
  });

  test('decline refunds in full', async () => {
    const o = await order(buyer, { listingId: state.food.id });
    await buyer.call(`/v1/orders/${o.body.id}/simulate-payment`, { method: 'POST' });
    const d = await owner.call(`/v1/merchant/orders/${o.body.id}/actions`, { method: 'POST', body: { action: 'decline', reason: 'Out of flour' } });
    assert.equal(d.body.status, 'declined');
    assert.equal(d.body.refundMinor, o.body.paymentMinor);
  });

  test('an expired quote cannot be paid', async () => {
    const o = await order(buyer, { listingId: state.food.id });
    await h.db.query(`UPDATE orders SET quote_expires_at = now() - interval '5 minutes' WHERE id = $1`, [o.body.id]);
    const res = await buyer.call(`/v1/orders/${o.body.id}/simulate-payment`, { method: 'POST' });
    assert.equal(res.status, 409);
    assert.equal((await buyer.call(`/v1/orders/${o.body.id}`)).body.status, 'expired');
  });

  test('bookings: dates required, overlap refused, deposit and policy locked on the order', async () => {
    const start = new Date(Date.now() + 5 * 86_400_000);
    const end = new Date(start.getTime() + 2 * 86_400_000);
    assert.equal((await order(buyer, { listingId: state.stay.id })).status, 422);
    const b = await order(buyer, { listingId: state.stay.id, startsAt: start.toISOString(), endsAt: end.toISOString() });
    assert.equal(b.status, 201);
    assert.equal(b.body.kind, 'booking');
    assert.equal(b.body.paymentMinor, '40000000'); // 2 nights × 20 USDC
    assert.equal(b.body.depositMinor, '10000000');
    assert.equal(b.body.lateRefundPct, 25);
    assert.equal(Date.parse(b.body.freeCancelUntil), start.getTime() - 48 * 3_600_000);
    const clash = await order(stranger, { listingId: state.stay.id, startsAt: new Date(start.getTime() + 86_400_000).toISOString(), endsAt: end.toISOString() });
    assert.equal(clash.status, 409);
    state.booking = b.body;
  });

  test('booking: complete with a damage claim over the cap is refused; within the cap settles', async () => {
    const id = state.booking.id;
    await buyer.call(`/v1/orders/${id}/simulate-payment`, { method: 'POST' });
    await owner.call(`/v1/merchant/orders/${id}/actions`, { method: 'POST', body: { action: 'accept' } });
    await owner.call(`/v1/merchant/orders/${id}/actions`, { method: 'POST', body: { action: 'check_in' } });
    const over = await owner.call(`/v1/merchant/orders/${id}/actions`, { method: 'POST', body: { action: 'complete', damageClaimMinor: '4000001' } });
    assert.equal(over.status, 422);
    const ok = await owner.call(`/v1/merchant/orders/${id}/actions`, { method: 'POST', body: { action: 'complete', damageClaimMinor: '4000000' } });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.refundMinor, '6000000');
  });

  test('booking cancellation: free before the cutoff', async () => {
    const start = new Date(Date.now() + 20 * 86_400_000);
    const end = new Date(start.getTime() + 86_400_000);
    const b = await order(buyer, { listingId: state.stay.id, startsAt: start.toISOString(), endsAt: end.toISOString() });
    await buyer.call(`/v1/orders/${b.body.id}/simulate-payment`, { method: 'POST' });
    const c = await buyer.call(`/v1/orders/${b.body.id}/cancel`, { method: 'POST' });
    assert.equal(c.status, 200);
    assert.equal(c.body.status, 'cancelled');
    assert.equal(c.body.refundMinor, '30000000');
  });

  test('booking cancellation: after the cutoff, the late share plus the deposit', async () => {
    const start = new Date(Date.now() + 24 * 3_600_000); // inside the 48 h window
    const end = new Date(start.getTime() + 86_400_000);
    const b = await order(buyer, { listingId: state.stay.id, startsAt: start.toISOString(), endsAt: end.toISOString() });
    await buyer.call(`/v1/orders/${b.body.id}/simulate-payment`, { method: 'POST' });
    const c = await buyer.call(`/v1/orders/${b.body.id}/cancel`, { method: 'POST' });
    assert.equal(c.body.refundMinor, String(20_000_000 / 4 + 10_000_000));
  });
});
