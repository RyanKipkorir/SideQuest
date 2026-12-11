import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import { RateLimit } from '../common/rate-limit';
import { ApiBearerAuth, ApiBody, ApiOkResponse, ApiProperty, ApiPropertyOptional, ApiQuery, ApiTags } from '@nestjs/swagger';
import {
  PAYOUT_MODELS,
  QUEST_TIERS,
  completeChainQuestSchema,
  createChainQuestSchema,
  type CompleteChainQuestInput,
  type CreateChainQuestInput,
} from '@sidequest/shared';
import { Auth, DynamicAuthGuard } from '../auth/auth.guard';
import type { DynamicClaims } from '../auth/dynamic-jwt';
import { ZodPipe } from '../common/zod.pipe';
import { DbService } from '../db/db.service';
import { UsersService } from '../users/users.service';
import { questsConfig } from './quests.config';
import { QuestsService, type CheckpointRow, type EntryRow, type OfferRow, type QuestRow } from './quests.service';

class ChainQuestEntryView {
  @ApiProperty() joined!: boolean;
  @ApiPropertyOptional({ nullable: true, type: String }) joinTx!: string | null;
  @ApiProperty() finished!: boolean;
  @ApiPropertyOptional({ nullable: true, type: Number }) rank!: number | null;
  @ApiPropertyOptional({ nullable: true, type: Boolean }) gotPrize!: boolean | null;
  @ApiPropertyOptional({ nullable: true, type: Number }) winningsUsdc!: number | null;
  @ApiPropertyOptional({ nullable: true, type: String }) unlockAt!: string | null;
  @ApiProperty() winningsCredited!: boolean;
}

export class CheckpointView {
  @ApiProperty() id!: string;
  @ApiProperty() seq!: number;
  @ApiProperty() name!: string;
  @ApiProperty() lat!: number;
  @ApiProperty() lng!: number;
  @ApiProperty() radiusM!: number;
  @ApiProperty({ description: "A merchant's location (Phase 5 merchant checkpoint)" }) atMerchant!: boolean;
  @ApiPropertyOptional({ nullable: true, type: String, description: 'When you checked in here' }) checkedInAt!: string | null;
}

export class VoucherOfferView {
  @ApiProperty() title!: string;
  @ApiProperty({ description: 'What one voucher is worth to the business, minor units' }) valueMinor!: string;
  @ApiProperty({ enum: ['KES', 'USDC'] }) currency!: string;
  @ApiPropertyOptional({ nullable: true, type: Number, description: 'Only the first N finishers' }) maxVouchers!: number | null;
  @ApiProperty() issued!: number;
  @ApiProperty() validDays!: number;
}

export class ChainQuestView {
  @ApiProperty() id!: string;
  @ApiPropertyOptional({ nullable: true, type: String, description: 'QuestRegistry id once created on chain' }) chainQuestId!: string | null;
  @ApiProperty({ enum: ['review', 'rejected', 'permit', 'pending_review', 'active', 'cancelled', 'frozen', 'finalized'] }) status!: string;
  @ApiProperty() title!: string;
  @ApiProperty() description!: string;
  @ApiProperty() category!: string;
  @ApiProperty({ enum: ['easy', 'moderate', 'hard', 'epic'] }) difficulty!: string;
  @ApiPropertyOptional({ nullable: true, type: Number }) minAge!: number | null;
  @ApiProperty() area!: string;
  @ApiProperty() lat!: number;
  @ApiProperty() lng!: number;
  @ApiProperty() radiusM!: number;
  @ApiProperty({ enum: QUEST_TIERS }) tier!: string;
  @ApiProperty() payoutModel!: number;
  @ApiProperty({ enum: PAYOUT_MODELS }) payoutModelName!: string;
  @ApiProperty() maxWinners!: number;
  @ApiProperty({ type: [Number] }) rankSplitBps!: number[];
  @ApiProperty() entryFeeUsdc!: number;
  @ApiProperty() prizePoolUsdc!: number;
  @ApiProperty() depositUsdc!: number;
  @ApiProperty() creationFeeUsdc!: number;
  @ApiProperty() joinOpensAt!: string;
  @ApiProperty() endsAt!: string;
  @ApiProperty({ description: 'Anyone may finalize after this time' }) settlesAt!: string;
  @ApiProperty() creatorUsername!: string;
  @ApiProperty() isCreator!: boolean;
  @ApiProperty() joinedCount!: number;
  @ApiProperty() finishedCount!: number;
  @ApiPropertyOptional({ nullable: true, type: String }) createTx!: string | null;
  @ApiPropertyOptional({ nullable: true, type: ChainQuestEntryView }) me!: ChainQuestEntryView | null;
  @ApiProperty({ description: 'Phase 5: funded by a merchant; labelled Sponsored' }) sponsored!: boolean;
  @ApiPropertyOptional({ nullable: true, type: String }) sponsorName!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String, description: "Staff's reason, for sponsored quests" }) reviewReason!: string | null;
  @ApiProperty({ type: [CheckpointView] }) checkpoints!: CheckpointView[];
  @ApiPropertyOptional({ nullable: true, type: VoucherOfferView }) voucherOffer!: VoucherOfferView | null;
}

class CheckInView {
  @ApiProperty() checkpointId!: string;
  @ApiProperty() seq!: number;
  @ApiProperty() checkedAt!: string;
  @ApiProperty() alreadyCheckedIn!: boolean;
}

class MyVoucherView {
  @ApiProperty() id!: string;
  @ApiProperty() code!: string;
  @ApiProperty() title!: string;
  @ApiProperty() merchantName!: string;
  @ApiProperty() questId!: string;
  @ApiProperty() questTitle!: string;
  @ApiProperty() issuedAt!: string;
  @ApiProperty() expiresAt!: string;
  @ApiPropertyOptional({ nullable: true, type: String }) redeemedAt!: string | null;
  @ApiProperty({ enum: ['ready', 'redeemed', 'expired'] }) state!: 'ready' | 'redeemed' | 'expired';
}

class ApproveStep {
  @ApiProperty() spender!: string;
  @ApiProperty() amountMinor!: string;
  @ApiProperty() amountUsdc!: number;
}
class CreatePermitView {
  @ApiProperty() questId!: string;
  @ApiProperty({ type: Object, description: 'CreatePermit fields; integers as decimal strings' }) permit!: Record<string, string>;
  @ApiProperty({ type: [Number] }) rankSplitBps!: number[];
  @ApiProperty() modelParams!: string;
  @ApiProperty() signature!: string;
  @ApiProperty() registry!: string;
  @ApiProperty({ type: ApproveStep }) approve!: ApproveStep;
}
class JoinPermitView {
  @ApiProperty() questId!: string;
  @ApiProperty() chainQuestId!: string;
  @ApiProperty({ type: Object }) permit!: Record<string, string>;
  @ApiProperty() signature!: string;
  @ApiProperty() vault!: string;
  @ApiProperty({ type: ApproveStep }) approve!: ApproveStep;
}
class CompletionView {
  @ApiProperty() questId!: string;
  @ApiProperty() chainQuestId!: string;
  @ApiProperty({ type: Object }) attestation!: Record<string, string>;
  @ApiProperty() signature!: string;
  @ApiProperty() attestor!: string;
  @ApiProperty() rank!: number;
}
class QuestsChainConfig {
  @ApiProperty() enabled!: boolean;
  @ApiPropertyOptional({ nullable: true, type: String }) registry!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) vault!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) attestor!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) moderation!: string | null;
  @ApiProperty() depositBps!: number;
}
class QuestCheckpointBody {
  @ApiProperty() name!: string;
  @ApiProperty() lat!: number;
  @ApiProperty() lng!: number;
}
export class CreateChainQuestBody {
  @ApiProperty() title!: string;
  @ApiPropertyOptional() description?: string;
  @ApiPropertyOptional() category?: string;
  @ApiProperty({ enum: ['easy', 'moderate', 'hard'] }) difficulty!: 'easy' | 'moderate' | 'hard';
  @ApiPropertyOptional() minAge?: number;
  @ApiPropertyOptional() area?: string;
  @ApiProperty() lat!: number;
  @ApiProperty() lng!: number;
  @ApiPropertyOptional() radiusM?: number;
  @ApiProperty({ enum: [0, 1, 2], description: '0 EqualShare, 1 FirstN, 2 Ranked' }) payoutModel!: 0 | 1 | 2;
  @ApiProperty() maxWinners!: number;
  @ApiPropertyOptional({ type: [Number] }) rankSplitBps?: number[];
  @ApiProperty() entryFeeUsdc!: number;
  @ApiProperty() prizePoolUsdc!: number;
  @ApiProperty() durationHours!: number;
  @ApiPropertyOptional({ type: [QuestCheckpointBody], description: 'Stops on the way, in order (pinned on the map)' }) checkpoints?: QuestCheckpointBody[];
}
class CompleteBody {
  @ApiProperty() lat!: number;
  @ApiProperty() lng!: number;
  @ApiProperty() accuracyM!: number;
}

const usdc = (minor: string | null) => (minor == null ? null : Number(minor) / 1e6);

export function view(r: QuestRow, userId: string | null, e: EntryRow | null, cps: CheckpointRow[] = [], offer: OfferRow | null = null): ChainQuestView {
  return {
    sponsored: !!r.sponsor_merchant_id,
    sponsorName: r.sponsor_name ?? null,
    reviewReason: r.review_reason,
    checkpoints: cps.map((c) => ({
      id: c.id, seq: c.seq, name: c.name, lat: c.lat, lng: c.lng, radiusM: c.radius_m, atMerchant: !!c.location_id, checkedInAt: c.checked_at?.toISOString() ?? null,
    })),
    voucherOffer: offer
      ? { title: offer.title, valueMinor: String(offer.value_minor), currency: offer.currency, maxVouchers: offer.max_vouchers, issued: Number(offer.issued ?? 0), validDays: offer.valid_days }
      : null,
    id: r.id,
    chainQuestId: r.chain_quest_id,
    status: r.status,
    title: r.title,
    description: r.description,
    category: r.category,
    difficulty: r.difficulty,
    minAge: r.min_age,
    area: r.area,
    lat: r.lat,
    lng: r.lng,
    radiusM: r.radius_m,
    tier: QUEST_TIERS[r.tier],
    payoutModel: r.payout_model,
    payoutModelName: PAYOUT_MODELS[r.payout_model],
    maxWinners: r.max_winners,
    rankSplitBps: r.rank_split,
    entryFeeUsdc: usdc(r.entry_fee_minor)!,
    prizePoolUsdc: usdc(r.prize_pool_minor)!,
    depositUsdc: usdc(r.deposit_minor)!,
    creationFeeUsdc: usdc(r.creation_fee_minor)!,
    joinOpensAt: r.join_opens_at.toISOString(),
    endsAt: r.ends_at.toISOString(),
    settlesAt: new Date(r.ends_at.getTime() + r.settle_window_s * 1000).toISOString(),
    creatorUsername: r.creator_username ?? '',
    isCreator: r.creator_id === userId,
    joinedCount: Number(r.joined ?? 0),
    finishedCount: Number(r.finished ?? 0),
    createTx: r.create_tx,
    me: e
      ? {
          joined: !!e.joined_at,
          joinTx: e.join_tx,
          finished: !!e.attested_at,
          rank: e.attested_at ? e.completion_rank : null,
          gotPrize: e.got_prize,
          winningsUsdc: usdc(e.winnings_minor),
          unlockAt: e.unlock_at?.toISOString() ?? null,
          winningsCredited: !!e.winnings_credited_at,
        }
      : null,
  };
}

/**
 * Phase 4: LIVE on-chain quests on Arc Testnet. The API only signs permits; the player's wallet sends
 * every transaction (create, join, attest, claim). Nothing here moves funds.
 */
@ApiTags('quests')
@Controller('v1')
export class QuestsController {
  constructor(
    private readonly db: DbService,
    private readonly users: UsersService,
    private readonly quests: QuestsService,
  ) {}

  @Get('quests/chain/config')
  @ApiOkResponse({ type: QuestsChainConfig })
  config(): QuestsChainConfig {
    return {
      enabled: questsConfig.enabled(),
      registry: questsConfig.registry(),
      vault: questsConfig.vault(),
      attestor: questsConfig.attestor(),
      moderation: questsConfig.moderation(),
      depositBps: questsConfig.depositBps(),
    };
  }

  @Get('quests/chain')
  @ApiBearerAuth()
  @UseGuards(DynamicAuthGuard)
  @ApiQuery({ name: 'filter', required: false, enum: ['open', 'mine'] })
  @ApiOkResponse({ type: [ChainQuestView] })
  async list(@Auth() auth: DynamicClaims, @Query('filter') filter?: string): Promise<ChainQuestView[]> {
    const me = await this.users.ensure(auth);
    const rows = await this.quests.list(this.db, filter === 'mine' ? 'mine' : 'open', me.id);
    return Promise.all(
      rows.map(async (r) =>
        view(r, me.id, await this.quests.entry(this.db, r.id, me.walletAddress), await this.quests.checkpoints(this.db, r.id, me.id), await this.quests.offer(this.db, r.id)),
      ),
    );
  }

  @Get('quests/chain/:id')
  @ApiBearerAuth()
  @UseGuards(DynamicAuthGuard)
  @ApiOkResponse({ type: ChainQuestView })
  async get(@Auth() auth: DynamicClaims, @Param('id', ParseUUIDPipe) id: string): Promise<ChainQuestView> {
    const me = await this.users.ensure(auth);
    const r = await this.quests.get(this.db, id);
    return view(r, me.id, await this.quests.entry(this.db, id, me.walletAddress), await this.quests.checkpoints(this.db, id, me.id), await this.quests.offer(this.db, id));
  }

  @RateLimit({ limit: 10, windowSec: 60 })
  @Post('quests/chain')
  @HttpCode(200)
  @ApiBearerAuth()
  @UseGuards(DynamicAuthGuard)
  @ApiBody({ type: CreateChainQuestBody })
  @ApiOkResponse({ type: CreatePermitView })
  async create(@Auth() auth: DynamicClaims, @Body(new ZodPipe(createChainQuestSchema)) body: CreateChainQuestInput): Promise<CreatePermitView> {
    return this.db.tx(async (c) => this.quests.create(c, await this.users.ensure(auth, c), body));
  }

  @Post('quests/chain/:id/create-permit')
  @HttpCode(200)
  @ApiBearerAuth()
  @UseGuards(DynamicAuthGuard)
  @ApiOkResponse({ type: CreatePermitView })
  async createPermit(@Auth() auth: DynamicClaims, @Param('id', ParseUUIDPipe) id: string): Promise<CreatePermitView> {
    const me = await this.users.ensure(auth);
    return this.quests.createPermit(this.db, me, id);
  }

  @Post('quests/chain/:id/join-permit')
  @HttpCode(200)
  @ApiBearerAuth()
  @UseGuards(DynamicAuthGuard)
  @ApiOkResponse({ type: JoinPermitView })
  async join(@Auth() auth: DynamicClaims, @Param('id', ParseUUIDPipe) id: string): Promise<JoinPermitView> {
    return this.db.tx(async (c) => this.quests.joinPermit(c, await this.users.ensure(auth, c), id));
  }

  @Post('quests/chain/:id/complete')
  @HttpCode(200)
  @ApiBearerAuth()
  @UseGuards(DynamicAuthGuard)
  @ApiBody({ type: CompleteBody })
  @ApiOkResponse({ type: CompletionView })
  async complete(
    @Auth() auth: DynamicClaims,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(completeChainQuestSchema)) body: CompleteChainQuestInput,
  ): Promise<CompletionView> {
    return this.db.tx(async (c) => this.quests.complete(c, await this.users.ensure(auth, c), id, body));
  }

  /** Phase 5: check in at a checkpoint (in order) on the way to the finish. Off-chain; nothing moves. */
  @RateLimit({ limit: 30, windowSec: 60 })
  @Post('quests/chain/:id/checkpoints/:checkpointId/check-in')
  @HttpCode(200)
  @ApiBearerAuth()
  @UseGuards(DynamicAuthGuard)
  @ApiBody({ type: CompleteBody })
  @ApiOkResponse({ type: CheckInView })
  async checkIn(
    @Auth() auth: DynamicClaims,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('checkpointId', ParseUUIDPipe) checkpointId: string,
    @Body(new ZodPipe(completeChainQuestSchema)) body: CompleteChainQuestInput,
  ): Promise<CheckInView> {
    return this.db.tx(async (c) => this.quests.checkIn(c, await this.users.ensure(auth, c), id, checkpointId, body));
  }

  /** Phase 5: vouchers the player earned by finishing sponsored quests. */
  @Get('me/vouchers')
  @ApiBearerAuth()
  @UseGuards(DynamicAuthGuard)
  @ApiOkResponse({ type: [MyVoucherView] })
  async myVouchers(@Auth() auth: DynamicClaims): Promise<MyVoucherView[]> {
    const me = await this.users.ensure(auth);
    const { rows } = await this.db.query<{
      id: string; code: string; title: string; merchant_name: string; quest_id: string; quest_title: string; issued_at: Date; expires_at: Date; redeemed_at: Date | null;
    }>(
      `SELECT v.id, v.code, o.title, m.name AS merchant_name, q.id AS quest_id, q.title AS quest_title, v.issued_at, v.expires_at, v.redeemed_at
         FROM vouchers v JOIN quest_voucher_offers o ON o.id = v.offer_id JOIN merchants m ON m.id = v.merchant_id JOIN chain_quests q ON q.id = v.quest_id
        WHERE v.user_id = $1 ORDER BY v.redeemed_at IS NOT NULL, v.issued_at DESC LIMIT 100`,
      [me.id],
    );
    const now = Date.now();
    return rows.map((r) => ({
      id: r.id, code: r.code, title: r.title, merchantName: r.merchant_name, questId: r.quest_id, questTitle: r.quest_title,
      issuedAt: r.issued_at.toISOString(), expiresAt: r.expires_at.toISOString(), redeemedAt: r.redeemed_at?.toISOString() ?? null,
      state: r.redeemed_at ? 'redeemed' : r.expires_at.getTime() < now ? 'expired' : 'ready',
    }));
  }
}
