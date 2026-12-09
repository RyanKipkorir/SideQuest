import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { skip, startHarness, uniqueName } from './harness.mjs';

// Dynamic environments can issue "minified" tokens that carry credential hashes instead of the wallet
// list. The username claim must still work: the app sends the address, the signature proves it.
let h, mini, other;
before(async () => {
  if (skip) return;
  h = await startHarness();
  mini = h.player({ minified: true });
  other = h.player({ minified: true });
});
after(async () => {
  if (!skip) await h.stop();
});

describe('minified sign-in tokens', { skip }, () => {
  test('no wallet in the token and none sent → 422', async () => {
    const me = await mini.call('/v1/me');
    assert.equal(me.body.walletAddress, null);
    const res = await mini.call('/v1/me/username/challenge', { method: 'POST', body: { username: uniqueName('m') } });
    assert.equal(res.status, 422);
  });

  test('a wallet you do not control cannot be linked: the signature fails', async () => {
    const name = uniqueName('steal');
    const ch = await other.call('/v1/me/username/challenge', { method: 'POST', body: { username: name, address: mini.wallet.address } });
    assert.equal(ch.status, 200);
    const signature = await other.wallet.signMessage({ message: ch.body.message });
    const res = await other.call('/v1/me/username', { method: 'POST', body: { challengeId: ch.body.challengeId, signature } });
    assert.equal(res.status, 400);
    assert.equal((await other.call('/v1/me')).body.walletAddress, null);
  });

  test('sending the address and signing links the wallet and claims the name', async () => {
    const name = uniqueName('mini');
    const res = await mini.claim(name);
    assert.equal(res.status, 200);
    assert.equal(res.body.username, name);
    assert.equal(res.body.walletAddress, mini.wallet.address.toLowerCase());
  });

  test('that wallet is now taken for any other account', async () => {
    const res = await other.call('/v1/me/username/challenge', { method: 'POST', body: { username: uniqueName('x'), address: mini.wallet.address } });
    assert.equal(res.status, 409);
  });
});
