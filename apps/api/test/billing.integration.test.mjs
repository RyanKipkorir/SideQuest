import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { createPublicClient, http, parseAbiItem } from 'viem';
import { arcTestnet } from 'viem/chains';
import { skip, startHarness } from './harness.mjs';

/**
 * Billing against the real Arc Testnet. We find a recent USDC transfer, point the treasury at its
 * recipient and treat its sender as the merchant's payout wallet, so the API's on-chain check runs
 * against a real transaction. Nothing here sends funds.
 */
const USDC = '0x3600000000000000000000000000000000000000';
let h, owner, manager, transfer, otherTransfer;
const state = {};

async function findTransfers() {
  const client = createPublicClient({ chain: arcTestnet, transport: http() });
  const head = await client.getBlockNumber();
  const logs = await client.getLogs({
    address: USDC,
    event: parseAbiItem('event Transfer(address indexed from, address indexed to, uint256 value)'),
    fromBlock: head - 150n,
    toBlock: head,
  });
  const real = logs.filter((l) => l.args.from !== '0x0000000000000000000000000000000000000000' && l.args.from !== l.args.to);
  const big = real.find((l) => l.args.value >= 1_000_000n);
  const small = real.find((l) => l.args.value < 1_000_000n && l.args.value > 0n && l.args.to === big?.args.to && l.args.from === big?.args.from)
    ?? real.find((l) => l.args.value < 1_000_000n && l.args.value > 0n);
  return { big, small };
}

// Looked up at load time, because node:test decides skips when the tests are declared.
if (!skip) {
  try {
    const found = await findTransfers();
    transfer = found.big;
    otherTransfer = found.small;
  } catch (err) {
    console.error('Arc lookup failed:', err.shortMessage ?? err.message);
  }
}

before(async () => {
  if (skip) return;
  if (transfer) process.env.SIDEQUEST_TREASURY_ADDRESS = transfer.args.to;
  h = await startHarness();
  owner = h.player();
  manager = h.player();
});
after(async () => {
  if (!skip) await h.stop();
});

describe('merchant billing', { skip }, () => {
  test('a new merchant: registration unpaid, Starter, tier table and treasury exposed', async () => {
    const res = await owner.call('/v1/merchant', { method: 'POST', body: { name: 'Billing Shop', phone: '+254 700 000 010' } });
    assert.equal(res.status, 201);
    state.merchant = res.body.merchant;
    assert.equal(state.merchant.registrationPaidAt, null);
    assert.equal(state.merchant.tier, 'starter');

    const b = await owner.call('/v1/merchant/billing');
    assert.equal(b.status, 200);
    assert.equal(b.body.registrationFeeMinor, '1000000');
    assert.equal(b.body.usdcAddress, USDC);
    assert.equal(b.body.chainId, 5042002);
    assert.deepEqual(b.body.tiers.map((t) => [t.tier, t.maxTx, t.feeMinor]), [
      ['starter', 99, '0'],
      ['bronze', 999, '1000000'],
      ['silver', 10000, '10000000'],
      ['gold', null, '100000000'],
    ]);
    assert.equal(b.body.monthTxCount, 0);
    assert.equal(b.body.invoices.length, 0, 'no finished months yet');
  });

  test('finished months are invoiced by transaction count; free months close as paid', async () => {
    // Pretend the merchant joined three months ago with 150 sales two months ago and 20 last month.
    const now = new Date();
    const month = (offset) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset, 10));
    await h.db.query('UPDATE merchants SET created_at = $2 WHERE id = $1', [state.merchant.id, month(-2)]);
    await h.db.query(
      `INSERT INTO merchant_transactions (merchant_id, amount_minor, platform_fee_minor, occurred_at)
       SELECT $1, 1000000, 3000, $2 FROM generate_series(1, 150)`,
      [state.merchant.id, month(-2)],
    );
    await h.db.query(
      `INSERT INTO merchant_transactions (merchant_id, amount_minor, platform_fee_minor, occurred_at)
       SELECT $1, 1000000, 3000, $2 FROM generate_series(1, 20)`,
      [state.merchant.id, month(-1)],
    );
    await h.db.query(
      `INSERT INTO merchant_transactions (merchant_id, amount_minor, platform_fee_minor, occurred_at, status)
       VALUES ($1, 1000000, 3000, now(), 'held'), ($1, 1000000, 3000, now(), 'refunded')`,
      [state.merchant.id],
    );
    const b = await owner.call('/v1/merchant/billing');
    assert.equal(b.status, 200);
    const [last, before] = b.body.invoices;
    assert.equal(before.tier, 'bronze');
    assert.equal(before.txCount, 150);
    assert.equal(before.amountMinor, '1000000');
    assert.equal(before.paidAt, null);
    assert.equal(last.tier, 'starter');
    assert.equal(last.amountMinor, '0');
    assert.ok(last.paidAt, 'a free month is closed straight away');
    assert.equal(b.body.tier, 'starter', 'this month follows last month');
    assert.equal(b.body.monthTxCount, 1, 'refunds do not count');
    state.bronzeInvoice = before.id;

    // Reading again does not issue duplicates.
    assert.equal((await owner.call('/v1/merchant/billing')).body.invoices.length, 2);
  });

  test('an overdue unpaid invoice is flagged', async () => {
    await h.db.query('UPDATE merchant_invoices SET due_at = now() - interval \'1 day\' WHERE id = $1', [state.bronzeInvoice]);
    const b = await owner.call('/v1/merchant/billing');
    assert.equal(b.body.invoices.find((i) => i.id === state.bronzeInvoice).overdue, true);
  });

  test('only the owner pays fees, and bad input is refused', async () => {
    await h.db.query(
      `INSERT INTO merchant_members (merchant_id, user_id, role) SELECT $1, id, 'manager' FROM users WHERE dynamic_user_id = $2`,
      [state.merchant.id, (await manager.call('/v1/me')) && manager.sub],
    );
    const hash = '0x' + 'ab'.repeat(32);
    assert.equal((await manager.call('/v1/merchant/billing/payments', { method: 'POST', body: { purpose: 'registration', txHash: hash } })).status, transfer ? 403 : 503);
    assert.equal((await owner.call('/v1/merchant/billing/payments', { method: 'POST', body: { purpose: 'registration', txHash: '0x12' } })).status, 400);
  });

  test('registration fee: verified against a real USDC transfer on Arc', { skip: !transfer && 'no recent Arc transfer found' }, async () => {
    const hash = transfer.transactionHash;
    // No payout wallet yet → we cannot tell whose transfer it is.
    const noWallet = await owner.call('/v1/merchant/billing/payments', { method: 'POST', body: { purpose: 'registration', txHash: hash } });
    assert.equal(noWallet.status, 400);

    await h.db.query('UPDATE merchants SET payout_wallet = $2 WHERE id = $1', [state.merchant.id, transfer.args.from.toLowerCase()]);
    const unknown = await owner.call('/v1/merchant/billing/payments', { method: 'POST', body: { purpose: 'registration', txHash: '0x' + '0'.repeat(63) + '1' } });
    assert.equal(unknown.status, 404);

    const res = await owner.call('/v1/merchant/billing/payments', { method: 'POST', body: { purpose: 'registration', txHash: hash } });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.ok(res.body.merchant.registrationPaidAt);
    const { rows } = await h.db.query('SELECT purpose, amount_minor::text AS amount, from_address FROM merchant_fee_payments WHERE merchant_id = $1', [state.merchant.id]);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].from_address, transfer.args.from.toLowerCase());
    assert.ok(BigInt(rows[0].amount) >= 1_000_000n);

    // Paid once; the same transaction can never pay anything else.
    assert.equal((await owner.call('/v1/merchant/billing/payments', { method: 'POST', body: { purpose: 'registration', txHash: hash } })).status, 409);
    assert.equal(
      (await owner.call('/v1/merchant/billing/payments', { method: 'POST', body: { purpose: 'subscription', invoiceId: state.bronzeInvoice, txHash: hash } })).status,
      409,
    );
  });

  test('a transfer smaller than the invoice is refused', { skip: !(transfer && otherTransfer && otherTransfer.args.to === transfer.args.to) && 'no small transfer to the same address' }, async () => {
    await h.db.query('UPDATE merchants SET payout_wallet = $2 WHERE id = $1', [state.merchant.id, otherTransfer.args.from.toLowerCase()]);
    const res = await owner.call('/v1/merchant/billing/payments', {
      method: 'POST',
      body: { purpose: 'subscription', invoiceId: state.bronzeInvoice, txHash: otherTransfer.transactionHash },
    });
    assert.equal(res.status, 400);
    assert.match(res.body.message, /short/);
  });

  test('business account: linked once, owner only, never shared', async () => {
    assert.equal((await manager.call('/v1/merchant/business-account', { method: 'POST', body: { businessAccountId: 'ba-test-1' } })).status, 403);
    const res = await owner.call('/v1/merchant/business-account', { method: 'POST', body: { businessAccountId: `ba-${state.merchant.id}` } });
    assert.equal(res.status, 200);
    assert.equal(res.body.merchant.businessAccountId, `ba-${state.merchant.id}`);
    assert.equal((await owner.call('/v1/merchant/business-account', { method: 'POST', body: { businessAccountId: 'ba-other' } })).status, 409);
  });
});
