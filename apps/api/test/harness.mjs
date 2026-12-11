/**
 * Test harness: starts the real API (dist/main.js) against the Neon branch in DATABASE_URL, with a local
 * JWKS so tests can sign Dynamic-shaped access tokens. Tracks every subject it mints and deletes their rows.
 */
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { SignJWT, exportJWK, generateKeyPair } from 'jose';
import pg from 'pg';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';

export const ENV_ID = 'test-env-00000000';
export const ISSUER = `app.dynamicauth.com/${ENV_ID}`;
export const skip = !process.env.DATABASE_URL && 'DATABASE_URL not set (run `neon env pull`)';

const listen = (server) => new Promise((r) => server.listen(0, '127.0.0.1', () => r(server.address().port)));

/** `env`: overrides for the API process (e.g. to run payments in chain mode against a local signer). */
export async function startHarness(env = {}) {
  const keys = await generateKeyPair('RS256');
  const jwk = { ...(await exportJWK(keys.publicKey)), kid: 'test-key', alg: 'RS256', use: 'sig' };
  const jwksServer = createServer((_, res) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ keys: [jwk] })));
  const jwksPort = await listen(jwksServer);
  const probe = createServer();
  const port = await listen(probe);
  await new Promise((r) => probe.close(r));
  const baseUrl = `http://127.0.0.1:${port}`;

  const api = spawn(process.execPath, ['dist/main.js'], {
    env: { ...process.env, NODE_ENV: 'test', KES_PER_USD_FIXED: '129.25', PAYMENT_VAULT_ADDRESS: '', DEPOSIT_ESCROW_ADDRESS: '', AUTHORITY_ADDRESS: '', VERIFIER_SIGNER_URL: '', QUEST_REGISTRY_ADDRESS: '', QUEST_VAULT_ADDRESS: '', COMPLETION_ATTESTOR_ADDRESS: '', QUEST_MODERATION_ADDRESS: '', INDEXER_ENABLED: 'false', RATE_LIMIT_MULTIPLIER: '100', ...env, PORT: String(port), DYNAMIC_ENVIRONMENT_ID: ENV_ID, TEST_JWKS_URL: `http://127.0.0.1:${jwksPort}/jwks` },
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  for (let i = 0; i < 90; i++) {
    try {
      if ((await fetch(baseUrl + '/health')).ok) break;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  const db = new pg.Client({ connectionString: (process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL).replace('sslmode=require', 'sslmode=verify-full') });
  await db.connect();
  const subjects = [];

  /** A fresh player: their own Dynamic subject and a real secp256k1 wallet that can sign. */
  /** `minified`: a token like Dynamic's minified JWTs, with credential hashes instead of the wallet list. */
  function player({ minified = false } = {}) {
    const sub = `test-${randomUUID()}`;
    subjects.push(sub);
    const wallet = privateKeyToAccount(generatePrivateKey());
    const token = (opts = {}) =>
      new SignJWT({
        scope: opts.scope ?? 'user:basic',
        environment_id: ENV_ID,
        ...(minified
          ? { verifiedCredentialsHashes: { blockchain: 'hash' } }
          : { verified_credentials: [{ format: 'blockchain', address: wallet.address, chain: 'eip155', wallet_name: 'dynamicwaas' }] }),
      })
        .setProtectedHeader({ alg: 'RS256', kid: 'test-key' })
        .setSubject(opts.sub ?? sub)
        .setIssuer(opts.issuer ?? ISSUER)
        .setIssuedAt()
        .setExpirationTime(opts.exp ?? '5m')
        .sign(keys.privateKey);
    const call = async (path, { method = 'GET', body, headers = {}, auth = true } = {}) => {
      const res = await fetch(baseUrl + path, {
        method,
        headers: { ...(auth ? { authorization: `Bearer ${await token()}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}), ...headers },
        body: body ? JSON.stringify(body) : undefined,
      });
      return { status: res.status, body: await res.json().catch(() => null) };
    };
    /** The full claim: challenge → wallet signs the exact message → submit. */
    const claim = async (username, { sendAddress = minified } = {}) => {
      const ch = await call('/v1/me/username/challenge', { method: 'POST', body: { username, ...(sendAddress ? { address: wallet.address } : {}) } });
      if (ch.status !== 200) return ch;
      const signature = await wallet.signMessage({ message: ch.body.message });
      return call('/v1/me/username', { method: 'POST', body: { challengeId: ch.body.challengeId, signature } });
    };
    return { sub, wallet, token, call, claim };
  }

  async function stop() {
    const ids = `SELECT id FROM users WHERE dynamic_user_id = ANY($1)`;
    // Phase 2: merchants the test players belong to, with everything hanging off them.
    const merchants = `SELECT merchant_id FROM merchant_members WHERE user_id IN (${ids})`;
    // Phase 3: orders by or to the test players, and live location.
    const orders = `SELECT id FROM orders WHERE user_id IN (${ids}) OR merchant_id IN (${merchants})`;
    await db.query(`DELETE FROM notifications WHERE user_id IN (${ids}) OR merchant_id IN (${merchants})`, [subjects]);
    await db.query(`DELETE FROM order_payments WHERE order_id IN (${orders})`, [subjects]);
    await db.query(`DELETE FROM chain_events WHERE order_id IN (${orders})`, [subjects]);
    await db.query(`DELETE FROM merchant_transactions WHERE order_id IN (${orders})`, [subjects]);
    await db.query(`DELETE FROM outbox_events WHERE aggregate_id IN (${orders})`, [subjects]);
    await db.query(`DELETE FROM orders WHERE id IN (${orders})`, [subjects]);
    await db.query(`DELETE FROM idempotency_keys WHERE user_id IN (${ids})`, [subjects]);
    await db.query(`DELETE FROM location_shares WHERE owner_id IN (${ids}) OR viewer_id IN (${ids})`, [subjects]);
    await db.query(`DELETE FROM live_locations WHERE user_id IN (${ids})`, [subjects]);
    await db.query(`DELETE FROM emergency_contacts WHERE user_id IN (${ids}) OR friend_user_id IN (${ids})`, [subjects]);
    await db.query(`DELETE FROM push_tokens WHERE user_id IN (${ids})`, [subjects]);
    await db.query(`DELETE FROM sos_alerts WHERE user_id IN (${ids})`, [subjects]);
    await db.query(`DELETE FROM flow_webhook_events WHERE flow_id IN (SELECT flow_id FROM flow_payins WHERE user_id IN (${ids}))`, [subjects]);
    await db.query(`DELETE FROM flow_payins WHERE user_id IN (${ids})`, [subjects]);
    const cq = `SELECT id FROM chain_quests WHERE creator_id IN (${ids})`;
    await db.query(`DELETE FROM vouchers WHERE quest_id IN (${cq}) OR user_id IN (${ids})`, [subjects]);
    await db.query(`DELETE FROM quest_voucher_offers WHERE quest_id IN (${cq})`, [subjects]);
    await db.query(`DELETE FROM chain_quest_checkins WHERE quest_id IN (${cq}) OR user_id IN (${ids})`, [subjects]);
    await db.query(`DELETE FROM chain_quest_checkpoints WHERE quest_id IN (${cq})`, [subjects]);
    await db.query(`DELETE FROM chain_quest_events WHERE quest_id IN (${cq})`, [subjects]);
    await db.query(`DELETE FROM chain_quest_entries WHERE quest_id IN (${cq}) OR user_id IN (${ids})`, [subjects]);
    await db.query(`DELETE FROM chain_quests WHERE creator_id IN (${ids})`, [subjects]);
    await db.query(
      `DELETE FROM outbox_events WHERE aggregate_id IN (${merchants})
          OR aggregate_id IN (SELECT id FROM merchant_locations WHERE merchant_id IN (${merchants}))
          OR aggregate_id IN (SELECT id FROM listings WHERE merchant_id IN (${merchants}))`,
      [subjects],
    );
    await db.query(`DELETE FROM audit_log WHERE actor_id IN (${ids}) OR target_id IN (${merchants})`, [subjects]);
    await db.query(`DELETE FROM listing_options WHERE listing_id IN (SELECT id FROM listings WHERE merchant_id IN (${merchants}))`, [subjects]);
    await db.query(`DELETE FROM listings WHERE merchant_id IN (${merchants})`, [subjects]);
    await db.query(`DELETE FROM merchant_locations WHERE merchant_id IN (${merchants})`, [subjects]);
    const { rows: m } = await db.query(merchants, [subjects]);
    const mids = m.map((r) => r.merchant_id);
    await db.query(`DELETE FROM merchant_fee_payments WHERE merchant_id = ANY($1::uuid[])`, [mids]);
    await db.query(`DELETE FROM merchant_invoices WHERE merchant_id = ANY($1::uuid[])`, [mids]);
    await db.query(`DELETE FROM merchant_transactions WHERE merchant_id = ANY($1::uuid[])`, [mids]);
    await db.query(`DELETE FROM outbox_events WHERE aggregate_id = ANY($1::uuid[])`, [mids]);
    await db.query(`DELETE FROM merchant_members WHERE merchant_id = ANY($1::uuid[])`, [m.map((r) => r.merchant_id)]);
    await db.query(`DELETE FROM merchants WHERE id = ANY($1::uuid[])`, [m.map((r) => r.merchant_id)]);
    await db.query(`DELETE FROM staff_users WHERE user_id IN (${ids})`, [subjects]);
    await db.query(`DELETE FROM daily_steps WHERE user_id IN (${ids})`, [subjects]);
    await db.query(`DELETE FROM outbox_events WHERE aggregate_id IN (${ids}) OR aggregate_id IN
                      (SELECT id FROM friendships WHERE requester_id IN (${ids}) OR addressee_id IN (${ids}))`, [subjects]);
    await db.query(`DELETE FROM friendships WHERE requester_id IN (${ids}) OR addressee_id IN (${ids})`, [subjects]);
    await db.query(`DELETE FROM wallet_challenges WHERE user_id IN (${ids})`, [subjects]);
    await db.query(`DELETE FROM player_progress WHERE user_id IN (${ids})`, [subjects]);
    await db.query(`DELETE FROM users WHERE dynamic_user_id = ANY($1)`, [subjects]);
    await db.end();
    api.kill();
    jwksServer.close();
  }

  return { baseUrl, db, player, stop };
}

/** Usernames unique per run so tests never collide with real players or each other. */
export const uniqueName = (prefix) => `${prefix}_${randomUUID().replace(/-/g, '').slice(0, 8)}`;
