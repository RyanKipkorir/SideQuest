import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { skip, startHarness, uniqueName } from './harness.mjs';

let h, alice, bob, carol, dave;
const names = { alice: uniqueName('al'), bob: uniqueName('bo'), carol: uniqueName('ca') };

before(async () => {
  if (skip) return;
  h = await startHarness();
  alice = h.player();
  bob = h.player();
  carol = h.player();
  dave = h.player(); // never claims a username
});
after(async () => {
  if (!skip) await h.stop();
});

describe('usernames', { skip }, () => {
  test('availability: reserved, invalid and free names', async () => {
    assert.deepEqual((await alice.call('/v1/usernames/admin')).body, { username: 'admin', available: false, reason: 'reserved' });
    assert.equal((await alice.call('/v1/usernames/No%20Spaces')).body.reason, 'invalid');
    assert.equal((await alice.call(`/v1/usernames/${names.alice}`)).body.available, true);
  });

  test('challenge names the username and the wallet from the token, and refuses reserved names', async () => {
    const ch = await alice.call('/v1/me/username/challenge', { method: 'POST', body: { username: names.alice } });
    assert.equal(ch.status, 200);
    assert.match(ch.body.message, new RegExp(`@${names.alice}`));
    assert.equal(ch.body.address, alice.wallet.address.toLowerCase());
    assert.match(ch.body.message, /does not move any funds/);
    assert.equal((await alice.call('/v1/me/username/challenge', { method: 'POST', body: { username: 'support' } })).status, 409);
  });

  test("a signature from someone else's wallet is rejected", async () => {
    const ch = await alice.call('/v1/me/username/challenge', { method: 'POST', body: { username: names.alice } });
    const signature = await bob.wallet.signMessage({ message: ch.body.message });
    const res = await alice.call('/v1/me/username', { method: 'POST', body: { challengeId: ch.body.challengeId, signature } });
    assert.equal(res.status, 400);
  });

  test("another player's challenge cannot be used", async () => {
    const ch = await alice.call('/v1/me/username/challenge', { method: 'POST', body: { username: names.alice } });
    const signature = await bob.wallet.signMessage({ message: ch.body.message });
    assert.equal((await bob.call('/v1/me/username', { method: 'POST', body: { challengeId: ch.body.challengeId, signature } })).status, 404);
  });

  test('an expired challenge is refused', async () => {
    const ch = await alice.call('/v1/me/username/challenge', { method: 'POST', body: { username: names.alice } });
    await h.db.query(`UPDATE wallet_challenges SET expires_at = now() - interval '1 minute' WHERE id = $1`, [ch.body.challengeId]);
    const signature = await alice.wallet.signMessage({ message: ch.body.message });
    assert.equal((await alice.call('/v1/me/username', { method: 'POST', body: { challengeId: ch.body.challengeId, signature } })).status, 410);
  });

  test('a valid claim sets the username once; replays and second claims fail', async () => {
    const ch = await alice.call('/v1/me/username/challenge', { method: 'POST', body: { username: names.alice } });
    const signature = await alice.wallet.signMessage({ message: ch.body.message });
    const ok = await alice.call('/v1/me/username', { method: 'POST', body: { challengeId: ch.body.challengeId, signature } });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.username, names.alice);

    const replay = await alice.call('/v1/me/username', { method: 'POST', body: { challengeId: ch.body.challengeId, signature } });
    assert.equal(replay.status, 410);
    assert.equal((await alice.call('/v1/me/username/challenge', { method: 'POST', body: { username: uniqueName('x') } })).status, 409);
    assert.equal((await alice.call(`/v1/usernames/${names.alice}`)).body.reason, 'taken');
  });

  test('a taken name cannot be claimed by someone else', async () => {
    assert.equal((await bob.call('/v1/me/username/challenge', { method: 'POST', body: { username: names.alice } })).status, 409);
    assert.equal((await bob.claim(names.bob)).status, 200);
    assert.equal((await carol.claim(names.carol)).status, 200);
  });
});

describe('directory', { skip }, () => {
  test('search by prefix finds players, never yourself, and shows no wallet', async () => {
    const res = await alice.call(`/v1/users/search?q=${names.bob.slice(0, 6)}`);
    assert.equal(res.status, 200);
    const hit = res.body.find((u) => u.username === names.bob);
    assert.ok(hit, 'bob is found');
    assert.equal(hit.relationship, 'none');
    assert.equal('walletAddress' in hit, false);
    assert.ok(!res.body.some((u) => u.username === names.alice));
    assert.equal((await alice.call('/v1/users/search?q=a')).status, 400, 'too short');
  });

  test('profile lookup by username', async () => {
    const res = await alice.call(`/v1/users/${names.bob}`);
    assert.equal(res.status, 200);
    assert.equal(res.body.username, names.bob);
    assert.equal(res.body.level, 1);
    assert.equal((await alice.call(`/v1/users/${names.alice}`)).body.relationship, 'self');
    assert.equal((await alice.call('/v1/users/nobody_here_123')).status, 404);
  });
});

describe('friends', { skip }, () => {
  test('a player without a username cannot send requests', async () => {
    assert.equal((await dave.call('/v1/friends/requests', { method: 'POST', body: { username: names.alice } })).status, 403);
  });

  test('request, retry without duplicates, then accept', async () => {
    const sent = await alice.call('/v1/friends/requests', { method: 'POST', body: { username: names.bob } });
    assert.equal(sent.status, 200);
    assert.equal(sent.body.relationship, 'outgoing');
    const retry = await alice.call('/v1/friends/requests', { method: 'POST', body: { username: names.bob } });
    assert.equal(retry.body.friendshipId, sent.body.friendshipId, 'retry returns the same request');

    const inbox = await bob.call('/v1/friends');
    assert.equal(inbox.body.incoming.length, 1);
    assert.equal(inbox.body.incoming[0].user.username, names.alice);
    assert.equal((await alice.call('/v1/friends')).body.outgoing.length, 1);

    const accepted = await bob.call(`/v1/friends/requests/${inbox.body.incoming[0].id}/accept`, { method: 'POST' });
    assert.equal(accepted.status, 200);
    assert.equal(accepted.body.relationship, 'friends');
    assert.deepEqual((await alice.call('/v1/friends')).body.friends.map((f) => f.username), [names.bob]);
    assert.equal((await alice.call(`/v1/users/${names.bob}`)).body.relationship, 'friends');
  });

  test('only the addressee can accept', async () => {
    const sent = await carol.call('/v1/friends/requests', { method: 'POST', body: { username: names.bob } });
    assert.equal((await carol.call(`/v1/friends/requests/${sent.body.friendshipId}/accept`, { method: 'POST' })).status, 404);
    await carol.call(`/v1/friends/${sent.body.id}`, { method: 'DELETE' });
  });

  test('asking someone who already asked you makes you friends', async () => {
    await carol.call('/v1/friends/requests', { method: 'POST', body: { username: names.alice } });
    const res = await alice.call('/v1/friends/requests', { method: 'POST', body: { username: names.carol } });
    assert.equal(res.body.relationship, 'friends');
  });

  test('decline, then the other player may ask again', async () => {
    const sent = await bob.call('/v1/friends/requests', { method: 'POST', body: { username: names.carol } });
    assert.equal((await carol.call(`/v1/friends/requests/${sent.body.friendshipId}/decline`, { method: 'POST' })).status, 204);
    assert.equal((await bob.call(`/v1/users/${names.carol}`)).body.relationship, 'none');
    assert.equal((await bob.call('/v1/friends/requests', { method: 'POST', body: { username: names.carol } })).body.relationship, 'outgoing');
  });

  test('unfriend and cancel', async () => {
    const bobProfile = (await alice.call(`/v1/users/${names.bob}`)).body;
    assert.equal((await alice.call(`/v1/friends/${bobProfile.id}`, { method: 'DELETE' })).status, 204);
    assert.equal((await alice.call(`/v1/users/${names.bob}`)).body.relationship, 'none');
    assert.equal((await alice.call(`/v1/friends/${bobProfile.id}`, { method: 'DELETE' })).status, 404);
  });

  test('yourself and unknown players are refused', async () => {
    assert.equal((await alice.call('/v1/friends/requests', { method: 'POST', body: { username: names.alice } })).status, 400);
    assert.equal((await alice.call('/v1/friends/requests', { method: 'POST', body: { username: 'nobody_here_123' } })).status, 404);
  });

  test('every friendship change wrote an outbox event', async () => {
    const { rows } = await h.db.query(
      `SELECT event_type, count(*)::int AS n FROM outbox_events
        WHERE aggregate_type = 'friendship' AND aggregate_id IN (
          SELECT id FROM friendships WHERE requester_id IN (SELECT id FROM users WHERE username = ANY($1)))
        GROUP BY event_type`,
      [[names.alice, names.bob, names.carol]],
    );
    const counts = Object.fromEntries(rows.map((r) => [r.event_type, r.n]));
    for (const type of ['friend.requested', 'friend.accepted', 'friend.declined', 'friend.removed']) assert.ok(counts[type] >= 1, type);
  });
});

describe('send by username', { skip }, () => {
  test('a claimed username resolves to that player wallet; unknown names and wallet-less players are 404', async () => {
    const name = uniqueName('pay');
    const payee = h.player();
    assert.equal((await payee.claim(name)).status, 200);
    const r = await alice.call(`/v1/users/${name}/wallet`);
    assert.equal(r.status, 200);
    assert.deepEqual(r.body, { username: name, address: payee.wallet.address.toLowerCase() });
    assert.equal((await alice.call(`/v1/users/${uniqueName('nobody')}/wallet`)).status, 404);
    assert.equal((await alice.call(`/v1/users/${name}/wallet`, { auth: false })).status, 401);
  });
});
