import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { skip, startHarness, uniqueName } from './harness.mjs';

let h, alice, bob, carol;

before(async () => {
  if (skip) return;
  h = await startHarness({ PUSH_DISABLED: 'true' });
  alice = h.player();
  bob = h.player();
  carol = h.player();
  for (const p of [alice, bob, carol]) assert.equal((await p.claim(uniqueName('sf'))).status, 200);
  const bobName = (await bob.call('/v1/me')).body.username;
  const req = await alice.call('/v1/friends/requests', { method: 'POST', body: { username: bobName } });
  assert.equal(req.status, 200);
  assert.equal((await bob.call(`/v1/friends/requests/${req.body.friendshipId}/accept`, { method: 'POST' })).status, 200);
});
after(async () => {
  if (!skip) await h.stop();
});

describe('emergency contacts and SOS', { skip }, () => {
  test('starts empty', async () => {
    const r = await alice.call('/v1/me/emergency-contacts');
    assert.equal(r.status, 200);
    assert.deepEqual(r.body, { contact: null, friend: null });
  });

  test('only an accepted friend can be the trusted friend', async () => {
    const carolId = (await carol.call('/v1/me')).body.id;
    const r = await alice.call('/v1/me/emergency-contacts', { method: 'PUT', body: { contact: null, friendUserId: carolId } });
    assert.equal(r.status, 422);
  });

  test('saves one contact and one friend', async () => {
    const bobMe = (await bob.call('/v1/me')).body;
    const r = await alice.call('/v1/me/emergency-contacts', {
      method: 'PUT',
      body: { contact: { name: 'Mum', phone: '+254 700 000 000', relation: 'Parent' }, friendUserId: bobMe.id },
    });
    assert.equal(r.status, 200);
    assert.equal(r.body.contact.name, 'Mum');
    assert.equal(r.body.friend.username, bobMe.username);
    const bad = await alice.call('/v1/me/emergency-contacts', { method: 'PUT', body: { contact: { name: 'X', phone: 'call me' }, friendUserId: null } });
    assert.equal(bad.status, 400);
  });

  test('push tokens must look like Expo tokens', async () => {
    assert.equal((await bob.call('/v1/me/push-token', { method: 'POST', body: { token: 'ExponentPushToken[test-abc]', platform: 'android' } })).status, 204);
    assert.equal((await bob.call('/v1/me/push-token', { method: 'POST', body: { token: 'nope', platform: 'android' } })).status, 400);
  });

  test('SOS alerts the trusted friend and returns the contact; resolving tells them', async () => {
    const r = await alice.call('/v1/sos', { method: 'POST', body: { lat: -1.2921, lng: 36.8219, accuracyM: 12 } });
    assert.equal(r.status, 200);
    assert.equal(r.body.friendsAlerted, 1);
    assert.equal(r.body.pushesSent, 0); // PUSH_DISABLED in tests
    assert.equal(r.body.contact.phone, '+254 700 000 000');
    const inbox = (await bob.call('/v1/me/notifications')).body;
    const sos = inbox.find((n) => n.kind === 'sos');
    assert.ok(sos);
    assert.equal(sos.data.lat, -1.2921);
    assert.equal((await carol.call('/v1/me/notifications')).body.filter((n) => n.kind === 'sos').length, 0);

    assert.equal((await carol.call(`/v1/sos/${r.body.id}/resolve`, { method: 'POST' })).status, 404);
    assert.equal((await alice.call(`/v1/sos/${r.body.id}/resolve`, { method: 'POST' })).status, 204);
    assert.ok((await bob.call('/v1/me/notifications')).body.some((n) => n.kind === 'sos.resolved'));
  });
});
