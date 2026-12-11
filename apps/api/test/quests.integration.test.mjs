import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { ARC_TESTNET_DEPLOYMENT } from '@sidequest/shared';
import { allowedTypes, contractAddresses } from '../../verifier-signer/src/policy.mjs';
import { createSignerServer } from '../../verifier-signer/src/server.mjs';
import { skip, startHarness, uniqueName } from './harness.mjs';

const quest = {
  title: 'Karura waterfall run',
  description: 'Reach the waterfall viewpoint.',
  difficulty: 'moderate',
  area: 'Karura Forest',
  lat: -1.2389,
  lng: 36.8326,
  radiusM: 80,
  payoutModel: 1,
  maxWinners: 3,
  entryFeeUsdc: 0,
  prizePoolUsdc: 3,
  durationHours: 48,
};

describe('on-chain quests switched off', { skip }, () => {
  let h, p;
  before(async () => {
    if (skip) return;
    h = await startHarness();
    p = h.player();
  });
  after(async () => {
    if (!skip) await h.stop();
  });

  test('config says off and create is refused without moving anything', async () => {
    assert.equal((await p.call('/v1/quests/chain/config', { auth: false })).body.enabled, false);
    assert.equal((await p.call('/v1/quests/chain', { method: 'POST', body: quest })).status, 503);
  });

  test('ranked shares must cover every place and add up to 100%', async () => {
    const bad = await p.call('/v1/quests/chain', { method: 'POST', body: { ...quest, payoutModel: 2, rankSplitBps: [6000, 3000] } });
    assert.equal(bad.status, 400);
  });

  test('map checkpoints are accepted on the way to the finish, and checked', async () => {
    const cps = [{ name: 'Bridge', lat: -1.25, lng: 36.8 }, { name: 'Waterfall', lat: -1.24, lng: 36.81 }];
    // Valid checkpoints pass validation (then the switched-off server answers 503).
    assert.equal((await p.call('/v1/quests/chain', { method: 'POST', body: { ...quest, checkpoints: cps } })).status, 503);
    const bad = await p.call('/v1/quests/chain', { method: 'POST', body: { ...quest, checkpoints: [{ name: 'X', lat: 200, lng: 0 }] } });
    assert.equal(bad.status, 400);
    const tooMany = Array.from({ length: 11 }, (_, i) => ({ name: `Stop ${i}`, lat: -1.2, lng: 36.8 }));
    assert.equal((await p.call('/v1/quests/chain', { method: 'POST', body: { ...quest, checkpoints: tooMany } })).status, 400);
  });

  test('lists nothing yet', async () => {
    const r = await p.call('/v1/quests/chain');
    assert.equal(r.status, 200);
    assert.ok(Array.isArray(r.body));
  });
});

describe('on-chain quests with a local test signer (needs Arc Testnet RPC)', { skip }, () => {
  let h, signer, adult, teen;
  const TOKEN = randomBytes(24).toString('hex');
  // Test-only key: NOT Authority.verifier(), so permits must be refused and nothing is stored.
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
    adult = h.player();
    teen = h.player();
    assert.equal((await adult.claim(uniqueName('qa'))).status, 200);
    assert.equal((await teen.claim(uniqueName('qt'))).status, 200);
  });
  after(async () => {
    if (skip) return;
    await h.stop();
    signer.close();
  });

  test('config says on', async () => {
    assert.equal((await adult.call('/v1/quests/chain/config', { auth: false })).body.enabled, true);
  });

  test('money quests need an adult creator', async () => {
    assert.equal((await adult.call('/v1/quests/chain', { method: 'POST', body: quest })).status, 403); // no birth date yet
    const y = new Date().getFullYear();
    assert.equal((await teen.call('/v1/me/birth-date', { method: 'PUT', body: { birthDate: `${y - 15}-01-01` } })).status, 200);
    assert.equal((await teen.call('/v1/quests/chain', { method: 'POST', body: quest })).status, 403);
  });

  test('an unrecognised verifier key is refused and the draft is not kept', async () => {
    const y = new Date().getFullYear();
    assert.equal((await adult.call('/v1/me/birth-date', { method: 'PUT', body: { birthDate: `${y - 30}-01-01` } })).status, 200);
    const r = await adult.call('/v1/quests/chain', { method: 'POST', body: quest });
    assert.equal(r.status, 503);
    assert.match(r.body.message, /not switched on/);
    assert.equal((await adult.call('/v1/quests/chain?filter=mine')).body.length, 0);
  });

  test('a prize above every tier cap is refused before signing', async () => {
    const r = await adult.call('/v1/quests/chain', { method: 'POST', body: { ...quest, prizePoolUsdc: 49_000 } });
    assert.equal(r.status, 422);
  });
});
