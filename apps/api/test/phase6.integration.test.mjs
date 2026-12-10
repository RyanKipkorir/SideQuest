import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { skip, startHarness, uniqueName } from './harness.mjs';

/** Phase 6: rate limits at their real values (no test multiplier), readiness, and staff admin tools. */
describe('rate limits', { skip }, () => {
  let h, p;
  before(async () => {
    if (skip) return;
    h = await startHarness({ RATE_LIMIT_MULTIPLIER: '1' });
    p = h.player();
  });
  after(async () => {
    if (!skip) await h.stop();
  });

  test('the username challenge allows 10 a minute, then 429 with Retry-After', async () => {
    const statuses = [];
    let last;
    for (let i = 0; i < 11; i++) {
      last = await fetch(`${h.baseUrl}/v1/me/username/challenge`, {
        method: 'POST',
        headers: { authorization: `Bearer ${await p.token()}`, 'content-type': 'application/json' },
        body: JSON.stringify({ username: uniqueName('rl'), address: p.wallet.address }),
      });
      statuses.push(last.status);
    }
    assert.ok(statuses.slice(0, 10).every((s) => s !== 429), `first ten were ${statuses.slice(0, 10)}`);
    assert.equal(statuses[10], 429);
    assert.ok(Number(last.headers.get('retry-after')) > 0);
  });

  test("another player's limit is separate", async () => {
    const q = h.player();
    const r = await q.call('/v1/me/username/challenge', { method: 'POST', body: { username: uniqueName('rl'), address: q.wallet.address } });
    assert.notEqual(r.status, 429);
  });

  test('health checks are never limited', async () => {
    const results = await Promise.all(Array.from({ length: 130 }, () => fetch(`${h.baseUrl}/health`).then((r) => r.status)));
    assert.ok(results.every((s) => s === 200), `got ${[...new Set(results)]}`);
  });
});

describe('readiness and admin tools', { skip }, () => {
  let h, admin, mod, player, outsider, adminId, playerId;
  const playerName = uniqueName('pl');
  const modName = uniqueName('md');
  before(async () => {
    if (skip) return;
    h = await startHarness();
    [admin, mod, player, outsider] = [h.player(), h.player(), h.player(), h.player()];
    adminId = (await admin.call('/v1/me')).body.id;
    await admin.claim(uniqueName('ad'));
    await mod.claim(modName);
    await player.claim(playerName);
    playerId = (await player.call('/v1/me')).body.id;
    await h.db.query(`INSERT INTO staff_users (user_id, role) VALUES ($1, 'admin')`, [adminId]);
  });
  after(async () => {
    if (!skip) await h.stop();
  });

  test('ready reports the database and Arc separately', async () => {
    const r = await fetch(`${h.baseUrl}/health/ready`).then(async (res) => ({ status: res.status, body: await res.json() }));
    assert.equal(r.status, 200);
    assert.equal(r.body.db.ok, true);
    assert.equal(typeof r.body.arc.ok, 'boolean');
  });

  test('non-staff are refused everywhere', async () => {
    for (const path of ['/v1/admin/metrics', '/v1/admin/audit', '/v1/admin/users?q=pl', '/v1/admin/staff']) {
      assert.equal((await outsider.call(path)).status, 403, path);
    }
  });

  test('an admin grants a moderator by username; moderators read but cannot suspend', async () => {
    const g = await admin.call('/v1/admin/staff', { method: 'POST', body: { username: modName, role: 'moderator' } });
    assert.equal(g.status, 200);
    assert.equal(g.body.staffRole, 'moderator');
    assert.equal((await mod.call('/v1/admin/metrics')).status, 200);
    assert.equal((await mod.call(`/v1/admin/users/${playerId}/status`, { method: 'POST', body: { status: 'suspended', reason: 'testing' } })).status, 403);
    assert.equal((await mod.call('/v1/admin/staff', { method: 'POST', body: { username: playerName, role: 'admin' } })).status, 403);
    assert.ok((await admin.call('/v1/admin/staff')).body.some((s) => s.username === modName));
  });

  test('find a player, suspend them (they are locked out), reinstate them; all audited', async () => {
    const found = await admin.call(`/v1/admin/users?q=${playerName}`);
    assert.equal(found.body[0].id, playerId);
    const s = await admin.call(`/v1/admin/users/${playerId}/status`, { method: 'POST', body: { status: 'suspended', reason: 'spam reports' } });
    assert.equal(s.body.status, 'suspended');
    assert.equal((await player.call('/v1/me')).status, 403);
    await admin.call(`/v1/admin/users/${playerId}/status`, { method: 'POST', body: { status: 'active', reason: 'appeal accepted' } });
    assert.equal((await player.call('/v1/me')).status, 200);
    const audit = await admin.call(`/v1/admin/audit?targetId=${playerId}`);
    assert.deepEqual(audit.body.map((a) => a.action), ['user.reinstated', 'user.suspended']);
    assert.equal(audit.body[1].details.reason, 'spam reports');
  });

  test('admins cannot change themselves, and staff must lose the role before suspension', async () => {
    assert.equal((await admin.call(`/v1/admin/users/${adminId}/status`, { method: 'POST', body: { status: 'suspended', reason: 'oops' } })).status, 409);
    assert.equal((await admin.call(`/v1/admin/staff/${adminId}`, { method: 'DELETE' })).status, 409);
    const modId = (await mod.call('/v1/me')).body.id;
    assert.equal((await admin.call(`/v1/admin/users/${modId}/status`, { method: 'POST', body: { status: 'suspended', reason: 'testing' } })).status, 409);
    assert.equal((await admin.call(`/v1/admin/staff/${modId}`, { method: 'DELETE' })).status, 204);
    assert.equal((await mod.call('/v1/admin/metrics')).status, 403);
  });

  test('metrics count requests by status and route pattern, never by id', async () => {
    const m = (await admin.call('/v1/admin/metrics')).body;
    assert.ok(m.requests > 0);
    assert.ok(m.byStatus['2xx'] > 0);
    assert.ok(m.slowestRoutes.every((r) => !r.route.includes(playerId)));
  });
});
