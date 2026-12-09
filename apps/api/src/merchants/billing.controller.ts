import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  ServiceUnavailableException,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiOkResponse, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import {
  ARC_TESTNET_CHAIN_ID,
  FEE_PURPOSES,
  INVOICE_GRACE_DAYS,
  MERCHANT_TIERS,
  MERCHANT_TIER_RULES,
  REGISTRATION_FEE_MINOR,
  USDC_ERC20_ADDRESS,
  billingMonth,
  businessAccountLinkSchema,
  feePaymentSchema,
  merchantTierForCount,
  type BusinessAccountLinkInput,
  type FeePaymentInput,
  type MerchantTier,
} from '@sidequest/shared';
import { decodeEventLog, erc20Abi, getAddress, pad, type Hash, type Hex } from 'viem';
import { EIP712_TYPES, merchantBillingAbi } from '@sidequest/shared';
import { paymentsConfig } from '../payments/payments.config';
import { assertNotPaused, signForChain } from '../payments/protocol';
import { Auth, DynamicAuthGuard } from '../auth/auth.guard';
import type { DynamicClaims } from '../auth/dynamic-jwt';
import { arcClient } from '../chain/arc';
import { isUniqueViolation } from '../common/if-match';
import { ZodPipe } from '../common/zod.pipe';
import { config } from '../config';
import { DbService, writeOutbox, type Queryable } from '../db/db.service';
import { UsersService } from '../users/users.service';
import { MerchantsService, MyMerchant } from './merchants.service';

class TierView {
  @ApiProperty({ enum: MERCHANT_TIERS }) tier!: MerchantTier;
  @ApiProperty() label!: string;
  @ApiPropertyOptional({ nullable: true, type: Number, description: 'Highest monthly transaction count; null = no limit' }) maxTx!: number | null;
  @ApiProperty({ description: 'Monthly fee, USDC 6-decimal units' }) feeMinor!: string;
}

class InvoiceView {
  @ApiProperty() id!: string;
  @ApiProperty({ example: '2026-11' }) month!: string;
  @ApiProperty({ enum: MERCHANT_TIERS }) tier!: MerchantTier;
  @ApiProperty() txCount!: number;
  @ApiProperty({ description: 'USDC 6-decimal units' }) amountMinor!: string;
  @ApiProperty() dueAt!: string;
  @ApiPropertyOptional({ nullable: true, type: String }) paidAt!: string | null;
  @ApiProperty({ description: 'Unpaid past the due date: the business is hidden from the map until paid' }) overdue!: boolean;
}

/** A SideQuest id (uuid) as the bytes32 the contracts use. */
export const uuidRef = (id: string): Hex => pad(`0x${id.replace(/-/g, '')}`, { size: 32 });

class InvoicePermitView {
  @ApiProperty({ description: 'MerchantBilling address' }) contract!: string;
  @ApiProperty({ type: Object, description: 'InvoicePermit exactly as signed (numbers as strings)' }) permit!: Record<string, string>;
  @ApiProperty() signature!: string;
  @ApiProperty() expiresAt!: string;
}

class Billing {
  @ApiProperty({ description: 'Where fees are sent. Null until SIDEQUEST_TREASURY_ADDRESS is set.', nullable: true, type: String }) treasuryAddress!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String, description: 'MerchantBilling contract: when set, fees are paid with payRegistration / payInvoice' })
  billingContract!: string | null;
  @ApiProperty({ description: 'This business as bytes32 (MerchantBilling merchantRef)' }) merchantRef!: string;
  @ApiProperty() usdcAddress!: string;
  @ApiProperty() chainId!: number;
  @ApiProperty({ description: 'USDC 6-decimal units' }) registrationFeeMinor!: string;
  @ApiPropertyOptional({ nullable: true, type: String }) registrationPaidAt!: string | null;
  @ApiProperty({ enum: MERCHANT_TIERS }) tier!: MerchantTier;
  @ApiProperty() month!: string;
  @ApiProperty({ description: 'Customer transactions so far this month' }) monthTxCount!: number;
  @ApiProperty({ enum: MERCHANT_TIERS, description: 'The plan next month will be billed at if the count stays here' }) projectedTier!: MerchantTier;
  @ApiProperty({ type: [TierView] }) tiers!: TierView[];
  @ApiProperty({ type: [InvoiceView] }) invoices!: InvoiceView[];
}

class FeePaymentBody {
  @ApiProperty({ enum: FEE_PURPOSES }) purpose!: 'registration' | 'subscription';
  @ApiPropertyOptional() invoiceId?: string;
  @ApiProperty({ example: '0x…' }) txHash!: string;
}

class BusinessAccountBody {
  @ApiProperty() businessAccountId!: string;
}

type InvoiceRow = { id: string; month: string; tier: MerchantTier; tx_count: number; amount_minor: string; due_at: Date; paid_at: Date | null };

const toInvoice = (r: InvoiceRow): InvoiceView => ({
  id: r.id,
  month: r.month,
  tier: r.tier,
  txCount: r.tx_count,
  amountMinor: r.amount_minor,
  dueAt: r.due_at.toISOString(),
  paidAt: r.paid_at?.toISOString() ?? null,
  overdue: !r.paid_at && r.due_at.getTime() < Date.now(),
});

/** "2026-11" → the first instant of that month and of the next, in UTC. */
function monthRange(month: string): [Date, Date] {
  const [y, m] = month.split('-').map(Number);
  return [new Date(Date.UTC(y, m - 1, 1)), new Date(Date.UTC(y, m, 1))];
}

function nextMonth(month: string): string {
  return billingMonth(monthRange(month)[1]);
}

/**
 * Registration fee and monthly plans. Nothing here moves money: the merchant sends the fee from their
 * own wallet after confirming it, then reports the transaction hash, and the API checks the USDC
 * transfer to the treasury on Arc before recording it.
 */
@ApiTags('merchant')
@ApiBearerAuth()
@UseGuards(DynamicAuthGuard)
@Controller('v1/merchant')
export class BillingController {
  constructor(
    private readonly db: DbService,
    private readonly users: UsersService,
    private readonly merchants: MerchantsService,
  ) {}

  /** Issues invoices for finished months that do not have one yet and sets this month's plan. */
  private async issueInvoices(merchantId: string, createdAt: Date, c: Queryable) {
    const current = billingMonth(new Date());
    const { rows: last } = await c.query<{ month: string }>(
      'SELECT max(month) AS month FROM merchant_invoices WHERE merchant_id = $1',
      [merchantId],
    );
    let month = last[0]?.month ? nextMonth(last[0].month) : billingMonth(createdAt);
    let latestTier: MerchantTier | null = null;
    while (month < current) {
      const [from, to] = monthRange(month);
      const { rows } = await c.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM merchant_transactions
          WHERE merchant_id = $1 AND status <> 'refunded' AND occurred_at >= $2 AND occurred_at < $3`,
        [merchantId, from, to],
      );
      const rule = merchantTierForCount(rows[0].n);
      const free = rule.feeMinor === 0n;
      await c.query(
        `INSERT INTO merchant_invoices (merchant_id, month, tier, tx_count, amount_minor, due_at, paid_at)
         VALUES ($1, $2, $3, $4, $5, now() + make_interval(days => $6), CASE WHEN $7 THEN now() END)
         ON CONFLICT (merchant_id, month) DO NOTHING`,
        [merchantId, month, rule.tier, rows[0].n, rule.feeMinor.toString(), INVOICE_GRACE_DAYS, free],
      );
      latestTier = rule.tier;
      month = nextMonth(month);
    }
    if (latestTier) await c.query('UPDATE merchants SET tier = $2 WHERE id = $1 AND tier <> $2', [merchantId, latestTier]);
  }

  @Get('billing')
  @ApiOkResponse({ type: Billing })
  async billing(@Auth() auth: DynamicClaims): Promise<Billing> {
    return this.db.tx(async (c) => {
      const me = await this.users.ensure(auth, c);
      const m = await this.merchants.membership(me.id, c);
      const { rows: mr } = await c.query<{ created_at: Date }>('SELECT created_at FROM merchants WHERE id = $1 FOR UPDATE', [m.merchantId]);
      await this.issueInvoices(m.merchantId, mr[0].created_at, c);
      const merchant = await this.merchants.view(m.merchantId, c);

      const month = billingMonth(new Date());
      const [from, to] = monthRange(month);
      const { rows: cnt } = await c.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM merchant_transactions
          WHERE merchant_id = $1 AND status <> 'refunded' AND occurred_at >= $2 AND occurred_at < $3`,
        [m.merchantId, from, to],
      );
      const { rows: inv } = await c.query<InvoiceRow>(
        `SELECT id, month, tier, tx_count, amount_minor::text AS amount_minor, due_at, paid_at
           FROM merchant_invoices WHERE merchant_id = $1 ORDER BY month DESC LIMIT 24`,
        [m.merchantId],
      );
      return {
        treasuryAddress: config.treasuryAddress(),
        billingContract: paymentsConfig.billing(),
        merchantRef: uuidRef(m.merchantId),
        usdcAddress: USDC_ERC20_ADDRESS,
        chainId: ARC_TESTNET_CHAIN_ID,
        registrationFeeMinor: REGISTRATION_FEE_MINOR.toString(),
        registrationPaidAt: merchant.registrationPaidAt,
        tier: merchant.tier,
        month,
        monthTxCount: cnt[0].n,
        projectedTier: merchantTierForCount(cnt[0].n).tier,
        tiers: MERCHANT_TIER_RULES.map((r) => ({ tier: r.tier, label: r.label, maxTx: r.maxTx, feeMinor: r.feeMinor.toString() })),
        invoices: inv.map(toInvoice),
      };
    });
  }

  /**
   * Records a fee the merchant already sent. The transfer must be a successful USDC (ERC-20) transfer
   * on Arc Testnet to the treasury, from the business's payout wallet or the member's own wallet, for
   * at least the amount due. Each transaction can be used once.
   */
  @Post('billing/payments')
  @ApiBody({ type: FeePaymentBody })
  @ApiOkResponse({ type: MyMerchant })
  @HttpCode(200)
  async pay(
    @Auth() auth: DynamicClaims,
    @Body(new ZodPipe(feePaymentSchema)) body: FeePaymentBody & FeePaymentInput,
  ): Promise<MyMerchant> {
    const billingContract = paymentsConfig.billing();
    const treasury = config.treasuryAddress();
    if (!billingContract && !treasury) throw new ServiceUnavailableException('Fees cannot be paid yet: the SideQuest treasury address is not configured.');
    const me = await this.users.ensure(auth);
    const m = await this.merchants.require(me.id, 'billing');
    const merchant = await this.merchants.view(m.merchantId);

    let due: bigint;
    if (body.purpose === 'registration') {
      if (merchant.registrationPaidAt) throw new ConflictException('The registration fee is already paid.');
      due = REGISTRATION_FEE_MINOR;
    } else {
      if (!body.invoiceId) throw new BadRequestException('invoiceId is required for a plan fee.');
      const { rows } = await this.db.query<{ amount_minor: string; paid_at: Date | null }>(
        'SELECT amount_minor::text AS amount_minor, paid_at FROM merchant_invoices WHERE id = $1 AND merchant_id = $2',
        [body.invoiceId, m.merchantId],
      );
      if (!rows[0]) throw new NotFoundException('Invoice not found');
      if (rows[0].paid_at) throw new ConflictException('This invoice is already paid.');
      due = BigInt(rows[0].amount_minor);
    }

    const allowedFrom = new Set([merchant.payoutWallet, me.walletAddress].filter((a): a is string => !!a).map((a) => a.toLowerCase()));
    if (!allowedFrom.size) throw new BadRequestException('Verify a payout wallet first, so we know which wallet the fee comes from.');

    const hash = body.txHash.toLowerCase() as Hash;
    let receipt;
    try {
      receipt = await arcClient.getTransactionReceipt({ hash });
    } catch {
      throw new NotFoundException('That transaction is not on Arc Testnet yet. Wait a few seconds and try again.');
    }
    if (receipt.status !== 'success') throw new BadRequestException('That transaction failed on chain, so no fee was paid.');

    const usdc = USDC_ERC20_ADDRESS.toLowerCase();
    let paid = 0n;
    let from = '';
    let to = treasury?.toLowerCase() ?? '';
    if (billingContract) {
      // MerchantBilling: RegistrationPaid(merchantRef, payer, amount) or InvoicePaid(merchantRef, invoiceRef, tier, amount).
      to = billingContract.toLowerCase();
      const ref = uuidRef(m.merchantId).toLowerCase();
      for (const log of receipt.logs) {
        if (log.address.toLowerCase() !== to) continue;
        try {
          const ev = decodeEventLog({ abi: merchantBillingAbi, data: log.data, topics: log.topics });
          if (ev.eventName === 'RegistrationPaid' && body.purpose === 'registration' && ev.args.merchantRef.toLowerCase() === ref) {
            paid += ev.args.amount;
            from = ev.args.payer.toLowerCase();
          }
          if (ev.eventName === 'InvoicePaid' && body.purpose === 'subscription' && ev.args.merchantRef.toLowerCase() === ref
            && ev.args.invoiceRef.toLowerCase() === uuidRef(body.invoiceId!).toLowerCase()) {
            paid += ev.args.amount;
            from = receipt.from.toLowerCase();
          }
        } catch {
          // Another event.
        }
      }
      if (paid === 0n) throw new BadRequestException('That transaction did not pay this fee through the SideQuest billing contract.');
    }
    for (const log of billingContract ? [] : receipt.logs) {
      if (log.address.toLowerCase() !== usdc) continue;
      try {
        const ev = decodeEventLog({ abi: erc20Abi, data: log.data, topics: log.topics });
        if (ev.eventName !== 'Transfer') continue;
        const sender = ev.args.from.toLowerCase();
        if (ev.args.to.toLowerCase() !== to || !allowedFrom.has(sender)) continue;
        paid += ev.args.value;
        from = sender;
      } catch {
        // Not a Transfer event.
      }
    }
    if (paid === 0n) throw new BadRequestException('That transaction has no USDC transfer from your wallet to the SideQuest treasury.');
    if (paid < due) throw new BadRequestException(`That transfer is short: ${paid} sent, ${due} due (USDC 6-decimal units).`);

    return this.db.tx(async (c) => {
      try {
        await c.query(
          `INSERT INTO merchant_fee_payments (merchant_id, purpose, invoice_id, chain_id, tx_hash, from_address, to_address, amount_minor, block_number, recorded_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
          [m.merchantId, body.purpose, body.purpose === 'subscription' ? body.invoiceId : null, ARC_TESTNET_CHAIN_ID, hash, from,
            to, paid.toString(), receipt.blockNumber.toString(), me.id],
        );
      } catch (err) {
        if (isUniqueViolation(err)) throw new ConflictException('That transaction or fee was already recorded.');
        throw err;
      }
      if (body.purpose === 'registration') {
        await c.query('UPDATE merchants SET registration_paid_at = now() WHERE id = $1', [m.merchantId]);
      } else {
        await c.query('UPDATE merchant_invoices SET paid_at = now() WHERE id = $1', [body.invoiceId]);
      }
      await writeOutbox(c, {
        aggregateType: 'merchant',
        aggregateId: m.merchantId,
        type: `merchant.fee_paid`,
        payload: { purpose: body.purpose, invoiceId: body.invoiceId ?? null, txHash: hash, amountMinor: paid.toString() },
      });
      await c.query(
        `INSERT INTO audit_log (actor_type, actor_id, action, target_type, target_id, details)
         VALUES ('merchant_member', $1, 'merchant.fee_paid', 'merchant', $2, $3)`,
        [me.id, m.merchantId, JSON.stringify({ purpose: body.purpose, txHash: hash, amountMinor: paid.toString() })],
      );
      return { merchant: await this.merchants.view(m.merchantId, c), role: m.role };
    });
  }

  /**
   * A verifier-signed InvoicePermit for one unpaid plan invoice, payable only from the business's payout
   * wallet with MerchantBilling.payInvoice. Nothing is charged here; the portal shows the amount and the
   * merchant confirms in their wallet. Short-lived; ask again if it expires.
   */
  @Post('billing/invoices/:id/permit')
  @HttpCode(200)
  @ApiOkResponse({ type: InvoicePermitView })
  async invoicePermit(@Auth() auth: DynamicClaims, @Param('id', ParseUUIDPipe) id: string): Promise<InvoicePermitView> {
    const contract = paymentsConfig.billing();
    if (!contract || !paymentsConfig.signerUrl()) throw new ServiceUnavailableException('Plan invoices cannot be paid on chain yet.');
    const me = await this.users.ensure(auth);
    const m = await this.merchants.require(me.id, 'billing');
    const merchant = await this.merchants.view(m.merchantId);
    if (!merchant.payoutWallet) throw new BadRequestException('Verify a payout wallet first: the invoice is paid from it.');
    const { rows } = await this.db.query<InvoiceRow>(
      'SELECT id, month, tier, tx_count, amount_minor::text AS amount_minor, due_at, paid_at FROM merchant_invoices WHERE id = $1 AND merchant_id = $2',
      [id, m.merchantId],
    );
    const inv = rows[0];
    if (!inv) throw new NotFoundException('Invoice not found');
    if (inv.paid_at) throw new ConflictException('This invoice is already paid.');
    if (BigInt(inv.amount_minor) === 0n) throw new ConflictException('This month is free.');
    await assertNotPaused();
    const deadline = BigInt(Math.floor(Date.now() / 1000) + 15 * 60);
    const message = {
      merchantRef: uuidRef(m.merchantId),
      invoiceRef: uuidRef(inv.id),
      month: Number(inv.month.replace('-', '')),
      tier: MERCHANT_TIERS.indexOf(inv.tier),
      amount: BigInt(inv.amount_minor),
      payer: getAddress(merchant.payoutWallet),
      deadline,
    };
    const signature = await signForChain({
      domain: { name: 'SideQuest MerchantBilling', version: '1', chainId: ARC_TESTNET_CHAIN_ID, verifyingContract: contract },
      primaryType: 'InvoicePermit',
      types: { InvoicePermit: EIP712_TYPES.InvoicePermit },
      message,
    });
    return {
      contract,
      permit: Object.fromEntries(Object.entries(message).map(([k, v]) => [k, String(v)])),
      signature,
      expiresAt: new Date(Number(deadline) * 1000).toISOString(),
    };
  }

  /**
   * Links the Dynamic business account the portal created for this merchant. Dynamic is the source of
   * truth for who can sign for it; this only remembers which one is ours. Owner only, set once.
   */
  @Post('business-account')
  @ApiBody({ type: BusinessAccountBody })
  @ApiOkResponse({ type: MyMerchant })
  @HttpCode(200)
  async linkBusinessAccount(
    @Auth() auth: DynamicClaims,
    @Body(new ZodPipe(businessAccountLinkSchema)) body: BusinessAccountBody & BusinessAccountLinkInput,
  ): Promise<MyMerchant> {
    return this.db.tx(async (c) => {
      const me = await this.users.ensure(auth, c);
      const m = await this.merchants.require(me.id, 'payout', c);
      try {
        const { rowCount } = await c.query(
          'UPDATE merchants SET business_account_id = $2 WHERE id = $1 AND (business_account_id IS NULL OR business_account_id = $2)',
          [m.merchantId, body.businessAccountId],
        );
        if (!rowCount) throw new ConflictException('This business is already linked to a different business account.');
      } catch (err) {
        if (isUniqueViolation(err)) throw new ConflictException('That business account belongs to another merchant.');
        throw err;
      }
      await writeOutbox(c, { aggregateType: 'merchant', aggregateId: m.merchantId, type: 'merchant.business_account_linked', payload: body });
      return { merchant: await this.merchants.view(m.merchantId, c), role: m.role };
    });
  }
}

