import { RateLimit } from '../common/rate-limit';
import {
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UnprocessableEntityException,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiOkResponse, ApiProperty, ApiPropertyOptional, ApiQuery, ApiTags } from '@nestjs/swagger';
import {
  VOUCHER_CODE_RE,
  questReviewSchema,
  redeemVoucherSchema,
  sponsoredQuestSchema,
  type QuestReviewInput,
  type RedeemVoucherInput,
  type SponsoredQuestInput,
} from '@sidequest/shared';
import { Auth, DynamicAuthGuard } from '../auth/auth.guard';
import type { DynamicClaims } from '../auth/dynamic-jwt';
import { ZodPipe } from '../common/zod.pipe';
import { DbService, type Queryable } from '../db/db.service';
import { MerchantsService } from '../merchants/merchants.service';
import { notify } from '../orders/notify';
import { UsersService } from '../users/users.service';
import { ChainQuestView, CreateChainQuestBody, view } from './quests.controller';
import { QuestsService, type QuestRow } from './quests.service';

class VoucherOfferBody {
  @ApiProperty({ example: 'Free flat white' }) title!: string;
  @ApiProperty({ description: 'Worth of one voucher to the business, minor units of currency' }) valueMinor!: number;
  @ApiPropertyOptional({ enum: ['KES', 'USDC'] }) currency?: 'KES' | 'USDC';
  @ApiPropertyOptional({ description: 'Only the first N finishers' }) maxVouchers?: number;
  @ApiPropertyOptional() validDays?: number;
}

class SponsoredQuestBody {
  @ApiProperty({ type: CreateChainQuestBody }) quest!: CreateChainQuestBody;
  @ApiPropertyOptional({ type: [String], description: 'Your locations, in the order players visit them' }) checkpointLocationIds?: string[];
  @ApiPropertyOptional({ type: VoucherOfferBody }) voucher?: VoucherOfferBody;
}

class ReviewBody {
  @ApiProperty({ enum: ['approved', 'rejected'] }) decision!: 'approved' | 'rejected';
  @ApiProperty({ example: 'Prize and checkpoints look right' }) reason!: string;
}

class RedeemBody {
  @ApiProperty({ example: 'K7P2QX9M4T' }) code!: string;
}

class AdminQuestView extends ChainQuestView {
  @ApiProperty() sponsorMerchantId!: string;
  @ApiProperty() createdAt!: string;
}

class VoucherCheckView {
  @ApiProperty() code!: string;
  @ApiProperty() title!: string;
  @ApiProperty({ description: 'Worth to the business, minor units of currency' }) valueMinor!: string;
  @ApiProperty({ enum: ['KES', 'USDC'] }) currency!: string;
  @ApiProperty() playerUsername!: string;
  @ApiProperty() questTitle!: string;
  @ApiProperty() issuedAt!: string;
  @ApiProperty() expiresAt!: string;
  @ApiPropertyOptional({ nullable: true, type: String }) redeemedAt!: string | null;
  @ApiProperty({ enum: ['ready', 'redeemed', 'expired'] }) state!: 'ready' | 'redeemed' | 'expired';
}

class VoucherStats {
  @ApiProperty() issued!: number;
  @ApiProperty() redeemed!: number;
  @ApiProperty({ type: [VoucherCheckView] }) recent!: VoucherCheckView[];
}

type VoucherRow = {
  id: string; code: string; title: string; value_minor: string; currency: string; username: string | null; quest_title: string;
  issued_at: Date; expires_at: Date; redeemed_at: Date | null; merchant_id: string;
};

const VOUCHER_SQL = `SELECT v.id, v.code, o.title, o.value_minor::text AS value_minor, o.currency, u.username, q.title AS quest_title,
       v.issued_at, v.expires_at, v.redeemed_at, v.merchant_id
  FROM vouchers v JOIN quest_voucher_offers o ON o.id = v.offer_id JOIN users u ON u.id = v.user_id JOIN chain_quests q ON q.id = v.quest_id`;

const voucherView = (r: VoucherRow): VoucherCheckView => ({
  code: r.code,
  title: r.title,
  valueMinor: r.value_minor,
  currency: r.currency,
  playerUsername: r.username ?? 'player',
  questTitle: r.quest_title,
  issuedAt: r.issued_at.toISOString(),
  expiresAt: r.expires_at.toISOString(),
  redeemedAt: r.redeemed_at?.toISOString() ?? null,
  state: r.redeemed_at ? 'redeemed' : r.expires_at.getTime() < Date.now() ? 'expired' : 'ready',
});

/**
 * Phase 5, merchants and quests together. Sponsored quests follow the brief's default until the open
 * decision is made: created from an approved merchant account, labelled Sponsored, exempt from player
 * levels, reviewed by staff. The merchant's payout wallet funds the prize; the API only signs permits.
 * Vouchers are goods or discounts given at the counter: no USDC moves when one is redeemed.
 */
@ApiTags('sponsors')
@ApiBearerAuth()
@UseGuards(DynamicAuthGuard)
@Controller('v1')
export class SponsorController {
  constructor(
    private readonly db: DbService,
    private readonly users: UsersService,
    private readonly merchants: MerchantsService,
    private readonly quests: QuestsService,
  ) {}

  private async full(q: Queryable, r: QuestRow, userId: string) {
    return view(r, userId, null, await this.quests.checkpoints(q, r.id, null), await this.quests.offer(q, r.id));
  }

  // ---- Merchant portal ----

  @Get('merchant/quests')
  @ApiOkResponse({ type: [ChainQuestView] })
  async mine(@Auth() auth: DynamicClaims): Promise<ChainQuestView[]> {
    const me = await this.users.ensure(auth);
    const m = await this.merchants.membership(me.id);
    const { rows } = await this.db.query<{ id: string }>(
      `SELECT id FROM chain_quests WHERE sponsor_merchant_id = $1 ORDER BY created_at DESC LIMIT 100`,
      [m.merchantId],
    );
    return Promise.all(rows.map(async ({ id }) => this.full(this.db, await this.quests.get(this.db, id), me.id)));
  }

  /** Owner only (it spends the business's USDC). Nothing is signed until staff approve it. */
  @RateLimit({ limit: 10, windowSec: 60 })
  @Post('merchant/quests')
  @HttpCode(200)
  @ApiBody({ type: SponsoredQuestBody })
  @ApiOkResponse({ type: ChainQuestView })
  async create(@Auth() auth: DynamicClaims, @Body(new ZodPipe(sponsoredQuestSchema)) body: SponsoredQuestInput): Promise<ChainQuestView> {
    return this.db.tx(async (c) => {
      const me = await this.users.ensure(auth, c);
      const m = await this.merchants.require(me.id, 'billing', c);
      await this.merchants.promotePendingPayout(m.merchantId, c);
      const { rows } = await c.query<{ status: string; payout_wallet: string | null }>(`SELECT status, payout_wallet FROM merchants WHERE id = $1`, [m.merchantId]);
      if (rows[0]?.status !== 'approved') throw new ForbiddenException('Only approved businesses can sponsor quests.');
      if (!rows[0].payout_wallet) throw new ConflictException('Verify your payout wallet first: it funds the prize.');
      const { rows: locs } = await c.query<{ id: string; name: string; lat: number; lng: number }>(
        `SELECT id, name, ST_Y(geo::geometry) AS lat, ST_X(geo::geometry) AS lng FROM merchant_locations
          WHERE merchant_id = $1 AND deleted_at IS NULL AND id = ANY($2::uuid[])`,
        [m.merchantId, body.checkpointLocationIds],
      );
      const byId = new Map(locs.map((l) => [l.id, l]));
      const checkpoints = body.checkpointLocationIds.map((id) => {
        const l = byId.get(id);
        if (!l) throw new UnprocessableEntityException('Checkpoints must be your own locations.');
        return { name: l.name, lat: l.lat, lng: l.lng, locationId: l.id };
      });
      const id = await this.quests.createSponsored(c, me, body.quest, { merchantId: m.merchantId, wallet: rows[0].payout_wallet, checkpoints, voucher: body.voucher });
      await c.query(
        `INSERT INTO audit_log (actor_type, actor_id, action, target_type, target_id, details) VALUES ('merchant_member', $1, 'quest.sponsor_created', 'chain_quest', $2, $3)`,
        [me.id, id, JSON.stringify({ merchantId: m.merchantId, prizeUsdc: body.quest.prizePoolUsdc })],
      );
      return this.full(c, await this.quests.get(c, id), me.id);
    });
  }

  /** After approval: the permit the payout wallet sends with createQuest (approve QuestRegistry first). */
  @Post('merchant/quests/:id/create-permit')
  @HttpCode(200)
  @ApiOkResponse({ description: 'Same shape as POST /v1/quests/chain/:id/create-permit' })
  async permit(@Auth() auth: DynamicClaims, @Param('id', ParseUUIDPipe) id: string) {
    const me = await this.users.ensure(auth);
    const m = await this.merchants.require(me.id, 'billing');
    return this.quests.createPermit(this.db, me, id, m.merchantId);
  }

  /** Look a code up before handing anything over: shows what it is worth and whether it is still good. */
  @RateLimit({ limit: 60, windowSec: 60 })
  @Get('merchant/vouchers/check')
  @ApiQuery({ name: 'code', required: true })
  @ApiOkResponse({ type: VoucherCheckView })
  async check(@Auth() auth: DynamicClaims, @Query('code') code: string): Promise<VoucherCheckView> {
    const me = await this.users.ensure(auth);
    const m = await this.merchants.membership(me.id);
    const clean = String(code ?? '').trim().toUpperCase();
    if (!VOUCHER_CODE_RE.test(clean)) throw new UnprocessableEntityException('That is not a SideQuest voucher code.');
    const { rows } = await this.db.query<VoucherRow>(`${VOUCHER_SQL} WHERE v.code = $1 AND v.merchant_id = $2`, [clean, m.merchantId]);
    if (!rows[0]) throw new NotFoundException('No voucher with that code for your business.');
    return voucherView(rows[0]);
  }

  /** Any member of the business may redeem. Each code works exactly once. */
  @RateLimit({ limit: 30, windowSec: 60 })
  @Post('merchant/vouchers/redeem')
  @HttpCode(200)
  @ApiBody({ type: RedeemBody })
  @ApiOkResponse({ type: VoucherCheckView })
  async redeem(@Auth() auth: DynamicClaims, @Body(new ZodPipe(redeemVoucherSchema)) body: RedeemVoucherInput): Promise<VoucherCheckView> {
    return this.db.tx(async (c) => {
      const me = await this.users.ensure(auth, c);
      const m = await this.merchants.membership(me.id, c);
      const { rows: found } = await c.query<{ id: string; redeemed_at: Date | null; expires_at: Date; user_id: string }>(
        `SELECT id, redeemed_at, expires_at, user_id FROM vouchers WHERE code = $1 AND merchant_id = $2 FOR UPDATE`,
        [body.code, m.merchantId],
      );
      const v = found[0];
      if (!v) throw new NotFoundException('No voucher with that code for your business.');
      if (v.redeemed_at) throw new ConflictException(`Already used on ${v.redeemed_at.toISOString().slice(0, 16).replace('T', ' ')} UTC.`);
      if (v.expires_at.getTime() < Date.now()) throw new ConflictException('This voucher has expired.');
      if (v.user_id === me.id) throw new ForbiddenException('You cannot redeem your own voucher.');
      await c.query(`UPDATE vouchers SET redeemed_at = now(), redeemed_by = $2 WHERE id = $1`, [v.id, me.id]);
      await c.query(
        `INSERT INTO audit_log (actor_type, actor_id, action, target_type, target_id, details) VALUES ('merchant_member', $1, 'voucher.redeemed', 'voucher', $2, $3)`,
        [me.id, v.id, JSON.stringify({ merchantId: m.merchantId })],
      );
      const { rows } = await c.query<VoucherRow>(`${VOUCHER_SQL} WHERE v.id = $1`, [v.id]);
      await notify(c, { userId: v.user_id }, { kind: 'voucher.redeemed', title: `Voucher used: ${rows[0].title}`, body: 'Enjoy it.', data: { voucherId: v.id } });
      return voucherView(rows[0]);
    });
  }

  @Get('merchant/vouchers')
  @ApiOkResponse({ type: VoucherStats })
  async stats(@Auth() auth: DynamicClaims): Promise<VoucherStats> {
    const me = await this.users.ensure(auth);
    const m = await this.merchants.membership(me.id);
    const [{ rows: n }, { rows }] = await Promise.all([
      this.db.query<{ issued: number; redeemed: number }>(
        `SELECT count(*)::int AS issued, count(redeemed_at)::int AS redeemed FROM vouchers WHERE merchant_id = $1`,
        [m.merchantId],
      ),
      this.db.query<VoucherRow>(`${VOUCHER_SQL} WHERE v.merchant_id = $1 AND v.redeemed_at IS NOT NULL ORDER BY v.redeemed_at DESC LIMIT 30`, [m.merchantId]),
    ]);
    return { issued: n[0].issued, redeemed: n[0].redeemed, recent: rows.map(voucherView) };
  }

  // ---- Staff review ----

  private async staff(auth: DynamicClaims) {
    const me = await this.users.ensure(auth);
    if (!(await this.merchants.isStaff(me.id))) throw new ForbiddenException('Staff only');
    return me;
  }

  @Get('admin/quests')
  @ApiQuery({ name: 'status', required: false, enum: ['review', 'all'] })
  @ApiOkResponse({ type: [AdminQuestView] })
  async reviewQueue(@Auth() auth: DynamicClaims, @Query('status') status?: string): Promise<AdminQuestView[]> {
    const me = await this.staff(auth);
    const { rows } = await this.db.query<{ id: string }>(
      `SELECT id FROM chain_quests WHERE sponsor_merchant_id IS NOT NULL AND ($1::text = 'all' OR status = 'review')
        ORDER BY (status = 'review') DESC, created_at DESC LIMIT 100`,
      [status === 'all' ? 'all' : 'review'],
    );
    return Promise.all(
      rows.map(async ({ id }) => {
        const r = await this.quests.get(this.db, id);
        return { ...(await this.full(this.db, r, me.id)), sponsorMerchantId: r.sponsor_merchant_id!, createdAt: r.created_at.toISOString() };
      }),
    );
  }

  @Post('admin/quests/:id/review')
  @HttpCode(200)
  @ApiBody({ type: ReviewBody })
  @ApiOkResponse({ type: ChainQuestView })
  async review(@Auth() auth: DynamicClaims, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(questReviewSchema)) body: QuestReviewInput): Promise<ChainQuestView> {
    const me = await this.staff(auth);
    return this.db.tx(async (c) => {
      const { rows } = await c.query<{ sponsor_merchant_id: string; title: string }>(
        `UPDATE chain_quests SET status = $2, review_reason = $3, reviewed_by = $4, reviewed_at = now(), updated_at = now()
          WHERE id = $1 AND status = 'review' AND sponsor_merchant_id IS NOT NULL RETURNING sponsor_merchant_id, title`,
        [id, body.decision === 'approved' ? 'permit' : 'rejected', body.reason, me.id],
      );
      if (!rows[0]) throw new ConflictException('This quest is not waiting for review.');
      await c.query(
        `INSERT INTO audit_log (actor_type, actor_id, action, target_type, target_id, details) VALUES ('staff', $1, $2, 'chain_quest', $3, $4)`,
        [me.id, `quest.${body.decision}`, id, JSON.stringify({ reason: body.reason })],
      );
      await notify(c, { merchantId: rows[0].sponsor_merchant_id }, {
        kind: `quest.${body.decision}`,
        title: body.decision === 'approved' ? `Approved: ${rows[0].title}` : `Not approved: ${rows[0].title}`,
        body: body.decision === 'approved' ? 'Publish it from Sponsor quests: your payout wallet funds the prize.' : body.reason,
        data: { questId: id },
      });
      return this.full(c, await this.quests.get(c, id), me.id);
    });
  }
}
