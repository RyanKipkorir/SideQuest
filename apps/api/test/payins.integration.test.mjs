import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { after, before, describe, test } from 'node:test';
import { skip, startHarness, uniqueName } from './harness.mjs';

// A stand-in for Dynamic's server API: records the create request and answers like the docs show.
const SECRET = 'whsec_test_' + randomUUID();
let h, alice, bob, mock, created;

before(async () => {
  if (skip) return;
  mock = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      created = { url: req.url, auth: req.headers.authorization, body: JSON.parse(body || '{}') };
      res.writeHead(201, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ flow: { id: 'flow_' + randomUUID(), mode: 'payment', executionState: 'initiated', settlementState: 'none', riskState: 'unknown', expiresAt: new Date(Date.now() + 86_400_000).toISOString() } }));
    });
  });
  await new Promise((r) => mock.listen(0, '127.0.0.1', r));
  h = await startHarness({
    DYNAMIC_API_BASE: `http://127.0.0.1:${mock.address().port}/api/v0`,
    DYNAMIC_FLOW_API_TOKEN: 'dyn_test_token',
    DYNAMIC_FLOW_WEBHOOK_SECRET: SECRET,
  });
  alice = h.player();
  bob = h.player();
  for (const p of [alice, bob]) assert.equal((await p.claim(uniqueName('pi'))).status, 200);
});
after(async () => {
  if (skip) return;
  await h.stop();
  mock.close();
});

async function deliver(event, secret = SECRET) {
  const raw = JSON.stringify(event);
  const sig = 'sha256=' + createHmac('sha256', secret).update(raw).digest('hex');
  const res = await fetch(`${h.baseUrl}/v1/webhooks/dynamic-flow`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-dynamic-signature-256': sig }, body: raw });
  return res.status;
}
const evt = (flowId, axis, newState, additionalData = {}) => ({
  eventId: randomUUID(),
  eventName: `flow.${axis}.updated`,
  data: { axis, flowId, previousState: 'x', newState, timestamp: new Date().toISOString(), additionalData },
});

describe('Dynamic Flow pay-ins', { skip }, () => {
  let flowId;

  test('config says pay-in is on and lists where USDC settles', async () => {
    const r = await fetch(`${h.baseUrl}/v1/payins/config`).then((x) => x.json());
    assert.equal(r.enabled, true);
    assert.equal(r.settlementToken, 'USDC');
    assert.ok(r.sourceChains.length >= 1);
  });

  test('creating a pay-in creates a Dynamic flow that settles USDC to the player\'s own wallet', async () => {
    assert.equal((await alice.call('/v1/me/payins', { method: 'POST', body: { amountUsd: 0.5 } })).status, 422);
    const r = await alice.call('/v1/me/payins', { method: 'POST', body: { amountUsd: 25 } });
    assert.equal(r.status, 201);
    flowId = r.body.flowId;
    assert.equal(r.body.status, 'pending');
    assert.equal(r.body.amountUsd, '25.00');
    assert.match(created.url, /\/server\/[^/]+\/flow\/payment$/);
    assert.equal(created.auth, 'Bearer dyn_test_token');
    assert.equal(created.body.amount, '25.00');
    assert.equal(created.body.settlementConfig.settlements[0].symbol, 'USDC');
    assert.equal(created.body.destinationConfig.destinations[0].identifier.toLowerCase(), alice.wallet.address.toLowerCase());
  });

  test('a webhook with a bad signature is refused', async () => {
    assert.equal(await deliver(evt(flowId, 'settlement', 'completed'), 'wrong-secret'), 401);
    assert.equal((await alice.call(`/v1/me/payins/${flowId}`)).body.status, 'pending');
  });

  test('signed webhooks move the pay-in to completed, once, and never backwards', async () => {
    assert.equal(await deliver(evt(flowId, 'execution', 'source_confirmed', { txHash: '0xabc' })), 200);
    assert.equal((await alice.call(`/v1/me/payins/${flowId}`)).body.status, 'settling');
    const done = evt(flowId, 'settlement', 'completed', { settlementTxHash: '0xdef', settledAmount: { amount: '24.91' } });
    assert.equal(await deliver(done), 200);
    assert.equal(await deliver(done), 200); // a repeat delivery is a no-op
    assert.equal(await deliver(evt(flowId, 'settlement', 'settling')), 200); // late, out of order
    const r = (await alice.call(`/v1/me/payins/${flowId}`)).body;
    assert.equal(r.status, 'completed');
    assert.equal(r.settlementTxHash, '0xdef');
    assert.equal(r.settledAmount, '24.91');
    assert.equal(r.sourceTxHash, '0xabc');
  });

  test('a player sees only their own pay-ins', async () => {
    assert.equal((await bob.call(`/v1/me/payins/${flowId}`)).status, 404);
    assert.equal((await bob.call('/v1/me/payins')).body.length, 0);
    assert.equal((await alice.call('/v1/me/payins')).body.length, 1);
  });
});
