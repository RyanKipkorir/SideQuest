/**
 * Integration test: the real API process against a real Neon branch (DATABASE_URL from `neon env pull`).
 * Tokens are signed here with a throwaway RS256 key served from a local JWKS endpoint, so the full
 * verify → upsert → optimistic-concurrency → outbox path runs without a Dynamic login.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { after, before, test } from 'node:test';
import { SignJWT, exportJWK, generateKeyPair } from 'jose';
import pg from 'pg';

const ENV_ID = 'test-env-00000000';
const ISSUER = `app.dynamicauth.com/${ENV_ID}`;
const SUB = `test-${randomUUID()}`;
const WALLET = '0x' + 'ab'.repeat(20);
const skip = !process.env.DATABASE_URL && 'DATABASE_URL not set (run `neon env pull`)';

let jwksServer, api, baseUrl, privateKey, db;

const listen = (server) => new Promise((r) => server.listen(0, '127.0.0.1', () => r(server.address().port)));

async function token({ scope = 'user:basic', issuer = ISSUER, exp = '5m', sub = SUB } = {}) {
  return new SignJWT({
    scope,
    environment_id: ENV_ID,
    verified_credentials: [{ format: 'blockchain', address: WALLET.toUpperCase().replace('0X', '0x'), chain: 'eip155', wallet_name: 'dynamicwaas' }],
  })
    .setProtectedHeader({ alg: 'RS256', kid: 'test-key' })
    .setSubject(sub)
    .setIssuer(issuer)
    .setIssuedAt()
    .setExpirationTime(exp)
    .sign(privateKey);
}

const call = async (path, { method = 'GET', auth, body, headers = {} } = {}) => {
  const res = await fetch(baseUrl + path, {
    method,
    headers: { ...(auth ? { authorization: `Bearer ${auth}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json().catch(() => null) };
};

before(async () => {
  if (skip) return;
  const keys = await generateKeyPair('RS256');
  privateKey = keys.privateKey;
  const jwk = { ...(await exportJWK(keys.publicKey)), kid: 'test-key', alg: 'RS256', use: 'sig' };
  jwksServer = createServer((_, res) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ keys: [jwk] })));
  const jwksPort = await listen(jwksServer);

  const probe = createServer();
  const port = await listen(probe);
  await new Promise((r) => probe.close(r));
  baseUrl = `http://127.0.0.1:${port}`;

  api = spawn(process.execPath, ['dist/main.js'], {
    env: { ...process.env, NODE_ENV: 'test', PORT: String(port), DYNAMIC_ENVIRONMENT_ID: ENV_ID, TEST_JWKS_URL: `http://127.0.0.1:${jwksPort}/jwks` },
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(baseUrl + '/health')).ok) break;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  db = new pg.Client({ connectionString: (process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL).replace('sslmode=require', 'sslmode=verify-full') });
  await db.connect();
});

after(async () => {
  if (skip) return;
  // Leave the branch as we found it.
  await db.query(`DELETE FROM outbox_events WHERE aggregate_id IN (SELECT id FROM users WHERE dynamic_user_id = $1)`, [SUB]);
  await db.query(`DELETE FROM player_progress WHERE user_id IN (SELECT id FROM users WHERE dynamic_user_id = $1)`, [SUB]);
  await db.query(`DELETE FROM users WHERE dynamic_user_id = $1`, [SUB]);
  await db.end();
  api?.kill();
  jwksServer?.close();
});

test('health reports the database and migration', { skip }, async () => {
  const { status, body } = await call('/health');
  assert.equal(status, 200);
  assert.equal(body.db.ok, true);
  assert.match(body.db.migration, /^\d{4}$/);
  assert.ok(body.db.postgis, 'PostGIS is enabled');
});

test('rejects missing, unscoped, wrong-issuer and expired tokens', { skip }, async () => {
  assert.equal((await call('/v1/me')).status, 401);
  assert.equal((await call('/v1/me', { auth: await token({ scope: 'requiresAdditionalAuth' }) })).status, 401);
  assert.equal((await call('/v1/me', { auth: await token({ issuer: 'app.dynamicauth.com/someone-else' }) })).status, 401);
  assert.equal((await call('/v1/me', { auth: await token({ exp: Math.floor(Date.now() / 1000) - 60 }) })).status, 401);
});

let me;
test('GET /v1/me creates the player on first call and is stable after', { skip }, async () => {
  const first = await call('/v1/me', { auth: await token() });
  assert.equal(first.status, 200);
  me = first.body;
  assert.equal(me.username, null);
  assert.equal(me.level, 1);
  assert.equal(me.peakLevel, 1);
  assert.equal(me.walletAddress, WALLET, 'wallet comes from verified credentials, lowercased');
  const again = await call('/v1/me', { auth: await token() });
  assert.equal(again.body.id, me.id);
  assert.equal(again.body.version, me.version);
});

test('PATCH /v1/me uses optimistic concurrency and validates with the shared schema', { skip }, async () => {
  const auth = await token();
  const ok = await call('/v1/me', { method: 'PATCH', auth, headers: { 'if-match': String(me.version) }, body: { country: 'ke', displayName: 'Test Quester' } });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.country, 'KE');
  assert.equal(ok.body.version, me.version + 1);

  const stale = await call('/v1/me', { method: 'PATCH', auth, headers: { 'if-match': String(me.version) }, body: { country: 'TZ' } });
  assert.equal(stale.status, 409, 'stale write is rejected');

  const noVersion = await call('/v1/me', { method: 'PATCH', auth, body: { country: 'TZ' } });
  assert.equal(noVersion.status, 412);

  const bad = await call('/v1/me', { method: 'PATCH', auth, headers: { 'if-match': String(ok.body.version) }, body: { country: 'Kenya' } });
  assert.equal(bad.status, 400);
  const unknown = await call('/v1/me', { method: 'PATCH', auth, headers: { 'if-match': String(ok.body.version) }, body: { username: 'sneaky' } });
  assert.equal(unknown.status, 400, 'username cannot be set through profile update');
});

test('every write left an outbox event in the same transaction', { skip }, async () => {
  const { rows } = await db.query(`SELECT event_type FROM outbox_events WHERE aggregate_id = $1 ORDER BY seq`, [me.id]);
  assert.deepEqual(rows.map((r) => r.event_type), ['user.created', 'user.updated']);
});

test('usernames are permanent once claimed (database trigger)', { skip }, async () => {
  await db.query(`UPDATE users SET username = $2 WHERE id = $1`, [me.id, `t_${me.id.slice(0, 8)}`]);
  await assert.rejects(db.query(`UPDATE users SET username = 'changed_name' WHERE id = $1`, [me.id]), /username is permanent/);
});

test('daily step goal: defaults to 10,000, saves on the account, and stays within range', { skip }, async () => {
  const auth = await token();
  const cur = await call('/v1/me', { auth });
  assert.equal(cur.body.stepGoal, 10000);
  const set = await call('/v1/me', { method: 'PATCH', auth, headers: { 'if-match': String(cur.body.version) }, body: { stepGoal: 7500 } });
  assert.equal(set.status, 200);
  assert.equal(set.body.stepGoal, 7500);
  assert.equal(set.body.country, cur.body.country, 'other fields are left alone');
  for (const stepGoal of [999, 50001, 8000.5, '8000']) {
    const bad = await call('/v1/me', { method: 'PATCH', auth, headers: { 'if-match': String(set.body.version) }, body: { stepGoal } });
    assert.equal(bad.status, 400, `stepGoal ${stepGoal} is refused`);
  }
  assert.equal((await call('/v1/me', { auth })).body.stepGoal, 7500);
});
