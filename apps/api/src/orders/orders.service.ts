import { ConflictException, ForbiddenException, Inject, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ARC_TESTNET_CHAIN_ID,
  DEFAULT_CANCELLATION_POLICY,
  EIP712_TYPES,
  MERCHANT_ORDER_ACTIONS,
  ORDER_KINDS,
  ORDER_STATUSES,
  PLATFORM_FEE_BPS,
  QUOTE_TTL_MIN,
  assessPayment,
  bookingCancellation,
  bookingSettlement,
  bookingUnits,
  canMerchantAct,
  formatUsdc,
  platformFee,
  statusAfterVerdict,
  toUsdcMinor,
  type CancellationPolicy,
  type CreateOrderInput,
  type MerchantOrderActionInput,
  type OrderKind,
  type OrderStatus,
  type PaymentEvent,
  type PaymentVerdict,
} from '@sidequest/shared';
import { randomBytes } from 'node:crypto';
import type pg from 'pg';
import { encodeAbiParameters, getAddress, keccak256, pad, stringToHex, type Hex } from 'viem';
import { config } from '../config';
import { encryptPaymentRef } from '../receipts/receipt-ref';
import { assertNotPaused, protocol, signForChain } from '../payments/protocol';
import { DbService, writeOutbox, type Queryable } from '../db/db.service';
import type { Membership } from '../merchants/merchants.service';
import { paymentsConfig } from '../payments/payments.config';
import { RATE_PROVIDER, type RateProvider } from '../payments/rates';
import { notify } from './notify';

export class PaymentInstruction {
  @ApiProperty({ enum: ['chain', 'simulated'], description: 'simulated: no contract is configured; no transaction is sent and no funds move' })
  mode!: 'chain' | 'simulated';
  @ApiProperty() chainId!: number;
  @ApiPropertyOptional({ nullable: true, type: String, description: 'PaymentVault (purchases) or DepositEscrow (bookings)' })
  contract!: string | null;
  @ApiProperty({ description: 'bytes32 order reference sent to the contract' }) orderRef!: string;
  @ApiProperty({ description: 'USDC 6-decimal units the wallet sends (payment + deposit)' }) amountMinor!: string;
  @ApiProperty() expiresAt!: string;
  @ApiProperty() feeBps!: number;
  @ApiProperty({ description: 'keccak256(merchant, salt): the merchant address is not shown to the payer' }) merchantCommitment!: string;
  @ApiPropertyOptional({ nullable: true, type: String, description: 'Verifier signature over the quote (chain mode)' })
  verifierSignature!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) autoReleaseAt!: string | null;
  @ApiPropertyOptional({
    nullable: true,
    type: Object,
    description: 'Chain mode, at creation: the exact EIP-712 message the verifier signed (numbers as strings). Pass it to pay()/book().',
  })
  signedTerms!: Record<string, string | number> | null;
}

export type ChainEvent = {
  name: string; contract: string; ref: string; args: Record<string, unknown>;
  txHash: string; logIndex: number; blockNumber: bigint; blockTime: Date;
};

export class SignedAttestation {
  @ApiProperty({ enum: ['release', 'refund'] }) kind!: 'release' | 'refund';
  @ApiProperty({ description: 'PaymentVault address' }) contract!: string;
  @ApiProperty({ type: Object, description: 'The exact EIP-712 message signed (numbers as strings)' }) attestation!: Record<string, string>;
  @ApiProperty() signature!: string;
  @ApiProperty() expiresAt!: string;
}

export class OrderView {
  @ApiProperty() id!: string;
  @ApiProperty({ enum: ORDER_KINDS }) kind!: OrderKind;
  @ApiProperty({ enum: ORDER_STATUSES }) status!: OrderStatus;
  @ApiProperty() title!: string;
  @ApiProperty() quantity!: number;
  @ApiProperty() merchantId!: string;
  @ApiProperty() merchantName!: string;
  @ApiProperty() locationName!: string;
  @ApiProperty({ enum: ['KES', 'USDC'] }) currency!: 'KES' | 'USDC';
  @ApiProperty({ description: 'In the listing currency, minor units' }) subtotalMinor!: string;
  @ApiPropertyOptional({ nullable: true, type: String, description: 'KES per USD used for the quote' }) rate!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) rateSource!: string | null;
  @ApiProperty({ description: 'USDC 6-decimal units' }) paymentMinor!: string;
  @ApiProperty({ description: 'Refundable deposit, USDC 6-decimal units' }) depositMinor!: string;
  @ApiProperty() amountUsdc!: string;
  @ApiProperty() feeBps!: number;
  @ApiPropertyOptional({ nullable: true, type: String }) startsAt!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) endsAt!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) freeCancelUntil!: string | null;
  @ApiPropertyOptional({ nullable: true, type: Number }) lateRefundPct!: number | null;
  @ApiPropertyOptional({ nullable: true, type: Number }) damageCapPct!: number | null;
  @ApiProperty({ description: 'USDC 6-decimal units owed back to the customer' }) refundMinor!: string;
  @ApiPropertyOptional({ nullable: true, type: String }) reviewReason!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) note!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) declineReason!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String, description: 'Merchants only: the customer’s username' }) customerUsername!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String, description: 'Merchants only: needed to release after the auto-release time' })
  releaseSalt!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String, description: 'What the contract last did with this order (held, released, refunded, funded, accepted, ...)' })
  chainState!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) chainStateTx!: string | null;
  @ApiProperty({ type: PaymentInstruction }) payment!: PaymentInstruction;
  @ApiProperty() version!: number;
  @ApiProperty() createdAt!: string;
  @ApiProperty() updatedAt!: string;
}

type OrderRow = {
  id: string; ref: string; payment_id: string; user_id: string; merchant_id: string; merchant_name: string;
  location_name: string; kind: OrderKind; status: OrderStatus; title: string; quantity: number; currency: 'KES' | 'USDC';
  subtotal_minor: string; rate_kes_per_usd_micro: string | null; rate_source: string | null; payment_minor: string;
  deposit_minor: string; amount_minor: string; fee_bps: number; quote_expires_at: Date; payout_wallet: string;
  merchant_salt: string; merchant_commitment: string; payment_mode: 'chain' | 'simulated'; contract_address: string | null;
  starts_at: Date | null; ends_at: Date | null; free_cancel_until: Date | null; late_refund_pct: number | null;
  damage_cap_pct: number | null; refund_minor: string; review_reason: string | null; note: string | null;
  decline_reason: string | null; paid_at: Date | null; customer_username: string | null; version: number;
  created_at: Date; updated_at: Date; chain_state: string | null; chain_state_tx: string | null; verifier_signature?: string | null; signed_terms?: Record<string, string | number> | null;
};

const ORDER_SELECT = `
  SELECT o.*, m.name AS merchant_name, l.name AS location_name, u.username AS customer_username
    FROM orders o
    JOIN merchants m ON m.id = o.merchant_id
    JOIN merchant_locations l ON l.id = o.location_id
    JOIN users u ON u.id = o.user_id`;

const iso = (d: Date | null) => (d ? d.toISOString() : null);

function rateString(micro: string | null) {
  if (!micro) return null;
  const n = BigInt(micro);
  return `${n / 1_000_000n}.${(n % 1_000_000n).toString().padStart(6, '0')}`.replace(/\.?0+$/, '');
}

export function merchantCommitment(payout: string, salt: Hex): Hex {
  return keccak256(encodeAbiParameters([{ type: 'address' }, { type: 'bytes32' }], [payout as Hex, salt]));
}

const POLICY = (r: { free_cancel_hours: number | null; late_refund_pct: number | null; damage_cap_pct: number | null }): CancellationPolicy => ({
  freeCancelHours: r.free_cancel_hours ?? DEFAULT_CANCELLATION_POLICY.freeCancelHours,
  lateRefundPct: r.late_refund_pct ?? DEFAULT_CANCELLATION_POLICY.lateRefundPct,
  damageCapPct: r.damage_cap_pct ?? DEFAULT_CANCELLATION_POLICY.damageCapPct,
});

@Injectable()
export class OrdersService {
  constructor(
    private readonly db: DbService,
    @Inject(RATE_PROVIDER) private readonly rates: RateProvider,
  ) {}

  toView(r: OrderRow, audience: 'player' | 'merchant'): OrderView {
    const autoRelease = r.kind === 'purchase' && r.paid_at ? new Date(r.paid_at.getTime() + paymentsConfig.autoReleaseHours() * 3_600_000) : null;
    return {
      id: r.id,
      kind: r.kind,
      status: r.status,
      title: r.title,
      quantity: r.quantity,
      merchantId: r.merchant_id,
      merchantName: r.merchant_name,
      locationName: r.location_name,
      currency: r.currency,
      subtotalMinor: String(r.subtotal_minor),
      rate: rateString(r.rate_kes_per_usd_micro),
      rateSource: r.rate_source,
      paymentMinor: String(r.payment_minor),
      depositMinor: String(r.deposit_minor),
      amountUsdc: formatUsdc(BigInt(r.amount_minor)),
      feeBps: r.fee_bps,
      startsAt: iso(r.starts_at),
      endsAt: iso(r.ends_at),
      freeCancelUntil: iso(r.free_cancel_until),
      lateRefundPct: r.late_refund_pct,
      damageCapPct: r.damage_cap_pct,
      refundMinor: String(r.refund_minor),
      reviewReason: r.review_reason,
      note: r.note,
      declineReason: r.decline_reason,
      customerUsername: audience === 'merchant' ? r.customer_username : null,
      releaseSalt: audience === 'merchant' ? r.merchant_salt : null,
      chainState: r.chain_state,
      chainStateTx: r.chain_state_tx,
      payment: {
        mode: r.payment_mode,
        chainId: ARC_TESTNET_CHAIN_ID,
        contract: r.contract_address,
        orderRef: r.ref,
        amountMinor: String(r.amount_minor),
        expiresAt: r.quote_expires_at.toISOString(),
        feeBps: r.fee_bps,
        merchantCommitment: r.merchant_commitment,
        verifierSignature: r.verifier_signature ?? null,
        autoReleaseAt: iso(autoRelease),
        signedTerms: r.signed_terms ?? null,
      },
      version: r.version,
      createdAt: r.created_at.toISOString(),
      updatedAt: r.updated_at.toISOString(),
    };
  }

  async load(q: Queryable, id: string): Promise<OrderRow | undefined> {
    const { rows } = await q.query<OrderRow>(`${ORDER_SELECT} WHERE o.id = $1`, [id]);
    return rows[0];
  }

  /** Marks unpaid orders whose quote ran out. Cheap; called before reads and by the indexer tick. */
  async expireStale(q: Queryable = this.db) {
    await q.query(`UPDATE orders SET status = 'expired' WHERE status = 'awaiting_payment' AND quote_expires_at < now() - interval '1 minute'`);
  }

  /** Creates an order or booking with a quote locked for QUOTE_TTL_MIN minutes. */
  async create(c: pg.PoolClient, user: { id: string; walletAddress: string | null }, input: CreateOrderInput): Promise<OrderView> {
    const { rows } = await c.query<{
      id: string; merchant_id: string; location_id: string; type: 'food' | 'water' | 'stay' | 'rental'; name: string;
      price_minor: string; currency: 'KES' | 'USDC'; deposit_minor: string; free_cancel_hours: number | null;
      late_refund_pct: number | null; damage_cap_pct: number | null; status: string; registration_paid_at: Date | null;
      payout_wallet: string | null; payout_wallet_verified_at: Date | null; owner_user: boolean;
    }>(
      `SELECT li.id, li.merchant_id, li.location_id, li.type, li.name, li.price_minor, li.currency, li.deposit_minor,
              li.free_cancel_hours, li.late_refund_pct, li.damage_cap_pct, m.status, m.registration_paid_at,
              m.payout_wallet, m.payout_wallet_verified_at,
              EXISTS (SELECT 1 FROM merchant_members mm WHERE mm.merchant_id = m.id AND mm.user_id = $2 AND mm.deleted_at IS NULL) AS owner_user
         FROM listings li
         JOIN merchants m ON m.id = li.merchant_id AND m.deleted_at IS NULL
         JOIN merchant_locations l ON l.id = li.location_id AND l.deleted_at IS NULL
        WHERE li.id = $1 AND li.deleted_at IS NULL AND li.active`,
      [input.listingId, user.id],
    );
    const li = rows[0];
    if (!li || li.status !== 'approved') throw new NotFoundException('That listing is not available.');
    if (li.owner_user) throw new ForbiddenException('You cannot order from your own business.');
    if (!li.payout_wallet || !li.payout_wallet_verified_at) throw new ConflictException('This business cannot take payments yet.');

    let unitPrice = BigInt(li.price_minor);
    let title = li.name;
    if (input.optionId) {
      const { rows: opt } = await c.query<{ name: string; price_minor: string | null; quantity: number | null }>(
        `SELECT name, price_minor, quantity FROM listing_options WHERE id = $1 AND listing_id = $2 AND deleted_at IS NULL`,
        [input.optionId, li.id],
      );
      if (!opt[0]) throw new NotFoundException('That option is not available.');
      if (opt[0].quantity != null && opt[0].quantity < input.quantity) throw new ConflictException('Not enough left of that option.');
      if (opt[0].price_minor != null) unitPrice = BigInt(opt[0].price_minor);
      title = `${li.name} · ${opt[0].name}`;
    }

    const kind: OrderKind = li.type === 'stay' || li.type === 'rental' ? 'booking' : 'purchase';
    let startsAt: Date | null = null;
    let endsAt: Date | null = null;
    let units = input.quantity;
    if (kind === 'booking') {
      if (!input.startsAt || !input.endsAt) throw new UnprocessableEntityException('Pick the start and end of your booking.');
      startsAt = new Date(input.startsAt);
      endsAt = new Date(input.endsAt);
      if (endsAt <= startsAt) throw new UnprocessableEntityException('The end must be after the start.');
      if (startsAt.getTime() < Date.now() - 5 * 60_000) throw new UnprocessableEntityException('The booking cannot start in the past.');
      if (endsAt.getTime() - startsAt.getTime() > 90 * 86_400_000) throw new UnprocessableEntityException('Bookings are limited to 90 days.');
      units = bookingUnits(startsAt, endsAt) * input.quantity;
      // Overlapping bookings for the same listing/option count against the option's quantity (or 1).
      const { rows: busy } = await c.query<{ n: number }>(
        `SELECT coalesce(sum(quantity), 0)::int AS n FROM orders
          WHERE listing_id = $1 AND option_id IS NOT DISTINCT FROM $2
            AND status IN ('awaiting_payment', 'paid', 'accepted', 'active', 'needs_review')
            AND starts_at < $4 AND ends_at > $3`,
        [li.id, input.optionId ?? null, startsAt, endsAt],
      );
      const { rows: cap } = input.optionId
        ? await c.query<{ quantity: number | null }>(`SELECT quantity FROM listing_options WHERE id = $1`, [input.optionId])
        : { rows: [{ quantity: 1 }] };
      const capacity = cap[0]?.quantity ?? 1;
      if (busy[0].n + input.quantity > capacity) throw new ConflictException('Those dates are already booked.');
    }

    const subtotal = unitPrice * BigInt(units);
    const rate = li.currency === 'KES' ? await this.rates.kesPerUsd() : undefined;
    const paymentMinor = toUsdcMinor(subtotal, li.currency, rate);
    const depositMinor = kind === 'booking' ? toUsdcMinor(BigInt(li.deposit_minor) * BigInt(input.quantity), li.currency, rate) : 0n;
    if (paymentMinor <= 0n) throw new UnprocessableEntityException('This listing has no price.');

    const mode = paymentsConfig.mode(kind);
    if (mode === 'chain' && !user.walletAddress) throw new ConflictException('Your wallet is still being set up. Try again in a moment.');
    if (mode === 'chain' && user.walletAddress!.toLowerCase() === li.payout_wallet.toLowerCase()) throw new ForbiddenException('You cannot pay your own payout wallet.');
    if (mode === 'chain') await assertNotPaused();
    // The quote must carry the fee Authority holds right now; it is locked per order on chain.
    const feeBps = mode === 'chain' ? await protocol.feeBps() : PLATFORM_FEE_BPS;
    const contract = kind === 'purchase' ? paymentsConfig.vault() : paymentsConfig.escrow();
    const ref = `0x${randomBytes(32).toString('hex')}` as Hex;
    const salt = `0x${randomBytes(32).toString('hex')}` as Hex;
    const payout = li.payout_wallet.toLowerCase();
    const commitment = merchantCommitment(payout, salt);
    const policy = POLICY(li);
    const freeCancelUntil = startsAt ? new Date(startsAt.getTime() - policy.freeCancelHours * 3_600_000) : null;
    const expiresAt = new Date(Date.now() + QUOTE_TTL_MIN * 60_000);

    const { rows: created } = await c.query<{ id: string }>(
      `INSERT INTO orders (ref, payment_id, user_id, merchant_id, location_id, listing_id, option_id, kind, title, quantity,
         currency, unit_price_minor, subtotal_minor, rate_kes_per_usd_micro, rate_source, payment_minor, deposit_minor,
         amount_minor, fee_bps, quote_expires_at, payout_wallet, merchant_salt, merchant_commitment, payment_mode,
         contract_address, starts_at, ends_at, free_cancel_until, late_refund_pct, damage_cap_pct, note)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31)
       RETURNING id`,
      [ref, keccak256(ref), user.id, li.merchant_id, li.location_id, li.id, input.optionId ?? null, kind, title, input.quantity,
        li.currency, unitPrice.toString(), subtotal.toString(), rate?.kesPerUsdMicro.toString() ?? null, rate?.source ?? null,
        paymentMinor.toString(), depositMinor.toString(), (paymentMinor + depositMinor).toString(), feeBps, expiresAt,
        payout, salt, commitment, mode, contract?.toLowerCase() ?? null, startsAt, endsAt, freeCancelUntil,
        kind === 'booking' ? policy.lateRefundPct : null, kind === 'booking' ? policy.damageCapPct : null, input.note ?? null],
    );
    await writeOutbox(c, { aggregateType: 'order', aggregateId: created[0].id, type: 'order.created', payload: { kind, mode } });
    const row = (await this.load(c, created[0].id))!;
    if (mode === 'chain') {
      const signed = await this.signQuote(row, user.walletAddress!);
      row.verifier_signature = signed.signature;
      row.signed_terms = signed.message;
    }
    return this.toView(row, 'player');
  }

  /** EIP-712 quote for PaymentVault.pay / DepositEscrow.book, signed by the remote verifier. */
  private async signQuote(r: OrderRow, payer: string): Promise<{ signature: Hex; message: Record<string, string | number> }> {
    const secs = (d: Date) => BigInt(Math.floor(d.getTime() / 1000));
    const sign = async (typedData: Parameters<typeof signForChain>[0]) => ({
      signature: await signForChain(typedData),
      message: Object.fromEntries(Object.entries(typedData.message).map(([k, v]) => [k, typeof v === 'bigint' ? v.toString() : (v as string | number)])),
    });
    if (r.kind === 'purchase') {
      return sign({
        domain: { name: 'SideQuest PaymentVault', version: '1', chainId: ARC_TESTNET_CHAIN_ID, verifyingContract: r.contract_address },
        primaryType: 'PayQuote',
        types: {
          PayQuote: [
            { name: 'orderRef', type: 'bytes32' }, { name: 'payer', type: 'address' }, { name: 'amount', type: 'uint256' },
            { name: 'merchantCommitment', type: 'bytes32' }, { name: 'feeBps', type: 'uint16' },
            { name: 'autoReleaseAt', type: 'uint64' }, { name: 'expiresAt', type: 'uint64' }, { name: 'nonce', type: 'uint256' },
          ],
        },
        message: {
          orderRef: r.ref, payer, amount: BigInt(r.amount_minor), merchantCommitment: r.merchant_commitment, feeBps: r.fee_bps,
          autoReleaseAt: secs(new Date()) + BigInt(paymentsConfig.autoReleaseHours() * 3600),
          expiresAt: secs(r.quote_expires_at), nonce: BigInt(r.payment_id),
        },
      });
    }
    return sign({
      domain: { name: 'SideQuest DepositEscrow', version: '1', chainId: ARC_TESTNET_CHAIN_ID, verifyingContract: r.contract_address },
      primaryType: 'BookingTerms',
      types: {
        BookingTerms: [
          { name: 'bookingRef', type: 'bytes32' }, { name: 'customer', type: 'address' }, { name: 'merchant', type: 'address' },
          { name: 'payment', type: 'uint128' }, { name: 'deposit', type: 'uint128' }, { name: 'startsAt', type: 'uint64' },
          { name: 'endsAt', type: 'uint64' }, { name: 'freeCancelUntil', type: 'uint64' }, { name: 'lateCancelRefundBps', type: 'uint16' },
          { name: 'damageCapBps', type: 'uint16' }, { name: 'merchantDeadline', type: 'uint64' }, { name: 'feeBps', type: 'uint16' },
          { name: 'expiresAt', type: 'uint64' },
        ],
      },
      message: {
        bookingRef: r.ref, customer: payer, merchant: r.payout_wallet, payment: BigInt(r.payment_minor), deposit: BigInt(r.deposit_minor),
        startsAt: secs(r.starts_at!), endsAt: secs(r.ends_at!), freeCancelUntil: secs(r.free_cancel_until!),
        lateCancelRefundBps: (r.late_refund_pct ?? 0) * 100, damageCapBps: (r.damage_cap_pct ?? 0) * 100,
        merchantDeadline: secs(r.ends_at!) + BigInt(paymentsConfig.merchantGraceHours() * 3600), feeBps: r.fee_bps,
        expiresAt: secs(r.quote_expires_at),
      },
    });
  }

  /**
   * Applies one payment (from the chain indexer, or a SIMULATED payment) to its order. Idempotent:
   * a (txHash, logIndex) is recorded once; a repeat is a no-op 'duplicate'.
   */
  async applyPayment(
    c: pg.PoolClient,
    ev: PaymentEvent & { simulated?: boolean },
    confirmations: bigint,
  ): Promise<{ verdict: PaymentVerdict | 'unknown_order'; orderId: string | null }> {
    const { rows } = await c.query<OrderRow>(`${ORDER_SELECT} WHERE o.payment_id = $1 OR o.ref = $1 FOR UPDATE OF o`, [ev.ref.toLowerCase()]);
    const order = rows[0];
    if (!order) {
      if (!ev.simulated) {
        await c.query(
          `INSERT INTO order_payments (payment_id, chain_id, tx_hash, log_index, contract, payer, amount_minor, block_number, block_time, verdict)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'unknown_order') ON CONFLICT DO NOTHING`,
          [ev.ref.toLowerCase(), ARC_TESTNET_CHAIN_ID, ev.txHash.toLowerCase(), ev.logIndex, ev.contract.toLowerCase(), ev.payer.toLowerCase(),
            ev.amountMinor.toString(), ev.blockNumber.toString(), ev.blockTime],
        );
      }
      return { verdict: 'unknown_order', orderId: null };
    }
    const seen = ev.simulated
      ? false
      : !!(await c.query(`SELECT 1 FROM order_payments WHERE tx_hash = $1 AND log_index = $2`, [ev.txHash.toLowerCase(), ev.logIndex])).rows[0];
    // A late quote check uses the stored status; expire first so a late payment is seen as late.
    const { verdict, refundMinor } = assessPayment(
      {
        status: order.status,
        ref: order.payment_id,
        amountMinor: BigInt(order.amount_minor),
        expiresAt: order.quote_expires_at,
        merchantCommitment: order.merchant_commitment,
        contract: order.contract_address ?? ev.contract,
      },
      ev,
      { confirmations, required: ev.simulated ? 0 : paymentsConfig.confirmations(), seenTx: seen },
    );
    if (verdict === 'duplicate' || verdict === 'waiting_confirmations') return { verdict, orderId: order.id };

    await c.query(
      `INSERT INTO order_payments (order_id, payment_id, chain_id, tx_hash, log_index, contract, payer, amount_minor, block_number,
         block_time, verdict, refund_minor, simulated)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
      [order.id, order.payment_id, ev.simulated ? null : ARC_TESTNET_CHAIN_ID, ev.simulated ? null : ev.txHash.toLowerCase(),
        ev.simulated ? null : ev.logIndex, ev.contract.toLowerCase(), ev.payer.toLowerCase(), ev.amountMinor.toString(),
        ev.simulated ? null : ev.blockNumber.toString(), ev.blockTime, verdict, refundMinor.toString(), !!ev.simulated],
    );

    const next = statusAfterVerdict(verdict);
    if (!next) return { verdict, orderId: order.id };
    const reason =
      verdict === 'overpaid' ? `Overpaid by ${formatUsdc(refundMinor)} USDC: refund the difference.`
      : verdict === 'underpaid' ? `Underpaid: ${formatUsdc(ev.amountMinor)} of ${formatUsdc(BigInt(order.amount_minor))} USDC arrived.`
      : verdict === 'late' ? 'Paid after the quote expired. Accept it at this price, or decline to refund.'
      : verdict === 'wrong_merchant' ? 'Payment was committed to a different merchant.'
      : null;
    await c.query(
      `UPDATE orders SET status = $2, paid_at = CASE WHEN $2 = 'paid' THEN now() ELSE paid_at END,
              refund_minor = refund_minor + $3, review_reason = $4,
              chain_state = COALESCE($5, chain_state), chain_state_tx = COALESCE($6, chain_state_tx),
              chain_state_at = CASE WHEN $5 IS NULL THEN chain_state_at ELSE now() END
        WHERE id = $1`,
      [order.id, next, refundMinor.toString(), reason, ev.simulated ? null : order.kind === 'booking' ? 'funded' : 'held', ev.simulated ? null : ev.txHash.toLowerCase()],
    );
    if (next === 'paid') {
      await c.query(
        `INSERT INTO merchant_transactions (merchant_id, payer_user_id, order_ref, order_id, amount_minor, platform_fee_minor, status, chain_tx_hash, occurred_at)
         VALUES ($1, $2, $3, $4, $5, $6, 'held', $7, $8) ON CONFLICT DO NOTHING`,
        [order.merchant_id, order.user_id, order.ref, order.id, order.payment_minor, platformFee(BigInt(order.payment_minor), order.fee_bps).toString(),
          ev.simulated ? null : ev.txHash.toLowerCase(), ev.blockTime],
      );
    }
    await writeOutbox(c, { aggregateType: 'order', aggregateId: order.id, type: `order.${next}`, payload: { verdict, simulated: !!ev.simulated } });
    const sim = ev.simulated ? ' (simulated)' : '';
    if (next === 'paid') {
      await notify(c, { merchantId: order.merchant_id }, { kind: 'order.paid', title: `New ${order.kind === 'booking' ? 'booking' : 'order'}${sim}`, body: `${order.title} · ${formatUsdc(BigInt(order.amount_minor))} USDC from @${order.customer_username ?? 'player'}`, data: { orderId: order.id } });
      await notify(c, { userId: order.user_id }, { kind: 'order.paid', title: `Payment received${sim}`, body: `${order.merchant_name} has your ${order.kind === 'booking' ? 'booking' : 'order'}.`, data: { orderId: order.id } });
    } else {
      await notify(c, { merchantId: order.merchant_id }, { kind: 'order.needs_review', title: 'Payment needs your review', body: reason ?? '', data: { orderId: order.id } });
    }
    return { verdict, orderId: order.id };
  }

  /** Customer cancels. Unpaid: always. Paid purchase: no (refunds come from a merchant decline). Booking: per policy. */
  async cancel(c: pg.PoolClient, userId: string, orderId: string): Promise<OrderView> {
    const { rows } = await c.query<OrderRow>(`${ORDER_SELECT} WHERE o.id = $1 AND o.user_id = $2 FOR UPDATE OF o`, [orderId, userId]);
    const o = rows[0];
    if (!o) throw new NotFoundException();
    let refund = 0n;
    if (o.status === 'awaiting_payment') {
      // nothing paid
    } else if (o.payment_mode === 'chain') {
      // The escrow holds the money: the customer cancels from their wallet (DepositEscrow.cancel) and the
      // indexer records the result. The API cannot move or refund on-chain funds.
      throw new ConflictException(o.kind === 'booking' ? 'Cancel this booking from the app so your wallet can confirm it.' : 'Paid orders cannot be cancelled. The business can decline it to refund you.');
    } else if (o.kind === 'booking' && (o.status === 'paid' || o.status === 'accepted')) {
      const out = bookingCancellation(
        { paymentMinor: BigInt(o.payment_minor), depositMinor: BigInt(o.deposit_minor), startsAt: o.starts_at! },
        {
          freeCancelHours: (o.starts_at!.getTime() - o.free_cancel_until!.getTime()) / 3_600_000,
          lateRefundPct: o.late_refund_pct ?? 0,
          damageCapPct: o.damage_cap_pct ?? 0,
        },
      );
      if (out.phase === 'started') throw new ConflictException('This booking has started. Ask the business to check you out.');
      refund = out.refundMinor;
    } else {
      throw new ConflictException(o.kind === 'purchase' ? 'Paid orders cannot be cancelled. The business can decline it to refund you.' : 'This booking can no longer be cancelled.');
    }
    await c.query(`UPDATE orders SET status = 'cancelled', cancelled_at = now(), refund_minor = $2 WHERE id = $1`, [o.id, refund.toString()]);
    if (o.status !== 'awaiting_payment') {
      await c.query(`UPDATE merchant_transactions SET status = 'refunded' WHERE order_id = $1 AND $2::numeric = $3::numeric`, [o.id, refund.toString(), o.amount_minor]);
      await notify(c, { merchantId: o.merchant_id }, { kind: 'order.cancelled', title: 'Booking cancelled', body: `${o.title} · refund ${formatUsdc(refund)} USDC`, data: { orderId: o.id } });
    }
    await writeOutbox(c, { aggregateType: 'order', aggregateId: o.id, type: 'order.cancelled', payload: { refundMinor: refund.toString() } });
    return this.toView((await this.load(c, o.id))!, 'player');
  }

  /** Merchant inbox actions. The merchant comes from the signed-in member, never from the request. */
  async merchantAction(c: pg.PoolClient, member: Membership, orderId: string, input: MerchantOrderActionInput): Promise<OrderView> {
    const { rows } = await c.query<OrderRow>(`${ORDER_SELECT} WHERE o.id = $1 AND o.merchant_id = $2 FOR UPDATE OF o`, [orderId, member.merchantId]);
    const o = rows[0];
    if (!o) throw new NotFoundException();
    if (!canMerchantAct(input.action, o.status, o.kind)) throw new ConflictException(`You cannot ${input.action.replace('_', ' ')} an order that is ${o.status.replace('_', ' ')}.`);
    if (input.action === 'decline' && member.role === 'staff') throw new ForbiddenException('Only owners and managers can decline.');
    // On-chain bookings: accept, decline and complete are DepositEscrow calls from the business's payout wallet.
    // The portal sends them; the indexer applies BookingAccepted/Declined/Completed here.
    if (o.payment_mode === 'chain' && o.kind === 'booking' && ['accept', 'decline', 'complete'].includes(input.action)) {
      throw new ConflictException('Confirm this booking action with your payout wallet in the portal.');
    }
    const to = MERCHANT_ORDER_ACTIONS[input.action].to;

    let refund = BigInt(o.refund_minor);
    let damage: bigint | null = null;
    if (input.action === 'decline') refund = BigInt(o.amount_minor);
    if (input.action === 'complete' && o.kind === 'booking') {
      damage = BigInt(input.damageClaimMinor ?? '0');
      let s: ReturnType<typeof bookingSettlement>;
      try {
        s = bookingSettlement(
          { paymentMinor: BigInt(o.payment_minor), depositMinor: BigInt(o.deposit_minor) },
          damage,
          { freeCancelHours: 0, lateRefundPct: 0, damageCapPct: o.damage_cap_pct ?? 0 },
          o.fee_bps,
        );
      } catch (err) {
        throw new UnprocessableEntityException((err as Error).message);
      }
      refund = s.customerMinor;
    } else if (input.damageClaimMinor) {
      throw new UnprocessableEntityException('Damage claims apply to completed bookings only.');
    }

    await c.query(
      `UPDATE orders SET status = $2, refund_minor = $3, damage_claim_minor = $4,
              decline_reason = CASE WHEN $2 = 'declined' THEN $5 ELSE decline_reason END,
              accepted_at = CASE WHEN $2 = 'accepted' THEN now() ELSE accepted_at END,
              completed_at = CASE WHEN $2 = 'completed' THEN now() ELSE completed_at END,
              paid_at = CASE WHEN $6 THEN now() ELSE paid_at END,
              review_reason = CASE WHEN $6 THEN NULL ELSE review_reason END
        WHERE id = $1`,
      [o.id, to, refund.toString(), damage?.toString() ?? null, input.reason ?? null, input.action === 'accept_late'],
    );
    if (input.action === 'accept_late') {
      await c.query(
        `INSERT INTO merchant_transactions (merchant_id, payer_user_id, order_ref, order_id, amount_minor, platform_fee_minor, status)
         VALUES ($1, $2, $3, $4, $5, $6, 'held') ON CONFLICT DO NOTHING`,
        [o.merchant_id, o.user_id, o.ref, o.id, o.payment_minor, platformFee(BigInt(o.payment_minor), o.fee_bps).toString()],
      );
    }
    if (to === 'declined' && o.payment_mode === 'simulated') await c.query(`UPDATE merchant_transactions SET status = 'refunded' WHERE order_id = $1`, [o.id]);
    // Release: on chain the verifier's ReleaseAttestation is requested through the outbox (the attestor
    // worker signs it with the remote signer). The merchant can also release with the salt after auto-release.
    // Simulated orders settle here; on-chain ones when the indexer sees PaymentReleased / PaymentRefunded.
    if (to === 'completed' && o.payment_mode === 'simulated') await c.query(`UPDATE merchant_transactions SET status = 'released', released_at = now() WHERE order_id = $1`, [o.id]);
    await writeOutbox(c, {
      aggregateType: 'order',
      aggregateId: o.id,
      type: to === 'completed' ? 'order.release_requested' : to === 'declined' ? 'order.refund_requested' : `order.${to}`,
      payload: { action: input.action, mode: o.payment_mode },
    });
    const words: Record<string, string> = {
      accepted: o.kind === 'booking' ? 'Booking confirmed' : 'Order accepted',
      ready: 'Your order is ready',
      active: 'Checked in',
      completed: o.kind === 'booking' ? 'Booking completed' : 'Order completed',
      declined: 'Order declined: you will be refunded',
      paid: 'Payment accepted',
    };
    await notify(c, { userId: o.user_id }, {
      kind: `order.${to}`,
      title: words[to] ?? 'Order updated',
      body: `${o.merchant_name} · ${o.title}${refund > 0n && (to === 'declined' || to === 'completed') ? ` · refund ${formatUsdc(refund)} USDC` : ''}`,
      data: { orderId: o.id },
    });
    return this.toView((await this.load(c, o.id))!, 'merchant');
  }

  /**
   * A verifier-signed PaymentVault attestation for a held on-chain purchase. Release (merchant completed the
   * order): the business submits releaseWithAttestation from any wallet; funds go to the committed payout
   * wallet only. Refund (merchant declined): the customer (or the business) submits refund(); the payer's
   * claimable balance gets the full amount. Short-lived; ask again if it expires.
   */
  async attestation(
    c: Queryable,
    who: { userId: string } | { merchantId: string },
    orderId: string,
    kind: 'release' | 'refund',
  ): Promise<SignedAttestation> {
    const o = await this.load(c, orderId);
    const mine = o && ('userId' in who ? o.user_id === who.userId : o.merchant_id === who.merchantId);
    if (!o || !mine) throw new NotFoundException();
    if (kind === 'release' && 'userId' in who) throw new ForbiddenException();
    if (o.payment_mode !== 'chain' || o.kind !== 'purchase' || !o.contract_address) throw new ConflictException('This order has no on-chain payment to settle.');
    if (o.chain_state !== 'held') throw new ConflictException(o.chain_state ? `The payment is already ${o.chain_state}.` : 'The payment has not arrived on chain yet.');
    if (kind === 'release' && o.status !== 'completed') throw new ConflictException('Mark the order completed first.');
    if (kind === 'refund' && o.status !== 'declined') throw new ConflictException('Only declined orders are refunded.');

    const deadline = BigInt(Math.floor(Date.now() / 1000) + paymentsConfig.attestationMinutes() * 60);
    const nonce = BigInt(`0x${randomBytes(32).toString('hex')}`);
    const domain = { name: 'SideQuest PaymentVault', version: '1', chainId: ARC_TESTNET_CHAIN_ID, verifyingContract: getAddress(o.contract_address) };
    let typed: Parameters<typeof signForChain>[0];
    if (kind === 'release') {
      const { rows } = await c.query<{ tx_hash: string }>(
        `SELECT tx_hash FROM order_payments WHERE order_id = $1 AND tx_hash IS NOT NULL ORDER BY created_at LIMIT 1`, [o.id]);
      if (!rows[0]) throw new ConflictException('The payment has not arrived on chain yet.');
      let key: Buffer;
      try { key = config.receiptRefKey(); } catch { throw new ConflictException('Receipts are not configured (RECEIPT_REF_KEY).'); }
      const username = o.customer_username && /^[A-Za-z0-9_.-]{1,32}$/.test(o.customer_username) ? o.customer_username : '';
      typed = {
        domain, primaryType: 'ReleaseAttestation', types: { ReleaseAttestation: EIP712_TYPES.ReleaseAttestation },
        message: {
          paymentId: o.payment_id as Hex, merchant: getAddress(o.payout_wallet), salt: o.merchant_salt as Hex,
          merchantRef: pad(`0x${o.merchant_id.replace(/-/g, '')}`, { size: 32 }), payerUsername: username,
          encryptedRef: encryptPaymentRef(rows[0].tx_hash, { chainId: ARC_TESTNET_CHAIN_ID, paymentId: o.payment_id }, key),
          deadline, nonce,
        },
      };
    } else {
      typed = {
        domain, primaryType: 'RefundAttestation', types: { RefundAttestation: EIP712_TYPES.RefundAttestation },
        message: { paymentId: o.payment_id as Hex, reason: stringToHex('merchant_declined', { size: 32 }), deadline, nonce },
      };
    }
    const signature = await signForChain(typed);
    return {
      kind,
      contract: o.contract_address,
      attestation: Object.fromEntries(Object.entries(typed.message).map(([k, v]) => [k, typeof v === 'bigint' ? v.toString() : (v as string)])),
      signature,
      expiresAt: new Date(Number(deadline) * 1000).toISOString(),
    };
  }

  /**
   * Applies a settled contract event (release, refund, booking accept/decline/cancel/complete/reclaim).
   * Idempotent on (txHash, logIndex). The chain is the source of truth for where the money went.
   */
  async applyChainEvent(c: pg.PoolClient, ev: ChainEvent): Promise<'applied' | 'duplicate' | 'unknown_order'> {
    const { rows } = await c.query<OrderRow>(`${ORDER_SELECT} WHERE o.payment_id = $1 OR o.ref = $1 FOR UPDATE OF o`, [ev.ref.toLowerCase()]);
    const o = rows[0];
    const inserted = await c.query(
      `INSERT INTO chain_events (tx_hash, log_index, contract, name, ref, order_id, block_number, block_time, args)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT DO NOTHING RETURNING 1`,
      [ev.txHash.toLowerCase(), ev.logIndex, ev.contract.toLowerCase(), ev.name, ev.ref.toLowerCase(), o?.id ?? null,
        ev.blockNumber.toString(), ev.blockTime, JSON.stringify(ev.args, (_k, v) => (typeof v === 'bigint' ? v.toString() : v))],
    );
    if (!inserted.rows.length) return 'duplicate';
    if (!o) return 'unknown_order';
    const a = ev.args;
    const n = (k: string) => (a[k] as bigint | undefined)?.toString() ?? null;
    const plan: Record<string, { state: string; status?: OrderStatus; refund?: string | null; net?: string | null; fee?: string | null; damage?: string | null; tx?: 'released' | 'refunded' }> = {
      PaymentReleased: { state: 'released', status: 'completed', net: n('net'), fee: n('fee'), tx: 'released' },
      PaymentRefunded: { state: 'refunded', status: o.status === 'cancelled' ? 'cancelled' : 'declined', refund: n('amount'), tx: 'refunded' },
      BookingAccepted: { state: 'accepted', status: o.status === 'paid' ? 'accepted' : undefined },
      BookingDeclined: { state: 'declined', status: 'declined', refund: n('refunded'), tx: 'refunded' },
      BookingCancelled: { state: 'cancelled', status: 'cancelled', refund: n('refundedToCustomer'), net: n('creditedToMerchant'), fee: n('fee') },
      BookingCompleted: { state: 'completed', status: 'completed', refund: n('customerRefund'), net: n('merchantNet'), fee: n('fee'), damage: n('damageClaim'), tx: 'released' },
      BookingReclaimed: { state: 'reclaimed', status: 'cancelled', refund: n('amount'), tx: 'refunded' },
    };
    const p = plan[ev.name];
    if (!p) return 'applied';
    await c.query(
      `UPDATE orders SET chain_state = $2, chain_state_tx = $3, chain_state_at = $4,
              status = COALESCE($5, status), refund_minor = COALESCE($6, refund_minor),
              merchant_net_minor = COALESCE($7, merchant_net_minor), fee_paid_minor = COALESCE($8, fee_paid_minor),
              damage_claim_minor = COALESCE($9, damage_claim_minor),
              completed_at = CASE WHEN $5 = 'completed' THEN COALESCE(completed_at, $4) ELSE completed_at END,
              cancelled_at = CASE WHEN $5 = 'cancelled' THEN COALESCE(cancelled_at, $4) ELSE cancelled_at END,
              accepted_at = CASE WHEN $5 = 'accepted' THEN COALESCE(accepted_at, $4) ELSE accepted_at END
        WHERE id = $1`,
      [o.id, p.state, ev.txHash.toLowerCase(), ev.blockTime, p.status ?? null, p.refund ?? null, p.net ?? null, p.fee ?? null, p.damage ?? null],
    );
    if (p.tx) {
      await c.query(
        `UPDATE merchant_transactions SET status = $2, released_at = CASE WHEN $2 = 'released' THEN $3 ELSE released_at END,
                platform_fee_minor = COALESCE($4, platform_fee_minor) WHERE order_id = $1`,
        [o.id, p.tx, ev.blockTime, p.fee ?? null],
      );
    }
    await writeOutbox(c, { aggregateType: 'order', aggregateId: o.id, type: `order.chain.${p.state}`, payload: { txHash: ev.txHash } });
    const usdc = (v?: string | null) => (v ? `${formatUsdc(BigInt(v))} USDC` : '');
    if (p.tx === 'released' || ev.name === 'BookingCancelled') {
      if (p.net && p.net !== '0') await notify(c, { merchantId: o.merchant_id }, { kind: 'payout.ready', title: 'Payout ready to withdraw', body: `${o.title} · ${usdc(p.net)}`, data: { orderId: o.id } });
    }
    if (p.refund && p.refund !== '0') {
      await notify(c, { userId: o.user_id }, { kind: 'refund.ready', title: 'Refund ready to withdraw', body: `${o.merchant_name} · ${usdc(p.refund)}`, data: { orderId: o.id } });
    }
    if (ev.name === 'BookingAccepted') {
      await notify(c, { userId: o.user_id }, { kind: 'order.accepted', title: 'Booking confirmed', body: `${o.merchant_name} · ${o.title}`, data: { orderId: o.id } });
    }
    return 'applied';
  }

  async listForUser(userId: string): Promise<OrderView[]> {
    await this.expireStale();
    const { rows } = await this.db.query<OrderRow>(`${ORDER_SELECT} WHERE o.user_id = $1 ORDER BY o.created_at DESC LIMIT 100`, [userId]);
    return rows.map((r) => this.toView(r, 'player'));
  }

  async listForMerchant(merchantId: string, scope: 'open' | 'all', since?: Date): Promise<OrderView[]> {
    await this.expireStale();
    const { rows } = await this.db.query<OrderRow>(
      `${ORDER_SELECT} WHERE o.merchant_id = $1
         AND ($2 = 'all' OR o.status IN ('paid', 'accepted', 'ready', 'active', 'needs_review'))
         AND ($3::timestamptz IS NULL OR o.updated_at > $3)
         AND o.status <> 'awaiting_payment' AND o.status <> 'expired'
       ORDER BY o.updated_at DESC LIMIT 200`,
      [merchantId, scope, since ?? null],
    );
    return rows.map((r) => this.toView(r, 'merchant'));
  }
}
