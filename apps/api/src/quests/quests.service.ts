import { ConflictException, ForbiddenException, Injectable, NotFoundException, ServiceUnavailableException, UnprocessableEntityException } from '@nestjs/common';
import {
  EIP712_DOMAIN_NAMES,
  EIP712_TYPES,
  EIP712_VERSION,
  ARC_TESTNET_CHAIN_ID,
  ageOn,
  completionAttestorAbi,
  questAgeFit,
  questRegistryAbi,
  questVaultAbi,
  type CompleteChainQuestInput,
  type CreateChainQuestInput,
  type VoucherOfferInput,
} from '@sidequest/shared';
import { randomInt, randomUUID } from 'node:crypto';
import type pg from 'pg';
import { encodePacked, getAddress, keccak256, parseUnits, stringToHex, type Hex } from 'viem';
import { arcClient } from '../chain/arc';
import { DbService, type Queryable } from '../db/db.service';
import { notify } from '../orders/notify';
import { assertNotPaused, signForChain } from '../payments/protocol';
import type { CurrentUser } from '../users/users.service';
import { questsConfig } from './quests.config';

export type QuestRow = {
  id: string; creator_id: string; creator_wallet: string; title: string; description: string; category: string; difficulty: string;
  min_age: number | null; area: string; lat: number; lng: number; radius_m: number; tier: number; payout_model: number; max_winners: number;
  rank_split: number[]; model_params: string; entry_fee_minor: string; prize_pool_minor: string; deposit_minor: string; creation_fee_minor: string;
  join_opens_at: Date; ends_at: Date; settle_window_s: number; details_hash: string; permit_nonce: string; chain_quest_id: string | null;
  status: string; create_tx: string | null; finalize_tx: string | null; created_at: Date; creator_username?: string | null;
  joined?: string; finished?: string;
  sponsor_merchant_id: string | null; sponsor_wallet: string | null; sponsor_name?: string | null; review_reason: string | null;
};
export type CheckpointRow = {
  id: string; quest_id: string; seq: number; name: string; lat: number; lng: number; radius_m: number; location_id: string | null;
  checked_at?: Date | null;
};
export type OfferRow = {
  id: string; quest_id: string; merchant_id: string; title: string; value_minor: string; currency: 'KES' | 'USDC';
  max_vouchers: number | null; valid_days: number; issued?: string;
};
export type SponsorInput = { merchantId: string; wallet: string; checkpoints: { name: string; lat: number; lng: number; locationId: string }[]; voucher?: VoucherOfferInput };
export type EntryRow = {
  quest_id: string; wallet: string; user_id: string | null; join_nonce: string | null; joined_at: Date | null; join_tx: string | null;
  completion_rank: number | null; finished_at: Date | null; attested_at: Date | null; attest_tx: string | null; got_prize: boolean | null;
  winnings_minor: string | null; unlock_at: Date | null; winnings_credited_at: Date | null;
};

const FROM = `chain_quests q JOIN users u ON u.id = q.creator_id LEFT JOIN merchants sm ON sm.id = q.sponsor_merchant_id`;
const FIELDS = `q.*, u.username AS creator_username, sm.name AS sponsor_name,
  (SELECT count(*) FROM chain_quest_entries e WHERE e.quest_id = q.id AND e.joined_at IS NOT NULL) AS joined,
  (SELECT count(*) FROM chain_quest_entries e WHERE e.quest_id = q.id AND e.attested_at IS NOT NULL) AS finished`;

const sec = (d: Date) => BigInt(Math.floor(d.getTime() / 1000));
const usdc = (minor: string | bigint) => Number(minor) / 1e6;
/** Deterministic, unique uint256 nonce for one purpose of one row. */
const nonceFor = (...parts: string[]) => BigInt(keccak256(stringToHex(parts.join(':'))));
const ZERO = '0x0000000000000000000000000000000000000000' as const;
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const newVoucherCode = () => Array.from({ length: 10 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');

function metres(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const R = 6_371_000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

function domain(contract: 'QuestRegistry' | 'QuestVault' | 'CompletionAttestor', verifyingContract: `0x${string}`) {
  return { name: EIP712_DOMAIN_NAMES[contract], version: EIP712_VERSION, chainId: ARC_TESTNET_CHAIN_ID, verifyingContract };
}

const stringify = (m: Record<string, unknown>) => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, typeof v === 'bigint' ? v.toString() : v])) as Record<string, string>;

/**
 * Phase 4: on-chain quests. The API decides who may create, join and finish a quest and signs the
 * matching permit with the verifier (remote signer); the player's own wallet sends every transaction and
 * moves every USDC. Quest state shown in the app comes from chain events (QuestsIndexer).
 */
@Injectable()
export class QuestsService {
  constructor(private readonly db: DbService) {}

  private contracts() {
    const registry = questsConfig.registry();
    const vault = questsConfig.vault();
    const attestor = questsConfig.attestor();
    if (!questsConfig.enabled() || !registry || !vault || !attestor) {
      throw new ServiceUnavailableException('On-chain quests are not switched on. Quests in the app stay SIMULATED.');
    }
    return { registry, vault, attestor };
  }

  async list(q: Queryable, filter: 'open' | 'mine', userId?: string): Promise<QuestRow[]> {
    const where =
      filter === 'mine'
        ? `q.creator_id = $1 OR q.id IN (SELECT quest_id FROM chain_quest_entries WHERE user_id = $1)`
        : `q.status IN ('active', 'pending_review') AND q.ends_at > now()`;
    const { rows } = await q.query<QuestRow>(
      `SELECT ${FIELDS} FROM ${FROM} WHERE ${where} ORDER BY q.created_at DESC LIMIT 100`,
      filter === 'mine' ? [userId] : [],
    );
    return rows;
  }

  async get(q: Queryable, id: string): Promise<QuestRow> {
    const { rows } = await q.query<QuestRow>(`SELECT ${FIELDS} FROM ${FROM} WHERE q.id = $1`, [id]);
    if (!rows[0]) throw new NotFoundException('No such quest.');
    return rows[0];
  }

  async entry(q: Queryable, questId: string, wallet: string | null): Promise<EntryRow | null> {
    if (!wallet) return null;
    const { rows } = await q.query<EntryRow>(`SELECT * FROM chain_quest_entries WHERE quest_id = $1 AND wallet = $2`, [questId, wallet.toLowerCase()]);
    return rows[0] ?? null;
  }

  private async birthDate(q: Queryable, userId: string): Promise<string | null> {
    const { rows } = await q.query<{ birth_date: string | null }>(`SELECT birth_date::text AS birth_date FROM users WHERE id = $1`, [userId]);
    return rows[0]?.birth_date ?? null;
  }

  /** Writes the quest and signs a CreatePermit. Nothing moves until the creator's wallet calls createQuest. */
  async create(c: pg.PoolClient, user: CurrentUser, input: CreateChainQuestInput) {
    this.contracts(); // switched off answers 503 before any profile checks
    if (!user.walletAddress) throw new ConflictException('Your wallet is still being set up. Try again in a moment.');
    if (!user.username) throw new ForbiddenException('Claim your username before creating quests.');
    const birth = await this.birthDate(c, user.id);
    if (!birth) throw new ForbiddenException('Add your date of birth first: quests with money are for 18+.');
    if (ageOn(birth) < 18) throw new ForbiddenException('Quests with money are for 18+.');
    const id = await this.insert(c, user.id, user.walletAddress, input, null);
    // Checkpoints pinned on the map (no business location); players check in at each, in order.
    for (const [i, cp] of input.checkpoints.entries()) {
      await c.query(
        `INSERT INTO chain_quest_checkpoints (quest_id, seq, name, lat, lng, location_id) VALUES ($1, $2, $3, $4, $5, NULL)`,
        [id, i + 1, cp.name, cp.lat, cp.lng],
      );
    }
    return this.createPermit(c, user, id);
  }

  /**
   * Phase 5: a merchant-sponsored quest. Funded by the merchant's payout wallet (creator and sponsor on the
   * permit), labelled Sponsored, exempt from player levels, and held in 'review' until staff approve it.
   * No permit is signed before that.
   */
  async createSponsored(c: pg.PoolClient, user: CurrentUser, input: CreateChainQuestInput, sponsor: SponsorInput) {
    const id = await this.insert(c, user.id, sponsor.wallet, input, sponsor);
    for (const [i, cp] of sponsor.checkpoints.entries()) {
      await c.query(
        `INSERT INTO chain_quest_checkpoints (quest_id, seq, name, lat, lng, location_id) VALUES ($1, $2, $3, $4, $5, $6)`,
        [id, i + 1, cp.name, cp.lat, cp.lng, cp.locationId],
      );
    }
    if (sponsor.voucher) {
      const v = sponsor.voucher;
      await c.query(
        `INSERT INTO quest_voucher_offers (quest_id, merchant_id, title, value_minor, currency, max_vouchers, valid_days) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [id, sponsor.merchantId, v.title, v.valueMinor, v.currency, v.maxVouchers ?? null, v.validDays],
      );
    }
    return id;
  }

  /** Shared by players and sponsors: picks the tier from the chain and stores the draft. */
  private async insert(c: pg.PoolClient, userId: string, wallet: string, input: CreateChainQuestInput, sponsor: SponsorInput | null): Promise<string> {
    const { registry } = this.contracts();
    await assertNotPaused();

    const prize = parseUnits(String(input.prizePoolUsdc), 6);
    const entryFee = parseUnits(String(input.entryFeeUsdc), 6);
    // Tier: the smallest of Spark..Odyssey whose on-chain caps fit (Epic needs moderator review).
    let tier = -1;
    for (let t = 0; t <= 3; t++) {
      const [maxPrizePool, maxWinners] = await arcClient.readContract({ address: registry, abi: questRegistryAbi, functionName: 'tierConfigs', args: [BigInt(t)] });
      if (prize <= maxPrizePool && input.maxWinners <= Number(maxWinners)) {
        tier = t;
        break;
      }
    }
    if (tier < 0) throw new UnprocessableEntityException('That prize or number of winners is above what quests allow right now.');
    const [minSettle, maxSettle, maxFee] = await Promise.all([
      arcClient.readContract({ address: registry, abi: questRegistryAbi, functionName: 'MIN_SETTLE_WINDOW' }),
      arcClient.readContract({ address: registry, abi: questRegistryAbi, functionName: 'MAX_SETTLE_WINDOW' }),
      arcClient.readContract({ address: registry, abi: questRegistryAbi, functionName: 'maxCreationFee' }),
    ]);
    const settle = BigInt(Math.min(Number(maxSettle), Math.max(Number(minSettle), 24 * 3600)));
    const deposit = (prize * BigInt(questsConfig.depositBps())) / 10_000n;
    let creationFee = parseUnits(String(questsConfig.creationFeeUsdc()), 6);
    if (creationFee > maxFee) creationFee = maxFee;

    const id = randomUUID();
    const now = new Date(Math.floor(Date.now() / 1000) * 1000);
    const endsAt = new Date(now.getTime() + Math.round(input.durationHours * 3600) * 1000);
    const split = input.payoutModel === 2 ? input.rankSplitBps! : [];
    const details = { v: 1, id, sponsored: !!sponsor, title: input.title, description: input.description, category: input.category, difficulty: input.difficulty, minAge: input.minAge ?? null, area: input.area, lat: input.lat, lng: input.lng, radiusM: input.radiusM };
    const detailsHash = keccak256(stringToHex(JSON.stringify(details)));
    const nonce = nonceFor('create', id);
    await c.query(
      `INSERT INTO chain_quests (id, creator_id, creator_wallet, title, description, category, difficulty, min_age, area, lat, lng, radius_m,
         tier, payout_model, max_winners, rank_split, model_params, entry_fee_minor, prize_pool_minor, deposit_minor, creation_fee_minor,
         join_opens_at, ends_at, settle_window_s, details_hash, permit_nonce, sponsor_merchant_id, sponsor_wallet, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,'0x',$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28)`,
      [id, userId, wallet.toLowerCase(), input.title, input.description, input.category, input.difficulty, input.minAge ?? null, input.area,
       input.lat, input.lng, input.radiusM, tier, input.payoutModel, input.maxWinners, split, entryFee.toString(), prize.toString(), deposit.toString(),
       creationFee.toString(), now, endsAt, Number(settle), detailsHash, nonce.toString(),
       sponsor?.merchantId ?? null, sponsor?.wallet.toLowerCase() ?? null, sponsor ? 'review' : 'permit'],
    );
    return id;
  }

  /** (Re)signs the CreatePermit for a quest that is not on chain yet, with a fresh deadline. */
  async createPermit(q: Queryable, user: CurrentUser, id: string, sponsorMerchantId?: string) {
    const { registry } = this.contracts();
    const r = await this.get(q, id);
    if (r.sponsor_merchant_id ? r.sponsor_merchant_id !== sponsorMerchantId : r.creator_id !== user.id) throw new ForbiddenException();
    if (r.status === 'review') throw new ConflictException('Staff are still reviewing this sponsored quest.');
    if (r.status === 'rejected') throw new ConflictException(`Staff did not approve this quest: ${r.review_reason ?? 'no reason given'}`);
    if (r.status !== 'permit') throw new ConflictException('This quest is already on chain.');
    if (r.ends_at.getTime() < Date.now() + 10 * 60_000) throw new ConflictException('This draft has run out of time. Create the quest again.');
    const deadline = sec(new Date()) + BigInt(questsConfig.permitMinutes() * 60);
    const message = {
      creator: getAddress(r.creator_wallet), tier: r.tier, detailsHash: r.details_hash as Hex, payoutModel: r.payout_model, maxWinners: r.max_winners,
      rankSplitHash: keccak256(encodePacked(['uint16[]'], [r.rank_split])), modelParamsHash: keccak256(r.model_params as Hex),
      entryFee: BigInt(r.entry_fee_minor), prizePool: BigInt(r.prize_pool_minor), deposit: BigInt(r.deposit_minor), creationFee: BigInt(r.creation_fee_minor),
      joinOpensAt: sec(r.join_opens_at), endsAt: sec(r.ends_at), settleWindow: BigInt(r.settle_window_s),
      sponsor: r.sponsor_wallet ? getAddress(r.sponsor_wallet) : ZERO, nonce: BigInt(r.permit_nonce), deadline,
    };
    const signature = await signForChain({ domain: domain('QuestRegistry', registry), types: { CreatePermit: EIP712_TYPES.CreatePermit }, primaryType: 'CreatePermit', message });
    const total = BigInt(r.creation_fee_minor) + BigInt(r.prize_pool_minor) + BigInt(r.deposit_minor);
    return {
      questId: r.id,
      permit: stringify(message),
      rankSplitBps: r.rank_split,
      modelParams: r.model_params,
      signature,
      registry,
      approve: { spender: registry, amountMinor: total.toString(), amountUsdc: usdc(total) },
    };
  }

  /** Checks the player may join (age, timing, not the funder, not joined yet) and signs a JoinPermit. */
  async joinPermit(c: pg.PoolClient, user: CurrentUser, id: string) {
    const { registry, vault } = this.contracts();
    if (!user.walletAddress) throw new ConflictException('Your wallet is still being set up. Try again in a moment.');
    await assertNotPaused();
    const r = await this.get(c, id);
    if (!r.chain_quest_id) throw new ConflictException('This quest is not on chain yet.');
    const chainId = BigInt(r.chain_quest_id);
    const status = await arcClient.readContract({ address: registry, abi: questRegistryAbi, functionName: 'status', args: [chainId] });
    if (Number(status) !== 2) throw new ConflictException(Number(status) === 1 ? 'This quest is waiting for review.' : 'This quest is not open.');
    const now = Date.now();
    if (now < r.join_opens_at.getTime() || now >= r.ends_at.getTime()) throw new ConflictException('Joining is closed for this quest.');
    const wallet = user.walletAddress.toLowerCase();
    if (wallet === r.creator_wallet) throw new ForbiddenException('The quest’s funder cannot join it.');
    const birth = await this.birthDate(c, user.id);
    const fit = questAgeFit(
      { difficulty: r.difficulty as 'easy', category: r.category, visibility: 'public', entryFeeUsdc: usdc(r.entry_fee_minor), rewardPoolUsdc: usdc(r.prize_pool_minor), durationMin: (r.ends_at.getTime() - r.join_opens_at.getTime()) / 60_000, minAge: r.min_age ?? undefined },
      birth ? ageOn(birth) : null,
    );
    if (!birth) throw new ForbiddenException('Add your date of birth first: quests with prizes are for 18+.');
    if (!fit.allowed) throw new ForbiddenException(fit.reasons[0] ?? 'This quest is not available for your age.');
    if (await arcClient.readContract({ address: vault, abi: questVaultAbi, functionName: 'hasJoined', args: [chainId, getAddress(wallet)] })) {
      throw new ConflictException('You already joined this quest.');
    }
    const nonce = nonceFor('join', r.id, wallet);
    await c.query(
      `INSERT INTO chain_quest_entries (quest_id, wallet, user_id, join_nonce) VALUES ($1, $2, $3, $4)
       ON CONFLICT (quest_id, wallet) DO UPDATE SET user_id = EXCLUDED.user_id, join_nonce = EXCLUDED.join_nonce`,
      [r.id, wallet, user.id, nonce.toString()],
    );
    const message = { player: getAddress(wallet), questId: chainId, nonce, deadline: sec(new Date()) + BigInt(questsConfig.permitMinutes() * 60) };
    const signature = await signForChain({ domain: domain('QuestVault', vault), types: { JoinPermit: EIP712_TYPES.JoinPermit }, primaryType: 'JoinPermit', message });
    return {
      questId: r.id,
      chainQuestId: chainId.toString(),
      permit: stringify(message),
      signature,
      vault,
      approve: { spender: vault, amountMinor: r.entry_fee_minor, amountUsdc: usdc(r.entry_fee_minor) },
    };
  }

  /**
   * The player is at the finish: checks they joined on chain, the quest is running and the phone's
   * position is inside the finish circle, then signs a CompletionAttestation. Places are handed out in
   * the order players reach the finish (1-based).
   */
  async complete(c: pg.PoolClient, user: CurrentUser, id: string, pos: CompleteChainQuestInput) {
    const { vault, attestor } = this.contracts();
    if (!user.walletAddress) throw new ConflictException('Your wallet is still being set up.');
    const wallet = user.walletAddress.toLowerCase();
    await c.query(`SELECT 1 FROM chain_quests WHERE id = $1 FOR UPDATE`, [id]);
    const r = await this.get(c, id);
    if (!r.chain_quest_id) throw new ConflictException('This quest is not on chain yet.');
    const chainId = BigInt(r.chain_quest_id);
    const now = Date.now();
    if (now < r.join_opens_at.getTime() || now >= r.ends_at.getTime() - 60_000) throw new ConflictException('This quest is not running right now.');
    if (!(await arcClient.readContract({ address: vault, abi: questVaultAbi, functionName: 'hasJoined', args: [chainId, getAddress(wallet)] }))) {
      throw new ForbiddenException('Join the quest first.');
    }
    if (await arcClient.readContract({ address: attestor, abi: completionAttestorAbi, functionName: 'attested', args: [chainId, getAddress(wallet)] })) {
      throw new ConflictException('Your finish is already recorded.');
    }
    if (pos.accuracyM > 100) throw new UnprocessableEntityException('Your location is too rough. Wait for a better GPS fix and try again.');
    const away = metres(pos, { lat: r.lat, lng: r.lng });
    if (away > r.radius_m + Math.min(pos.accuracyM, 50)) {
      throw new UnprocessableEntityException(`You are ${Math.round(away)} m from the finish. Get within ${r.radius_m} m.`);
    }
    const { rows: missing } = await c.query<{ name: string }>(
      `SELECT cp.name FROM chain_quest_checkpoints cp
         LEFT JOIN chain_quest_checkins ci ON ci.checkpoint_id = cp.id AND ci.user_id = $2
        WHERE cp.quest_id = $1 AND ci.checkpoint_id IS NULL ORDER BY cp.seq LIMIT 1`,
      [id, user.id],
    );
    if (missing[0]) throw new ConflictException(`Check in at “${missing[0].name}” before the finish.`);
    const e = await this.entry(c, id, wallet);
    let rank = e?.completion_rank ?? null;
    if (rank == null) {
      const { rows } = await c.query<{ next: number }>(`SELECT COALESCE(max(completion_rank), 0) + 1 AS next FROM chain_quest_entries WHERE quest_id = $1`, [id]);
      rank = rows[0].next;
    }
    const finishedAt = sec(new Date(now - 5_000));
    const nonce = nonceFor('attest', r.id, wallet);
    await c.query(
      `INSERT INTO chain_quest_entries (quest_id, wallet, user_id, completion_rank, finished_at, attest_nonce) VALUES ($1, $2, $3, $4, to_timestamp($5), $6)
       ON CONFLICT (quest_id, wallet) DO UPDATE SET completion_rank = EXCLUDED.completion_rank, finished_at = EXCLUDED.finished_at, attest_nonce = EXCLUDED.attest_nonce`,
      [r.id, wallet, user.id, rank, Number(finishedAt), nonce.toString()],
    );
    const deadlineCap = sec(r.ends_at) - 30n;
    let deadline = sec(new Date()) + BigInt(questsConfig.permitMinutes() * 60);
    if (deadline > deadlineCap) deadline = deadlineCap;
    const message = { questId: chainId, player: getAddress(wallet), finishedAt, rank, nonce, deadline };
    const signature = await signForChain({
      domain: domain('CompletionAttestor', attestor),
      types: { CompletionAttestation: EIP712_TYPES.CompletionAttestation },
      primaryType: 'CompletionAttestation',
      message,
    });
    return { questId: r.id, chainQuestId: chainId.toString(), attestation: stringify(message), signature, attestor, rank };
  }

  /** Called by the indexer for each quest-contract log. Idempotent per (txHash, logIndex). */
  async applyEvent(c: pg.PoolClient, ev: { name: string; contract: string; args: Record<string, unknown>; txHash: string; logIndex: number; blockNumber: bigint; blockTime: Date }) {
    const a = ev.args;
    const chainQuestId = a.questId != null ? (a.questId as bigint).toString() : null;
    let questUuid: string | null = null;
    if (ev.name === 'QuestCreated') {
      const { rows } = await c.query<{ id: string }>(
        `UPDATE chain_quests SET chain_quest_id = $2, status = CASE WHEN tier = 4 THEN 'pending_review' ELSE 'active' END, create_tx = $3
          WHERE details_hash = $1 AND chain_quest_id IS NULL RETURNING id`,
        [(a.detailsHash as string).toLowerCase(), chainQuestId, ev.txHash],
      );
      questUuid = rows[0]?.id ?? (await c.query<{ id: string }>(`SELECT id FROM chain_quests WHERE chain_quest_id = $1`, [chainQuestId])).rows[0]?.id ?? null;
    } else if (chainQuestId) {
      questUuid = (await c.query<{ id: string }>(`SELECT id FROM chain_quests WHERE chain_quest_id = $1`, [chainQuestId])).rows[0]?.id ?? null;
    }
    const inserted = await c.query(
      `INSERT INTO chain_quest_events (tx_hash, log_index, contract, name, quest_id, block_number, args) VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT DO NOTHING RETURNING tx_hash`,
      [ev.txHash, ev.logIndex, ev.contract.toLowerCase(), ev.name, questUuid, ev.blockNumber.toString(), JSON.stringify(a, (_k, v) => (typeof v === 'bigint' ? v.toString() : v))],
    );
    if (!inserted.rows[0] || !questUuid) return questUuid ? 'duplicate' : 'unknown_quest';
    const player = typeof a.player === 'string' ? a.player.toLowerCase() : null;
    switch (ev.name) {
      case 'QuestApproved':
        await c.query(`UPDATE chain_quests SET status = 'active' WHERE id = $1`, [questUuid]);
        break;
      case 'QuestCancelled':
        await c.query(`UPDATE chain_quests SET status = 'cancelled' WHERE id = $1`, [questUuid]);
        break;
      case 'QuestFrozen':
        await c.query(`UPDATE chain_quests SET status = 'frozen' WHERE id = $1`, [questUuid]);
        break;
      case 'QuestFinalized':
        await c.query(`UPDATE chain_quests SET status = 'finalized', finalize_tx = $2 WHERE id = $1`, [questUuid, ev.txHash]);
        break;
      case 'PlayerJoined':
        await c.query(
          `INSERT INTO chain_quest_entries (quest_id, wallet, user_id, joined_at, join_tx, entry_fee_minor)
           VALUES ($1, $2, (SELECT id FROM users WHERE wallet_address = $2), $3, $4, $5)
           ON CONFLICT (quest_id, wallet) DO UPDATE SET joined_at = EXCLUDED.joined_at, join_tx = EXCLUDED.join_tx, entry_fee_minor = EXCLUDED.entry_fee_minor`,
          [questUuid, player, ev.blockTime, ev.txHash, String(a.entryFee ?? 0)],
        );
        break;
      case 'CompletionAttested':
        await c.query(
          `UPDATE chain_quest_entries SET attested_at = $3, attest_tx = $4, completion_rank = $5, finished_at = to_timestamp($6) WHERE quest_id = $1 AND wallet = $2`,
          [questUuid, player, ev.blockTime, ev.txHash, Number(a.rank), Number(a.finishedAt)],
        );
        if (player) await this.issueVoucher(c, questUuid, player);
        break;
      case 'CompletionPrizeSlot':
        await c.query(`UPDATE chain_quest_entries SET got_prize = $3 WHERE quest_id = $1 AND wallet = $2`, [questUuid, player, !!a.gotPrize]);
        break;
      case 'WinnerEntitled': {
        await c.query(`UPDATE chain_quest_entries SET winnings_minor = $3, unlock_at = to_timestamp($4) WHERE quest_id = $1 AND wallet = $2`, [
          questUuid, player, String(a.amount), Number(a.unlockAt),
        ]);
        const { rows } = await c.query<{ user_id: string | null; title: string }>(
          `SELECT e.user_id, q.title FROM chain_quest_entries e JOIN chain_quests q ON q.id = e.quest_id WHERE e.quest_id = $1 AND e.wallet = $2`,
          [questUuid, player],
        );
        if (rows[0]?.user_id) {
          await notify(c, { userId: rows[0].user_id }, {
            kind: 'quest.won',
            title: `You won ${usdc(a.amount as bigint)} USDC`,
            body: `Prize from “${rows[0].title}”. Claim it from the quest page.`,
            data: { questId: questUuid },
          });
        }
        break;
      }
      case 'WinningsCredited':
        await c.query(`UPDATE chain_quest_entries SET winnings_credited_at = $3 WHERE quest_id = $1 AND wallet = $2`, [questUuid, player, ev.blockTime]);
        break;
    }
    return 'applied';
  }

  async checkpoints(q: Queryable, questId: string, userId: string | null): Promise<CheckpointRow[]> {
    const { rows } = await q.query<CheckpointRow>(
      `SELECT cp.*, ci.checked_at FROM chain_quest_checkpoints cp
         LEFT JOIN chain_quest_checkins ci ON ci.checkpoint_id = cp.id AND ci.user_id = $2
        WHERE cp.quest_id = $1 ORDER BY cp.seq`,
      [questId, userId],
    );
    return rows;
  }

  async offer(q: Queryable, questId: string): Promise<OfferRow | null> {
    const { rows } = await q.query<OfferRow>(
      `SELECT o.*, (SELECT count(*) FROM vouchers v WHERE v.offer_id = o.id) AS issued FROM quest_voucher_offers o WHERE o.quest_id = $1`,
      [questId],
    );
    return rows[0] ?? null;
  }

  /**
   * Phase 5 check-in at a checkpoint, in order. Checks: joined on chain (indexed), the quest is running,
   * GPS accuracy, distance against the reported accuracy, and a plausible speed since the last check-in.
   */
  async checkIn(c: pg.PoolClient, user: CurrentUser, id: string, checkpointId: string, pos: CompleteChainQuestInput) {
    await c.query(`SELECT 1 FROM chain_quests WHERE id = $1 FOR UPDATE`, [id]);
    const r = await this.get(c, id);
    if (r.status !== 'active') throw new ConflictException('This quest is not running.');
    const now = Date.now();
    if (now < r.join_opens_at.getTime() || now >= r.ends_at.getTime() - 60_000) throw new ConflictException('This quest is not running right now.');
    const e = await this.entry(c, id, user.walletAddress);
    if (!e?.joined_at) throw new ForbiddenException('Join the quest first.');
    const cps = await this.checkpoints(c, id, user.id);
    const cp = cps.find((x) => x.id === checkpointId);
    if (!cp) throw new NotFoundException('No such checkpoint on this quest.');
    if (cp.checked_at) return { checkpointId, seq: cp.seq, checkedAt: cp.checked_at.toISOString(), alreadyCheckedIn: true };
    const before = cps.find((x) => x.seq < cp.seq && !x.checked_at);
    if (before) throw new ConflictException(`Check in at “${before.name}” first.`);
    if (pos.accuracyM > 100) throw new UnprocessableEntityException('Your location is too rough. Wait for a better GPS fix and try again.');
    const away = metres(pos, cp);
    if (away > cp.radius_m + Math.min(pos.accuracyM, 50)) {
      throw new UnprocessableEntityException(`You are ${Math.round(away)} m from ${cp.name}. Get within ${cp.radius_m} m.`);
    }
    const prev = [...cps].reverse().find((x) => x.checked_at);
    if (prev?.checked_at) {
      const secs = Math.max(1, (now - prev.checked_at.getTime()) / 1000);
      if (metres(prev, cp) / secs > 15) throw new UnprocessableEntityException('That was faster than anyone can travel between checkpoints. Try again in a moment.');
    }
    const { rows } = await c.query<{ checked_at: Date }>(
      `INSERT INTO chain_quest_checkins (checkpoint_id, quest_id, user_id, lat, lng, accuracy_m, distance_m) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING checked_at`,
      [cp.id, id, user.id, pos.lat, pos.lng, pos.accuracyM, away],
    );
    return { checkpointId, seq: cp.seq, checkedAt: rows[0].checked_at.toISOString(), alreadyCheckedIn: false };
  }

  /** One voucher per finisher (confirmed on chain), while the offer has some left. Idempotent. */
  async issueVoucher(c: pg.PoolClient, questId: string, wallet: string) {
    const { rows: offers } = await c.query<OfferRow & { user_id: string | null; merchant_name: string }>(
      `SELECT o.*, (SELECT id FROM users WHERE wallet_address = $2) AS user_id, m.name AS merchant_name
         FROM quest_voucher_offers o JOIN merchants m ON m.id = o.merchant_id WHERE o.quest_id = $1 FOR UPDATE OF o`,
      [questId, wallet],
    );
    const o = offers[0];
    if (!o?.user_id) return null;
    if (o.max_vouchers != null) {
      const { rows } = await c.query<{ n: number }>(`SELECT count(*)::int AS n FROM vouchers WHERE offer_id = $1`, [o.id]);
      if (rows[0].n >= o.max_vouchers) return null;
    }
    for (let attempt = 0; attempt < 5; attempt++) {
      const { rows } = await c.query<{ id: string }>(
        `INSERT INTO vouchers (offer_id, quest_id, merchant_id, user_id, code, expires_at)
         VALUES ($1, $2, $3, $4, $5, now() + make_interval(days => $6))
         ON CONFLICT DO NOTHING RETURNING id`,
        [o.id, questId, o.merchant_id, o.user_id, newVoucherCode(), o.valid_days],
      );
      if (rows[0]) {
        await notify(c, { userId: o.user_id }, {
          kind: 'voucher.issued',
          title: `Voucher: ${o.title}`,
          body: `From ${o.merchant_name}. Show the code at the counter; it works once.`,
          data: { voucherId: rows[0].id, questId },
        });
        return rows[0].id;
      }
      const { rows: has } = await c.query(`SELECT 1 FROM vouchers WHERE offer_id = $1 AND user_id = $2`, [o.id, o.user_id]);
      if (has[0]) return null;
    }
    return null;
  }

  /** Quests past endsAt + settleWindow that nobody has finalized yet (for the keeper and the app's Settle button). */
  async finalizable(q: Queryable) {
    const { rows } = await q.query<{ id: string; chain_quest_id: string }>(
      `SELECT id, chain_quest_id FROM chain_quests WHERE status = 'active' AND chain_quest_id IS NOT NULL
         AND ends_at + make_interval(secs => settle_window_s) < now() ORDER BY ends_at LIMIT 50`,
    );
    return rows;
  }
}


