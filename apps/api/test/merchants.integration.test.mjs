import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { skip, startHarness } from './harness.mjs';

let h, owner, rival, staff, stranger;
// A random spot near Nairobi so this run's pins never mix with anything else.
const lat = -1.2 - Math.random() * 0.2;
const lng = 36.7 + Math.random() * 0.2;
const bbox = [lng - 0.01, lat - 0.01, lng + 0.01, lat + 0.01].join(',');
const ALWAYS_OPEN = Object.fromEntries(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((d) => [d, [['00:00', '00:00']]]));
const state = {};

const pins = async (query = '') => {
  const res = await fetch(`${h.baseUrl}/v1/map/pins?bbox=${bbox}${query}`);
  return { status: res.status, etag: res.headers.get('etag'), cache: res.headers.get('cache-control'), body: await res.json() };
};

/** Challenge → the given wallet signs the exact message → verify. */
async function setPayout(member, wallet) {
  const ch = await member.call('/v1/merchant/payout-wallet/challenge', { method: 'POST', body: { address: wallet.address } });
  if (ch.status !== 200) return ch;
  const signature = await wallet.signMessage({ message: ch.body.message });
  return member.call('/v1/merchant/payout-wallet', { method: 'POST', body: { challengeId: ch.body.challengeId, signature } });
}

before(async () => {
  if (skip) return;
  h = await startHarness();
  owner = h.player();
  rival = h.player();
  staff = h.player();
  stranger = h.player();
});
after(async () => {
  if (!skip) await h.stop();
});

describe('merchant onboarding', { skip }, () => {
  test('no merchant yet → 404', async () => {
    assert.equal((await owner.call('/v1/merchant')).status, 404);
  });

  test('register: starts pending, caller is owner; a second business is refused', async () => {
    const res = await owner.call('/v1/merchant', { method: 'POST', body: { name: 'Test Kiosk', phone: '+254 700 000 001' } });
    assert.equal(res.status, 201);
    assert.equal(res.body.role, 'owner');
    assert.equal(res.body.merchant.status, 'pending');
    assert.equal(res.body.merchant.payoutWallet, null);
    state.merchant = res.body.merchant;
    assert.equal((await owner.call('/v1/merchant', { method: 'POST', body: { name: 'Second', phone: '+254 700 000 002' } })).status, 409);
  });

  test('validation: bad phone and unknown fields are rejected', async () => {
    assert.equal((await rival.call('/v1/merchant', { method: 'POST', body: { name: 'X Shop', phone: 'call me' } })).status, 400);
    assert.equal((await rival.call('/v1/merchant', { method: 'POST', body: { name: 'X Shop', phone: '+254700000003', status: 'approved' } })).status, 400);
  });

  test('profile edits need If-Match; a stale version gets 409', async () => {
    assert.equal((await owner.call('/v1/merchant', { method: 'PATCH', body: { description: 'Chai' } })).status, 412);
    const ok = await owner.call('/v1/merchant', { method: 'PATCH', body: { description: 'Chai and mandazi' }, headers: { 'if-match': String(state.merchant.version) } });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.merchant.description, 'Chai and mandazi');
    const stale = await owner.call('/v1/merchant', { method: 'PATCH', body: { description: 'Old' }, headers: { 'if-match': String(state.merchant.version) } });
    assert.equal(stale.status, 409);
  });
});

describe('payout wallet', { skip }, () => {
  test("a signature from a different wallet is rejected", async () => {
    const ch = await owner.call('/v1/merchant/payout-wallet/challenge', { method: 'POST', body: { address: owner.wallet.address } });
    assert.equal(ch.status, 200);
    assert.match(ch.body.message, /does not move any funds/);
    const signature = await rival.wallet.signMessage({ message: ch.body.message });
    assert.equal((await owner.call('/v1/merchant/payout-wallet', { method: 'POST', body: { challengeId: ch.body.challengeId, signature } })).status, 400);
  });

  test('first wallet takes effect at once', async () => {
    const res = await setPayout(owner, owner.wallet);
    assert.equal(res.status, 200);
    assert.equal(res.body.merchant.payoutWallet, owner.wallet.address.toLowerCase());
    assert.ok(res.body.merchant.payoutWalletVerifiedAt);
  });

  test('a change waits 24 hours; the old wallet stays in force', async () => {
    const res = await setPayout(owner, rival.wallet); // any wallet the owner can sign with
    assert.equal(res.status, 200);
    assert.equal(res.body.merchant.payoutWallet, owner.wallet.address.toLowerCase());
    assert.equal(res.body.merchant.pendingPayoutWallet, rival.wallet.address.toLowerCase());
    const wait = new Date(res.body.merchant.pendingPayoutEffectiveAt).getTime() - Date.now();
    // A few seconds of slack: the database clock and this machine's clock can differ slightly.
    assert.ok(wait > 23.9 * 3600_000 && wait <= 24 * 3600_000 + 5_000, `wait was ${wait}`);
  });

  test('a verified challenge cannot be replayed', async () => {
    const ch = await owner.call('/v1/merchant/payout-wallet/challenge', { method: 'POST', body: { address: stranger.wallet.address } });
    const signature = await stranger.wallet.signMessage({ message: ch.body.message });
    const body = { challengeId: ch.body.challengeId, signature };
    assert.equal((await owner.call('/v1/merchant/payout-wallet', { method: 'POST', body })).status, 200);
    assert.equal((await owner.call('/v1/merchant/payout-wallet', { method: 'POST', body })).status, 410);
  });

  test('the pending change is applied once its time has come', async () => {
    await h.db.query(`UPDATE merchants SET pending_payout_effective_at = now() - interval '1 minute' WHERE id = $1`, [state.merchant.id]);
    const res = await owner.call('/v1/merchant');
    assert.equal(res.body.merchant.payoutWallet, stranger.wallet.address.toLowerCase());
    assert.equal(res.body.merchant.pendingPayoutWallet, null);
  });
});

describe('catalog and map', { skip }, () => {
  test('add a location and a listing', async () => {
    const loc = await owner.call('/v1/merchant/locations', {
      method: 'POST',
      body: { name: 'Main shop', address: 'Test Road, Nairobi', latitude: lat, longitude: lng, openingHours: ALWAYS_OPEN },
    });
    assert.equal(loc.status, 201);
    assert.ok(Math.abs(loc.body.latitude - lat) < 1e-9);
    state.location = loc.body;
    const listing = await owner.call('/v1/merchant/listings', {
      method: 'POST',
      body: { locationId: loc.body.id, type: 'food', name: 'Chai', priceMinor: '5000', currency: 'KES' },
    });
    assert.equal(listing.status, 201);
    assert.equal(listing.body.priceMinor, '5000');
    state.listing = listing.body;
  });

  test('invalid hours and float prices are rejected', async () => {
    const bad = await owner.call('/v1/merchant/locations', {
      method: 'POST',
      body: { name: 'Bad', address: 'Nowhere road', latitude: lat, longitude: lng, openingHours: { mon: [['8am', '6pm']] } },
    });
    assert.equal(bad.status, 400);
    const price = await owner.call('/v1/merchant/listings', {
      method: 'POST',
      body: { locationId: state.location.id, type: 'water', name: 'Water', priceMinor: '50.5', currency: 'KES' },
    });
    assert.equal(price.status, 400);
  });

  test('a pending merchant is not on the map', async () => {
    const res = await pins();
    assert.equal(res.status, 200);
    assert.equal(res.body.pins.length, 0);
  });

  test('only staff can approve', async () => {
    assert.equal((await stranger.call('/v1/admin/merchants')).status, 403);
    assert.equal((await stranger.call(`/v1/admin/merchants/${state.merchant.id}/status`, { method: 'POST', body: { status: 'approved', reason: 'trust me' } })).status, 403);
  });

  test('staff approve → the pin appears with its types and open state', async () => {
    await staff.call('/v1/me'); // creates the row
    await h.db.query(`INSERT INTO staff_users (user_id, role) SELECT id, 'moderator' FROM users WHERE dynamic_user_id = $1`, [staff.sub]);
    assert.equal((await staff.call('/v1/admin/me')).body.role, 'moderator');
    const list = await staff.call('/v1/admin/merchants?status=pending');
    assert.ok(list.body.some((m) => m.id === state.merchant.id && m.activeListings === 1));
    // The 1 USDC registration fee comes first (verified on chain in billing tests; marked paid here).
    const early = await staff.call(`/v1/admin/merchants/${state.merchant.id}/status`, { method: 'POST', body: { status: 'approved', reason: 'Visited the shop' } });
    assert.equal(early.status, 409);
    await h.db.query('UPDATE merchants SET registration_paid_at = now() WHERE id = $1', [state.merchant.id]);
    const res = await staff.call(`/v1/admin/merchants/${state.merchant.id}/status`, { method: 'POST', body: { status: 'approved', reason: 'Visited the shop' } });
    assert.equal(res.status, 200);
    assert.equal(res.body.status, 'approved');

    const map = await pins();
    assert.equal(map.body.pins.length, 1);
    assert.deepEqual(map.body.pins[0].types, ['food']);
    assert.equal(map.body.pins[0].openNow, true);
    assert.equal(map.body.pins[0].merchantName, 'Test Kiosk');
    assert.match(map.cache, /max-age=60/);
    const { rows } = await h.db.query(`SELECT action FROM audit_log WHERE target_id = $1 AND actor_type = 'staff'`, [state.merchant.id]);
    assert.deepEqual(rows.map((r) => r.action), ['merchant.approved']);
  });

  test('ETag: an unchanged area answers 304', async () => {
    const first = await pins();
    assert.ok(first.etag);
    // fetch adds Cache-Control: no-cache to conditional requests unless one is set, and that disables 304.
    const again = await fetch(`${h.baseUrl}/v1/map/pins?bbox=${bbox}`, { headers: { 'if-none-match': first.etag, 'cache-control': 'max-age=0' } });
    assert.equal(again.status, 304);
  });

  test('filters: type and open now', async () => {
    assert.equal((await pins('&types=stay')).body.pins.length, 0);
    assert.equal((await pins('&types=food,stay')).body.pins.length, 1);
    await owner.call(`/v1/merchant/locations/${state.location.id}`, {
      method: 'PATCH',
      body: { openingHours: {} },
      headers: { 'if-match': String(state.location.version) },
    });
    assert.equal((await pins('&openNow=true')).body.pins.length, 0);
    assert.equal((await pins()).body.pins[0].openNow, false);
  });

  test('place detail lists active listings', async () => {
    const res = await fetch(`${h.baseUrl}/v1/map/places/${state.location.id}`);
    const body = await res.json();
    assert.equal(res.status, 200);
    assert.equal(body.listings.length, 1);
    assert.equal(body.listings[0].name, 'Chai');
  });

  test('a deactivated listing takes its location off the map', async () => {
    const off = await owner.call(`/v1/merchant/listings/${state.listing.id}`, { method: 'PATCH', body: { active: false }, headers: { 'if-match': String(state.listing.version) } });
    assert.equal(off.status, 200);
    assert.equal((await pins()).body.pins.length, 0);
    const on = await owner.call(`/v1/merchant/listings/${state.listing.id}`, { method: 'PATCH', body: { active: true }, headers: { 'if-match': String(off.body.version) } });
    assert.equal(on.status, 200);
    assert.equal((await pins()).body.pins.length, 1);
  });

  test("another merchant cannot touch this merchant's listings", async () => {
    assert.equal((await rival.call('/v1/merchant', { method: 'POST', body: { name: 'Rival Shop', phone: '+254 700 000 004' } })).status, 201);
    const res = await rival.call(`/v1/merchant/listings/${state.listing.id}`, { method: 'PATCH', body: { name: 'Hacked' }, headers: { 'if-match': '1' } });
    assert.equal(res.status, 404);
    assert.equal((await rival.call(`/v1/merchant/listings/${state.listing.id}`, { method: 'DELETE' })).status, 404);
    assert.equal((await rival.call('/v1/merchant/listings')).body.length, 0);
    assert.equal((await stranger.call('/v1/merchant/listings')).status, 404); // not a member at all
  });

  test('suspend → the pin disappears and the place is gone', async () => {
    const res = await staff.call(`/v1/admin/merchants/${state.merchant.id}/status`, { method: 'POST', body: { status: 'suspended', reason: 'Reported closed' } });
    assert.equal(res.status, 200);
    assert.equal((await pins()).body.pins.length, 0);
    assert.equal((await fetch(`${h.baseUrl}/v1/map/places/${state.location.id}`)).status, 404);
  });

  test('map query limits', async () => {
    assert.equal((await fetch(`${h.baseUrl}/v1/map/pins?bbox=0,0,20,20`)).status, 400);
    assert.equal((await fetch(`${h.baseUrl}/v1/map/pins`)).status, 400);
  });
});

describe('daily steps', { skip }, () => {
  const tz = 'Africa/Nairobi';
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date());

  test('stores today and keeps the higher total', async () => {
    const res = await owner.call(`/v1/me/steps/${today}`, { method: 'PUT', body: { steps: 120, source: 'fused', timezone: tz, gpsDistanceM: 60, gpsEstimatedSteps: 80 } });
    assert.equal(res.status, 200);
    assert.equal(res.body.steps, 120);
    assert.equal(res.body.confidence, 'gps_backed');
    const lower = await owner.call(`/v1/me/steps/${today}`, { method: 'PUT', body: { steps: 50, source: 'pedometer', timezone: tz } });
    assert.equal(lower.body.steps, 120);
  });

  test('future and very old days are refused', async () => {
    const future = new Date(Date.now() + 3 * 86400_000).toISOString().slice(0, 10);
    assert.equal((await owner.call(`/v1/me/steps/${future}`, { method: 'PUT', body: { steps: 1, source: 'pedometer', timezone: tz } })).status, 400);
    assert.equal((await owner.call('/v1/me/steps/2020-01-01', { method: 'PUT', body: { steps: 1, source: 'pedometer', timezone: tz } })).status, 400);
  });

  test('a day with impossible numbers is stored as suspicious', async () => {
    const res = await stranger.call(`/v1/me/steps/${today}`, { method: 'PUT', body: { steps: 1000, source: 'fused', timezone: tz, gpsDistanceM: 10, gpsEstimatedSteps: 900 } });
    assert.equal(res.body.confidence, 'suspicious');
    assert.ok(res.body.flags.includes('stride outside human range'));
  });

  test('list recent days', async () => {
    const res = await owner.call('/v1/me/steps?days=7');
    assert.equal(res.status, 200);
    assert.equal(res.body[0].day, today);
  });
});
