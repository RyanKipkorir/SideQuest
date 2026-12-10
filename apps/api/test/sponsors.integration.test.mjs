import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { ARC_TESTNET_DEPLOYMENT } from '@sidequest/shared';
import { allowedTypes, contractAddresses } from '../../verifier-signer/src/policy.mjs';
import { createSignerServer } from '../../verifier-signer/src/server.mjs';
import { skip, startHarness, uniqueName } from './harness.mjs';

const ALWAYS_OPEN = Object.fromEntries(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((d) => [d, [['00:00', '23:59']]]));
// Two shops ~110 m apart, finish further on.
const SHOP_A = { latitude: -1.2400, longitude: 36.8300 };
const SHOP_B = { latitude: -1.2410, longitude: 36.8300 };
const quest = {
  title: 'Coffee crawl', description: 'Visit both shops, then the viewpoint.', difficulty: 'easy', area: 'Westlands',
  lat: -1.2420, lng: 36.8300, radiusM: 60, payoutModel: 1, maxWinners: 2, entryFeeUsdc: 0, prizePoolUsdc: 2, durationHours: 24,
};

describe('Phase 5: sponsored quests, merchant checkpoints, vouchers (needs Arc Testnet RPC)', { skip }, () => {
  let h, signer, owner, other, player, staff;
  const s = {};
  const TOKEN = randomBytes(24).toString('hex');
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
      AUTHORITY_ADDRESS: D.Authority.address, QUEST_REGISTRY_ADDRESS: D.QuestRegistry.address, QUEST_VAULT_ADDRESS: D.QuestVault.address,
      COMPLETION_ATTESTOR_ADDRESS: D.CompletionAttestor.address, QUEST_MODERATION_ADDRESS: D.QuestModeration.address,
      VERIFIER_SIGNER_URL: `http://127.0.0.1:${signer.address().port}/sign`, VERIFIER_SIGNER_TOKEN: TOKEN,
    });
    [owner, other, player, staff] = [h.player(), h.player(), h.player(), h.player()];
    for (const [p, n] of [[owner, 'so'], [other, 'sx'], [player, 'sp'], [staff, 'ss']]) assert.equal((await p.claim(uniqueName(n))).status, 200);
  });
  after(async () => {
    if (skip) return;
    await h.stop();
    signer.close();
  });

  test('a business sets up two shops and a payout wallet', async () => {
    const m = await owner.call('/v1/merchant', { method: 'POST', body: { name: 'Bean There', phone: '+254 700 000 555' } });
    assert.equal(m.status, 201);
    s.merchantId = m.body.merchant.id;
    const ch = await owner.call('/v1/merchant/payout-wallet/challenge', { method: 'POST', body: { address: owner.wallet.address } });
    const signature = await owner.wallet.signMessage({ message: ch.body.message });
    assert.equal((await owner.call('/v1/merchant/payout-wallet', { method: 'POST', body: { challengeId: ch.body.challengeId, signature } })).status, 200);
    s.locs = [];
    for (const [name, at] of [['Shop A', SHOP_A], ['Shop B', SHOP_B]]) {
      const loc = await owner.call('/v1/merchant/locations', { method: 'POST', body: { name, address: 'Test Rd', ...at, openingHours: ALWAYS_OPEN } });
      assert.equal(loc.status, 201);
      s.locs.push(loc.body.id);
    }
  });

  const body = () => ({
    quest, checkpointLocationIds: s.locs,
    voucher: { title: 'Free flat white', valueMinor: 35000, currency: 'KES', maxVouchers: 50, validDays: 14 },
  });

  test('only approved businesses can sponsor', async () => {
    assert.equal((await owner.call('/v1/merchant/quests', { method: 'POST', body: body() })).status, 403);
    await h.db.query(`UPDATE merchants SET status = 'approved', registration_paid_at = now() WHERE id = $1`, [s.merchantId]);
  });

  test('checkpoints must be the business’s own locations', async () => {
    const r = await owner.call('/v1/merchant/quests', { method: 'POST', body: { ...body(), checkpointLocationIds: [crypto.randomUUID()] } });
    assert.equal(r.status, 422);
  });

  test('a sponsored quest waits for staff review and is labelled Sponsored', async () => {
    const r = await owner.call('/v1/merchant/quests', { method: 'POST', body: body() });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.status, 'review');
    assert.equal(r.body.sponsored, true);
    assert.equal(r.body.sponsorName, 'Bean There');
    assert.deepEqual(r.body.checkpoints.map((c) => [c.seq, c.name, c.atMerchant]), [[1, 'Shop A', true], [2, 'Shop B', true]]);
    assert.equal(r.body.voucherOffer.title, 'Free flat white');
    s.questId = r.body.id;
    const permit = await owner.call(`/v1/merchant/quests/${s.questId}/create-permit`, { method: 'POST' });
    assert.equal(permit.status, 409);
    assert.match(permit.body.message, /reviewing/);
    assert.equal((await player.call('/v1/quests/chain')).body.some((q) => q.id === s.questId), false);
  });

  test('only staff review; approval opens the permit step and tells the business', async () => {
    assert.equal((await owner.call('/v1/admin/quests')).status, 403);
    const meRow = await h.db.query(`SELECT id FROM users WHERE dynamic_user_id = $1`, [staff.sub]);
    await h.db.query(`INSERT INTO staff_users (user_id, role) VALUES ($1, 'moderator')`, [meRow.rows[0].id]);
    const queue = await staff.call('/v1/admin/quests');
    assert.equal(queue.status, 200);
    assert.ok(queue.body.some((q) => q.id === s.questId));
    const ok = await staff.call(`/v1/admin/quests/${s.questId}/review`, { method: 'POST', body: { decision: 'approved', reason: 'Prize and shops check out' } });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.status, 'permit');
    assert.equal((await staff.call(`/v1/admin/quests/${s.questId}/review`, { method: 'POST', body: { decision: 'rejected', reason: 'twice' } })).status, 409);
    const n = await h.db.query(`SELECT kind FROM notifications WHERE merchant_id = $1`, [s.merchantId]);
    assert.ok(n.rows.some((r) => r.kind === 'quest.approved'));
    // Another member of the public cannot fetch the sponsor's permit.
    assert.equal((await other.call(`/v1/merchant/quests/${s.questId}/create-permit`, { method: 'POST' })).status, 404);
  });

  test('checkpoints are checked in order, at the right place, at a believable speed', async () => {
    // Stand in for the indexer: the quest is live and the player joined on chain.
    await h.db.query(`UPDATE chain_quests SET status = 'active', chain_quest_id = 999999001 WHERE id = $1`, [s.questId]);
    await h.db.query(
      `INSERT INTO chain_quest_entries (quest_id, wallet, user_id, joined_at) VALUES ($1, $2, (SELECT id FROM users WHERE dynamic_user_id = $3), now())`,
      [s.questId, player.wallet.address.toLowerCase(), player.sub],
    );
    const q = (await player.call(`/v1/quests/chain/${s.questId}`)).body;
    const [a, b] = q.checkpoints;
    const at = (p) => ({ lat: p.latitude, lng: p.longitude, accuracyM: 10 });
    const checkIn = (cp, pos) => player.call(`/v1/quests/chain/${s.questId}/checkpoints/${cp.id}/check-in`, { method: 'POST', body: pos });
    assert.equal((await other.call(`/v1/quests/chain/${s.questId}/checkpoints/${a.id}/check-in`, { method: 'POST', body: at(SHOP_A) })).status, 403);
    assert.equal((await checkIn(b, at(SHOP_B))).status, 409); // out of order
    assert.equal((await checkIn(a, at(SHOP_B))).status, 422); // 110 m away
    assert.equal((await checkIn(a, { ...at(SHOP_A), accuracyM: 150 })).status, 422); // GPS too rough
    const first = await checkIn(a, at(SHOP_A));
    assert.equal(first.status, 200);
    assert.equal(first.body.alreadyCheckedIn, false);
    assert.equal((await checkIn(a, at(SHOP_A))).body.alreadyCheckedIn, true);
    assert.equal((await checkIn(b, at(SHOP_B))).status, 422); // 110 m in a second: too fast
    await h.db.query(`UPDATE chain_quest_checkins SET checked_at = now() - interval '2 minutes' WHERE checkpoint_id = $1`, [a.id]);
    assert.equal((await checkIn(b, at(SHOP_B))).status, 200);
    const after = (await player.call(`/v1/quests/chain/${s.questId}`)).body;
    assert.ok(after.checkpoints.every((c) => c.checkedInAt));
  });

  test('a voucher shows its worth, redeems once, and only at its own business', async () => {
    // Stand in for the indexer's CompletionAttested handler, which issues the voucher.
    const { rows } = await h.db.query(
      `INSERT INTO vouchers (offer_id, quest_id, merchant_id, user_id, code, expires_at)
       SELECT o.id, o.quest_id, o.merchant_id, (SELECT id FROM users WHERE dynamic_user_id = $2), 'K7P2QX9M4T', now() + interval '14 days'
         FROM quest_voucher_offers o WHERE o.quest_id = $1 RETURNING code`,
      [s.questId, player.sub],
    );
    const code = rows[0].code;
    const mine = await player.call('/v1/me/vouchers');
    assert.equal(mine.body[0].state, 'ready');
    assert.equal(mine.body[0].merchantName, 'Bean There');
    const check = await owner.call(`/v1/merchant/vouchers/check?code=${code.toLowerCase()}`);
    assert.equal(check.status, 200);
    assert.equal(check.body.valueMinor, '35000');
    assert.equal(check.body.state, 'ready');
    assert.equal((await owner.call('/v1/merchant/vouchers/check?code=NOTACODE')).status, 422);
    assert.equal((await player.call('/v1/merchant/vouchers/redeem', { method: 'POST', body: { code } })).status, 404); // not a member
    const used = await owner.call('/v1/merchant/vouchers/redeem', { method: 'POST', body: { code } });
    assert.equal(used.status, 200);
    assert.equal(used.body.state, 'redeemed');
    const again = await owner.call('/v1/merchant/vouchers/redeem', { method: 'POST', body: { code } });
    assert.equal(again.status, 409);
    assert.match(again.body.message, /Already used/);
    assert.equal((await player.call('/v1/me/vouchers')).body[0].state, 'redeemed');
    const stats = await owner.call('/v1/merchant/vouchers');
    assert.deepEqual([stats.body.issued, stats.body.redeemed], [1, 1]);
  });
});
