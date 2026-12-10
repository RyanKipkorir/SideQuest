import { RateLimit } from '../common/rate-limit';
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBody, ApiBearerAuth, ApiNoContentResponse, ApiOkResponse, ApiProperty, ApiTags } from '@nestjs/swagger';
import { friendRequestSchema, type FriendRequestInput } from '@sidequest/shared';
import type pg from 'pg';
import { Auth, DynamicAuthGuard } from '../auth/auth.guard';
import type { DynamicClaims } from '../auth/dynamic-jwt';
import { ZodPipe } from '../common/zod.pipe';
import { DbService, writeOutbox } from '../db/db.service';
import { PUBLIC_SELECT, PublicUser, toPublic, UsersService, type PublicRow } from '../users/users.service';

const MAX_PENDING_OUTGOING = 50;

class FriendRequestBody {
  @ApiProperty({ example: 'kipryan100' }) username!: string;
}

class FriendRequestView {
  @ApiProperty() id!: string;
  @ApiProperty({ type: PublicUser }) user!: PublicUser;
  @ApiProperty() createdAt!: string;
}

class FriendsOverview {
  @ApiProperty({ type: [PublicUser] }) friends!: PublicUser[];
  @ApiProperty({ type: [FriendRequestView], description: 'Requests waiting for you to accept or decline' }) incoming!: FriendRequestView[];
  @ApiProperty({ type: [FriendRequestView], description: 'Requests you sent that are still pending' }) outgoing!: FriendRequestView[];
}

type FriendshipRow = { id: string; requester_id: string; addressee_id: string; status: string };

/**
 * Friends: add by username (typed or scanned from a QR code), accept or decline requests, remove.
 * Declining or removing soft-deletes the row, so either side can ask again later.
 */
@ApiTags('friends')
@ApiBearerAuth()
@UseGuards(DynamicAuthGuard)
@Controller('v1/friends')
export class FriendsController {
  constructor(
    private readonly db: DbService,
    private readonly users: UsersService,
  ) {}

  @Get()
  @ApiOkResponse({ type: FriendsOverview })
  async overview(@Auth() auth: DynamicClaims): Promise<FriendsOverview> {
    const me = await this.users.ensure(auth);
    const { rows } = await this.db.query<PublicRow & { created_at: Date }>(
      `${PUBLIC_SELECT.replace('f.id AS friendship_id', 'f.id AS friendship_id, f.created_at')}
        WHERE f.id IS NOT NULL AND u.deleted_at IS NULL AND u.status = 'active'
        ORDER BY u.username`,
      [me.id],
    );
    const view = (r: PublicRow & { created_at: Date }) => ({ id: r.friendship_id!, user: toPublic(r), createdAt: r.created_at.toISOString() });
    return {
      friends: rows.filter((r) => r.relationship === 'friends').map(toPublic),
      incoming: rows.filter((r) => r.relationship === 'incoming').map(view),
      outgoing: rows.filter((r) => r.relationship === 'outgoing').map(view),
    };
  }

  /**
   * Sends a request. Safe to retry: an existing pending request is returned as is, and if the other
   * player already asked you, this accepts theirs instead of creating a second one.
   */
  @RateLimit({ limit: 20, windowSec: 60 })
  @Post('requests')
  @HttpCode(200)
  @ApiBody({ type: FriendRequestBody })
  @ApiOkResponse({ type: PublicUser, description: 'The other player, with the relationship after this call' })
  async request(
    @Auth() auth: DynamicClaims,
    @Body(new ZodPipe(friendRequestSchema)) body: FriendRequestBody & FriendRequestInput,
  ): Promise<PublicUser> {
    return this.db.tx(async (c) => {
      const me = await this.users.ensure(auth, c);
      if (!me.username) throw new ForbiddenException('Claim a username before adding friends.');
      const { rows: targets } = await c.query<{ id: string }>(
        `SELECT id FROM users WHERE username = $1 AND deleted_at IS NULL AND status = 'active'`,
        [body.username],
      );
      const target = targets[0];
      if (!target) throw new NotFoundException('No player with that username.');
      if (target.id === me.id) throw new BadRequestException("That's you.");

      const existing = await this.livePair(c, me.id, target.id);
      if (!existing) {
        const { rows: pending } = await c.query<{ n: string }>(
          `SELECT count(*) AS n FROM friendships WHERE requester_id = $1 AND status = 'pending' AND deleted_at IS NULL`,
          [me.id],
        );
        if (Number(pending[0].n) >= MAX_PENDING_OUTGOING) {
          throw new HttpException('You have too many pending requests. Wait for some answers first.', HttpStatus.TOO_MANY_REQUESTS);
        }
        try {
          await c.query('SAVEPOINT friend_insert');
          const { rows } = await c.query<{ id: string }>(
            `INSERT INTO friendships (requester_id, addressee_id) VALUES ($1, $2) RETURNING id`,
            [me.id, target.id],
          );
          await writeOutbox(c, { aggregateType: 'friendship', aggregateId: rows[0].id, type: 'friend.requested', payload: { from: me.id, to: target.id } });
        } catch (err) {
          // The other player asked at the same moment; fall through and handle their row.
          if ((err as { code?: string }).code !== '23505') throw err;
          await c.query('ROLLBACK TO SAVEPOINT friend_insert');
          const raced = await this.livePair(c, me.id, target.id);
          if (raced?.status === 'pending' && raced.addressee_id === me.id) await this.accept(c, raced.id, me.id);
        }
      } else if (existing.status === 'pending' && existing.addressee_id === me.id) {
        await this.accept(c, existing.id, me.id);
      }
      const { rows } = await c.query<PublicRow>(`${PUBLIC_SELECT} WHERE u.id = $2`, [me.id, target.id]);
      return toPublic(rows[0]);
    });
  }

  @Post('requests/:id/accept')
  @HttpCode(200)
  @ApiOkResponse({ type: PublicUser })
  async acceptRequest(@Auth() auth: DynamicClaims, @Param('id', new ParseUUIDPipe()) id: string): Promise<PublicUser> {
    return this.db.tx(async (c) => {
      const me = await this.users.ensure(auth, c);
      const row = await this.accept(c, id, me.id);
      const { rows } = await c.query<PublicRow>(`${PUBLIC_SELECT} WHERE u.id = $2`, [me.id, row.requester_id]);
      return toPublic(rows[0]);
    });
  }

  @Post('requests/:id/decline')
  @HttpCode(204)
  @ApiNoContentResponse()
  async decline(@Auth() auth: DynamicClaims, @Param('id', new ParseUUIDPipe()) id: string): Promise<void> {
    await this.db.tx(async (c) => {
      const me = await this.users.ensure(auth, c);
      const { rows } = await c.query<{ id: string }>(
        `UPDATE friendships SET status = 'declined', responded_at = now(), deleted_at = now()
          WHERE id = $1 AND addressee_id = $2 AND status = 'pending' AND deleted_at IS NULL RETURNING id`,
        [id, me.id],
      );
      if (!rows[0]) throw new NotFoundException('No pending request with that id.');
      await writeOutbox(c, { aggregateType: 'friendship', aggregateId: id, type: 'friend.declined' });
    });
  }

  /** Unfriend, or cancel a request you sent. To turn down a request sent to you, use decline. */
  @Delete(':userId')
  @HttpCode(204)
  @ApiNoContentResponse()
  async remove(@Auth() auth: DynamicClaims, @Param('userId', new ParseUUIDPipe()) userId: string): Promise<void> {
    await this.db.tx(async (c) => {
      const me = await this.users.ensure(auth, c);
      const { rows } = await c.query<{ id: string; status: string }>(
        `UPDATE friendships SET deleted_at = now()
          WHERE deleted_at IS NULL
            AND ((requester_id = $1 AND addressee_id = $2) OR (requester_id = $2 AND addressee_id = $1))
            AND (status = 'accepted' OR (status = 'pending' AND requester_id = $1))
          RETURNING id, status`,
        [me.id, userId],
      );
      if (!rows[0]) throw new NotFoundException('You are not friends and have no pending request to this player.');
      await writeOutbox(c, {
        aggregateType: 'friendship',
        aggregateId: rows[0].id,
        type: rows[0].status === 'accepted' ? 'friend.removed' : 'friend.cancelled',
      });
    });
  }

  private async livePair(c: pg.PoolClient, a: string, b: string): Promise<FriendshipRow | undefined> {
    const { rows } = await c.query<FriendshipRow>(
      `SELECT id, requester_id, addressee_id, status FROM friendships
        WHERE deleted_at IS NULL
          AND ((requester_id = $1 AND addressee_id = $2) OR (requester_id = $2 AND addressee_id = $1))
        FOR UPDATE`,
      [a, b],
    );
    return rows[0];
  }

  private async accept(c: pg.PoolClient, id: string, meId: string): Promise<FriendshipRow> {
    const { rows } = await c.query<FriendshipRow>(
      `UPDATE friendships SET status = 'accepted', responded_at = now()
        WHERE id = $1 AND addressee_id = $2 AND status = 'pending' AND deleted_at IS NULL
        RETURNING id, requester_id, addressee_id, status`,
      [id, meId],
    );
    if (!rows[0]) throw new NotFoundException('No pending request with that id.');
    await writeOutbox(c, { aggregateType: 'friendship', aggregateId: id, type: 'friend.accepted' });
    return rows[0];
  }
}
