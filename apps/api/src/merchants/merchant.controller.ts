import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  GoneException,
  Headers,
  HttpCode,
  HttpException,
  HttpStatus,
  NotFoundException,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiHeader, ApiOkResponse, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import {
  ARC_TESTNET_CHAIN_ID,
  createMerchantSchema,
  payoutWalletChallengeSchema,
  updateMerchantSchema,
  usernameClaimSchema,
  type CreateMerchantInput,
  type PayoutWalletChallengeInput,
  type UpdateMerchantInput,
  type UsernameClaimInput,
} from '@sidequest/shared';
import { randomBytes } from 'node:crypto';
import { Auth, DynamicAuthGuard } from '../auth/auth.guard';
import type { DynamicClaims } from '../auth/dynamic-jwt';
import { arcClient } from '../chain/arc';
import { isUniqueViolation, parseIfMatch } from '../common/if-match';
import { ZodPipe } from '../common/zod.pipe';
import { DbService, writeOutbox } from '../db/db.service';
import { UsersService } from '../users/users.service';
import { MerchantsService, MyMerchant } from './merchants.service';

const CHALLENGE_TTL_MS = 10 * 60_000;
const MAX_CHALLENGES_PER_HOUR = 10;
const PAYOUT_CHANGE_DELAY_HOURS = 24;

class CreateMerchantBody {
  @ApiProperty({ example: 'Mama Njeri’s Kitchen' }) name!: string;
  @ApiPropertyOptional() description?: string;
  @ApiProperty({ example: '+254 712 345 678' }) phone!: string;
  @ApiPropertyOptional({ example: 'KE' }) country?: string;
}

class UpdateMerchantBody {
  @ApiPropertyOptional() name?: string;
  @ApiPropertyOptional() description?: string;
  @ApiPropertyOptional() phone?: string;
  @ApiPropertyOptional() country?: string;
}

class PayoutChallengeBody {
  @ApiProperty({ example: '0x…' }) address!: string;
}

class PayoutChallenge {
  @ApiProperty() challengeId!: string;
  @ApiProperty({ description: 'Sign exactly this text with the payout wallet' }) message!: string;
  @ApiProperty() address!: string;
  @ApiProperty() expiresAt!: string;
}

class PayoutVerifyBody {
  @ApiProperty() challengeId!: string;
  @ApiProperty({ example: '0x…' }) signature!: string;
}

/**
 * A merchant account belongs to the signed-in member. Payout wallets are proven by signing a message
 * the server issues (the same pattern as username claims), and a change waits 24 hours.
 */
@ApiTags('merchant')
@ApiBearerAuth()
@UseGuards(DynamicAuthGuard)
@Controller('v1/merchant')
export class MerchantController {
  constructor(
    private readonly db: DbService,
    private readonly users: UsersService,
    private readonly merchants: MerchantsService,
  ) {}

  @Get()
  @ApiOkResponse({ type: MyMerchant })
  async mine(@Auth() auth: DynamicClaims): Promise<MyMerchant> {
    return this.db.tx(async (c) => {
      const me = await this.users.ensure(auth, c);
      const m = await this.merchants.membership(me.id, c);
      await this.merchants.promotePendingPayout(m.merchantId, c);
      return { merchant: await this.merchants.view(m.merchantId, c), role: m.role };
    });
  }

  /** Registers a business. It starts pending and stays off the map until staff approve it. */
  @Post()
  @ApiBody({ type: CreateMerchantBody })
  @ApiOkResponse({ type: MyMerchant })
  @HttpCode(201)
  async create(
    @Auth() auth: DynamicClaims,
    @Body(new ZodPipe(createMerchantSchema)) body: CreateMerchantBody & CreateMerchantInput,
  ): Promise<MyMerchant> {
    return this.db.tx(async (c) => {
      const me = await this.users.ensure(auth, c);
      const { rows } = await c.query<{ id: string }>(
        `INSERT INTO merchants (name, description, phone, country) VALUES ($1, $2, $3, $4) RETURNING id`,
        [body.name, body.description ?? null, body.phone, body.country],
      );
      const merchantId = rows[0].id;
      try {
        await c.query(`INSERT INTO merchant_members (merchant_id, user_id, role) VALUES ($1, $2, 'owner')`, [merchantId, me.id]);
      } catch (err) {
        if (isUniqueViolation(err)) throw new ConflictException('Your account already belongs to a merchant.');
        throw err;
      }
      await writeOutbox(c, { aggregateType: 'merchant', aggregateId: merchantId, type: 'merchant.created', payload: { name: body.name } });
      await c.query(
        `INSERT INTO audit_log (actor_type, actor_id, action, target_type, target_id) VALUES ('user', $1, 'merchant.create', 'merchant', $2)`,
        [me.id, merchantId],
      );
      return { merchant: await this.merchants.view(merchantId, c), role: 'owner' as const };
    });
  }

  @Patch()
  @ApiBody({ type: UpdateMerchantBody })
  @ApiHeader({ name: 'If-Match', required: true, description: 'merchant version' })
  @ApiOkResponse({ type: MyMerchant })
  async update(
    @Auth() auth: DynamicClaims,
    @Headers('if-match') ifMatch: string | undefined,
    @Body(new ZodPipe(updateMerchantSchema)) body: UpdateMerchantBody & UpdateMerchantInput,
  ): Promise<MyMerchant> {
    const expected = parseIfMatch(ifMatch);
    return this.db.tx(async (c) => {
      const me = await this.users.ensure(auth, c);
      const m = await this.merchants.require(me.id, 'profile', c);
      const { rowCount } = await c.query(
        `UPDATE merchants SET name = COALESCE($3, name), description = COALESCE($4, description),
                phone = COALESCE($5, phone), country = COALESCE($6, country)
          WHERE id = $1 AND version = $2 AND deleted_at IS NULL`,
        [m.merchantId, expected, body.name ?? null, body.description ?? null, body.phone ?? null, body.country ?? null],
      );
      if (!rowCount) throw new ConflictException('The business profile changed since you loaded it. Reload and try again.');
      await writeOutbox(c, { aggregateType: 'merchant', aggregateId: m.merchantId, type: 'merchant.updated', payload: body });
      return { merchant: await this.merchants.view(m.merchantId, c), role: m.role };
    });
  }

  @Post('payout-wallet/challenge')
  @ApiBody({ type: PayoutChallengeBody })
  @ApiOkResponse({ type: PayoutChallenge })
  @HttpCode(200)
  async payoutChallenge(
    @Auth() auth: DynamicClaims,
    @Body(new ZodPipe(payoutWalletChallengeSchema)) body: PayoutChallengeBody & PayoutWalletChallengeInput,
  ): Promise<PayoutChallenge> {
    return this.db.tx(async (c) => {
      const me = await this.users.ensure(auth, c);
      const m = await this.merchants.require(me.id, 'payout', c);
      const merchant = await this.merchants.view(m.merchantId, c);
      if (merchant.payoutWallet === body.address) throw new ConflictException('That wallet is already your payout wallet.');

      const { rows: recent } = await c.query<{ n: string }>(
        `SELECT count(*) AS n FROM wallet_challenges
          WHERE user_id = $1 AND purpose = 'payout_wallet' AND created_at > now() - interval '1 hour'`,
        [me.id],
      );
      if (Number(recent[0].n) >= MAX_CHALLENGES_PER_HOUR) throw new HttpException('Too many attempts. Try again in an hour.', HttpStatus.TOO_MANY_REQUESTS);

      const nonce = randomBytes(16).toString('hex');
      const issuedAt = new Date();
      const expiresAt = new Date(issuedAt.getTime() + CHALLENGE_TTL_MS);
      const change = !!merchant.payoutWallet;
      const message = [
        `SideQuest: set the payout wallet for ${merchant.name}`,
        '',
        change
          ? `This replaces your current payout wallet after a ${PAYOUT_CHANGE_DELAY_HOURS}-hour wait.`
          : 'Customer payments for this business will be sent to this wallet.',
        'Signing this does not move any funds.',
        '',
        `Merchant: ${merchant.id}`,
        `Wallet: ${body.address}`,
        `Chain ID: ${ARC_TESTNET_CHAIN_ID}`,
        `Nonce: ${nonce}`,
        `Issued At: ${issuedAt.toISOString()}`,
        `Expires At: ${expiresAt.toISOString()}`,
      ].join('\n');
      const { rows } = await c.query<{ id: string }>(
        `INSERT INTO wallet_challenges (user_id, purpose, address, message, nonce, subject, expires_at)
         VALUES ($1, 'payout_wallet', $2, $3, $4, $5, $6) RETURNING id`,
        [me.id, body.address, message, nonce, merchant.id, expiresAt],
      );
      return { challengeId: rows[0].id, message, address: body.address, expiresAt: expiresAt.toISOString() };
    });
  }

  /**
   * First wallet: takes effect now. A change: takes effect after 24 hours, so a hijacked session
   * cannot redirect payments instantly. Orders keep the address they were created with (Phase 3).
   */
  @Post('payout-wallet')
  @ApiBody({ type: PayoutVerifyBody })
  @ApiOkResponse({ type: MyMerchant })
  @HttpCode(200)
  async payoutVerify(
    @Auth() auth: DynamicClaims,
    @Body(new ZodPipe(usernameClaimSchema)) body: PayoutVerifyBody & UsernameClaimInput,
  ): Promise<MyMerchant> {
    const me = await this.users.ensure(auth);
    const m = await this.merchants.require(me.id, 'payout');
    const { rows } = await this.db.query<{ address: string; message: string; subject: string; expires_at: Date; used_at: Date | null }>(
      `SELECT address, message, subject, expires_at, used_at FROM wallet_challenges
        WHERE id = $1 AND user_id = $2 AND purpose = 'payout_wallet'`,
      [body.challengeId, me.id],
    );
    const ch = rows[0];
    if (!ch || ch.subject !== m.merchantId) throw new NotFoundException('Unknown wallet check. Start again.');
    if (ch.used_at) throw new GoneException('This wallet check was already used. Start again.');
    if (ch.expires_at.getTime() < Date.now()) throw new GoneException('This wallet check expired. Start again.');

    let valid = false;
    try {
      valid = await arcClient.verifyMessage({ address: ch.address as `0x${string}`, message: ch.message, signature: body.signature as `0x${string}` });
    } catch {
      valid = false;
    }
    if (!valid) throw new BadRequestException('The signature does not match that wallet.');

    return this.db.tx(async (c) => {
      const spent = await c.query(`UPDATE wallet_challenges SET used_at = now() WHERE id = $1 AND used_at IS NULL RETURNING id`, [body.challengeId]);
      if (!spent.rowCount) throw new GoneException('This wallet check was already used. Start again.');
      const { rows: cur } = await c.query<{ payout_wallet: string | null }>('SELECT payout_wallet FROM merchants WHERE id = $1 FOR UPDATE', [m.merchantId]);
      if (!cur[0].payout_wallet) {
        await c.query(
          `UPDATE merchants SET payout_wallet = $2, payout_wallet_verified_at = now(), pending_payout_wallet = NULL, pending_payout_effective_at = NULL WHERE id = $1`,
          [m.merchantId, ch.address],
        );
        await writeOutbox(c, { aggregateType: 'merchant', aggregateId: m.merchantId, type: 'merchant.payout_wallet_verified', payload: { payoutWallet: ch.address } });
      } else {
        // TODO(Phase 3): also require an email or SMS confirmation before the change can take effect.
        await c.query(
          `UPDATE merchants SET pending_payout_wallet = $2, pending_payout_effective_at = now() + make_interval(hours => $3) WHERE id = $1`,
          [m.merchantId, ch.address, PAYOUT_CHANGE_DELAY_HOURS],
        );
        await writeOutbox(c, { aggregateType: 'merchant', aggregateId: m.merchantId, type: 'merchant.payout_wallet_change_requested', payload: { payoutWallet: ch.address } });
      }
      await c.query(
        `INSERT INTO audit_log (actor_type, actor_id, action, target_type, target_id, details)
         VALUES ('merchant_member', $1, 'merchant.payout_wallet', 'merchant', $2, $3)`,
        [me.id, m.merchantId, JSON.stringify({ address: ch.address, immediate: !cur[0].payout_wallet })],
      );
      return { merchant: await this.merchants.view(m.merchantId, c), role: m.role };
    });
  }
}
