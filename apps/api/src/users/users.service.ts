import { ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { AGE_BANDS, RELATIONSHIPS, ageBand, ageOn, type AgeBand, type Relationship } from '@sidequest/shared';
import type pg from 'pg';
import { credentialShapes, evmWalletFrom, type DynamicClaims } from '../auth/dynamic-jwt';
import { DbService, writeOutbox, type Queryable } from '../db/db.service';

export class MeResponse {
  @ApiProperty() id!: string;
  @ApiPropertyOptional({ nullable: true, type: String }) username!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) walletAddress!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) displayName!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) country!: string | null;
  @ApiProperty() level!: number;
  @ApiProperty() xp!: number;
  @ApiProperty() peakLevel!: number;
  @ApiPropertyOptional({ nullable: true, type: String, description: 'YYYY-MM-DD. Only ever returned to the player themselves.' })
  birthDate!: string | null;
  @ApiPropertyOptional({ nullable: true, type: Number }) age!: number | null;
  @ApiPropertyOptional({ nullable: true, enum: AGE_BANDS, description: 'Used to choose quests' }) ageBand!: AgeBand | null;
  @ApiProperty({ description: 'Daily step goal the player picked' }) stepGoal!: number;
  @ApiProperty({ description: 'Send back in If-Match when updating' }) version!: number;
  @ApiProperty() createdAt!: string;
}

/** What any signed-in player may see about another. No wallet address, no email. */
export class PublicUser {
  @ApiProperty() id!: string;
  @ApiProperty() username!: string;
  @ApiPropertyOptional({ nullable: true, type: String }) displayName!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) country!: string | null;
  @ApiProperty() level!: number;
  @ApiProperty() peakLevel!: number;
  @ApiProperty({ enum: RELATIONSHIPS }) relationship!: Relationship;
  @ApiPropertyOptional({ nullable: true, type: String, description: 'Friendship or request id, when there is one' })
  friendshipId!: string | null;
}

type MeRow = {
  id: string; username: string | null; wallet_address: string | null; display_name: string | null;
  country: string | null; birth_date: string | null; step_goal: number; version: string; created_at: Date; level: number; xp: string; peak_level: number;
};

export type PublicRow = {
  id: string; username: string; display_name: string | null; country: string | null;
  level: number; peak_level: number; relationship: Relationship; friendship_id: string | null;
};

export const toPublic = (r: PublicRow): PublicUser => ({
  id: r.id,
  username: r.username,
  displayName: r.display_name,
  country: r.country,
  level: r.level,
  peakLevel: r.peak_level,
  relationship: r.relationship,
  friendshipId: r.friendship_id,
});

/**
 * Public columns plus the viewer's relationship. `$1` is always the viewer's user id.
 * Declined and removed friendships are soft-deleted, so only live rows count.
 */
export const PUBLIC_SELECT = `
  SELECT u.id, u.username, u.display_name, u.country, p.level, p.peak_level,
         CASE WHEN u.id = $1 THEN 'self'
              WHEN f.id IS NULL THEN 'none'
              WHEN f.status = 'accepted' THEN 'friends'
              WHEN f.status = 'pending' AND f.requester_id = $1 THEN 'outgoing'
              WHEN f.status = 'pending' THEN 'incoming'
              ELSE 'none' END AS relationship,
         f.id AS friendship_id
    FROM users u
    JOIN player_progress p ON p.user_id = u.id
    LEFT JOIN friendships f ON f.deleted_at IS NULL
         AND ((f.requester_id = $1 AND f.addressee_id = u.id) OR (f.requester_id = u.id AND f.addressee_id = $1))`;

export type CurrentUser = { id: string; username: string | null; walletAddress: string | null };

@Injectable()
export class UsersService {
  constructor(private readonly db: DbService) {}

  /**
   * The signed-in player's row, created on first sight. Insert-or-select: a no-op ON CONFLICT DO UPDATE
   * would fire the version trigger on every read and make every client's If-Match stale.
   */
  async ensure(auth: DynamicClaims, client?: pg.PoolClient): Promise<CurrentUser> {
    const run = async (c: pg.PoolClient) => {
      const wallet = evmWalletFrom(auth) ?? null;
      const upsert = `
        WITH ins AS (
          INSERT INTO users (dynamic_user_id, wallet_address) VALUES ($1, $2)
          ON CONFLICT (dynamic_user_id) DO NOTHING
          RETURNING id, true AS inserted, wallet_address, username, status)
        SELECT id, inserted, wallet_address, username, status FROM ins
        UNION ALL
        SELECT id, false, wallet_address, username, status FROM users
         WHERE dynamic_user_id = $1 AND NOT EXISTS (SELECT 1 FROM ins)`;
      type Row = { id: string; inserted: boolean; wallet_address: string | null; username: string | null; status: string };
      let { rows } = await c.query<Row>(upsert, [auth.sub, wallet]);
      // A concurrent first sign-in can commit after this statement's snapshot; read again.
      if (!rows[0]) ({ rows } = await c.query<Row>(upsert, [auth.sub, wallet]));
      const user = rows[0];
      if (!wallet && !user.wallet_address) Logger.warn(`Signed-in token lists no EVM wallet and none is linked yet. Credentials: ${credentialShapes(auth)}`, 'Users');
      if (user.status !== 'active') throw new ForbiddenException('This account is suspended.');
      if (user.inserted) {
        await c.query('INSERT INTO player_progress (user_id) VALUES ($1)', [user.id]);
        await writeOutbox(c, { aggregateType: 'user', aggregateId: user.id, type: 'user.created' });
      } else if (wallet && !user.wallet_address) {
        await c.query('UPDATE users SET wallet_address = $2 WHERE id = $1', [user.id, wallet]);
        user.wallet_address = wallet;
      }
      return { id: user.id, username: user.username, walletAddress: user.wallet_address };
    };
    return client ? run(client) : this.db.tx(run);
  }

  async me(userId: string, client?: Queryable): Promise<MeResponse> {
    const q: Queryable = client ?? this.db;
    const { rows } = await q.query<MeRow>(
      `SELECT u.id, u.username, u.wallet_address, u.display_name, u.country, u.birth_date::text AS birth_date, u.step_goal, u.version, u.created_at,
              p.level, p.xp, p.peak_level
         FROM users u JOIN player_progress p ON p.user_id = u.id
        WHERE u.id = $1`,
      [userId],
    );
    const r = rows[0];
    if (!r) throw new NotFoundException();
    return {
      id: r.id,
      username: r.username,
      walletAddress: r.wallet_address,
      displayName: r.display_name,
      country: r.country,
      level: r.level,
      xp: Number(r.xp),
      peakLevel: r.peak_level,
      birthDate: r.birth_date,
      age: r.birth_date ? ageOn(r.birth_date) : null,
      ageBand: r.birth_date ? ageBand(ageOn(r.birth_date)) : null,
      stepGoal: r.step_goal,
      version: Number(r.version),
      createdAt: r.created_at.toISOString(),
    };
  }

  async publicByUsername(viewerId: string, username: string): Promise<PublicUser> {
    const { rows } = await this.db.query<PublicRow>(
      `${PUBLIC_SELECT} WHERE u.username = $2 AND u.deleted_at IS NULL AND u.status = 'active'`,
      [viewerId, username],
    );
    if (!rows[0]) throw new NotFoundException('No player with that username.');
    return toPublic(rows[0]);
  }
}
