import { Body, ConflictException, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiNoContentResponse, ApiOkResponse, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import {
  LIVE_POSITION_MAX_AGE_S,
  SHARE_DURATIONS_MIN,
  isFreshFix,
  livePositionSchema,
  startLocationShareSchema,
  type LivePositionInput,
  type StartLocationShareInput,
} from '@sidequest/shared';
import type pg from 'pg';
import { Auth, DynamicAuthGuard } from '../auth/auth.guard';
import type { DynamicClaims } from '../auth/dynamic-jwt';
import { ZodPipe } from '../common/zod.pipe';
import { DbService, writeOutbox, type Queryable } from '../db/db.service';
import { UsersService } from '../users/users.service';

class StartShareBody {
  @ApiPropertyOptional({ type: [String], description: 'Friend user ids' }) friendIds?: string[];
  @ApiPropertyOptional({ description: 'Share with every current friend' }) allFriends?: boolean;
  @ApiProperty({ enum: SHARE_DURATIONS_MIN, description: 'Minutes until the share ends on its own' }) minutes!: number;
}

class PositionBody {
  @ApiProperty() lat!: number;
  @ApiProperty() lng!: number;
  @ApiPropertyOptional() accuracyM?: number;
  @ApiPropertyOptional() heading?: number;
  @ApiProperty({ description: 'When the phone took the fix (ISO)' }) recordedAt!: string;
}

class SharePerson {
  @ApiProperty() id!: string;
  @ApiProperty() username!: string;
  @ApiPropertyOptional({ nullable: true, type: String }) displayName!: string | null;
}

class OutgoingShare {
  @ApiProperty({ type: SharePerson }) viewer!: SharePerson;
  @ApiProperty() endsAt!: string;
}

class FriendLocation {
  @ApiProperty({ type: SharePerson }) user!: SharePerson;
  @ApiProperty() lat!: number;
  @ApiProperty() lng!: number;
  @ApiPropertyOptional({ nullable: true, type: Number }) accuracyM!: number | null;
  @ApiPropertyOptional({ nullable: true, type: Number }) heading!: number | null;
  @ApiProperty() recordedAt!: string;
  @ApiProperty({ description: 'When their share with you ends' }) endsAt!: string;
}

/** Accepted, not removed friendship between $1 and the other column. */
const FRIENDS_OF = `
  SELECT CASE WHEN f.requester_id = $1 THEN f.addressee_id ELSE f.requester_id END AS friend_id
    FROM friendships f
   WHERE f.status = 'accepted' AND f.deleted_at IS NULL AND (f.requester_id = $1 OR f.addressee_id = $1)`;

/**
 * Live location with friends. Opt-in, per friend or all friends, always time-limited and stoppable.
 * Only the latest position is kept, and it is deleted when the last share stops or ends.
 */
@ApiTags('location')
@ApiBearerAuth()
@UseGuards(DynamicAuthGuard)
@Controller('v1')
export class LocationController {
  constructor(
    private readonly db: DbService,
    private readonly users: UsersService,
  ) {}

  @Get('me/location/shares')
  @ApiOkResponse({ type: [OutgoingShare] })
  async myShares(@Auth() auth: DynamicClaims): Promise<OutgoingShare[]> {
    const me = await this.users.ensure(auth);
    return this.outgoing(this.db, me.id);
  }

  @Post('me/location/shares')
  @ApiBody({ type: StartShareBody })
  @ApiOkResponse({ type: [OutgoingShare] })
  async start(
    @Auth() auth: DynamicClaims,
    @Body(new ZodPipe(startLocationShareSchema)) body: StartShareBody & StartLocationShareInput,
  ): Promise<OutgoingShare[]> {
    return this.db.tx(async (c) => {
      const me = await this.users.ensure(auth, c);
      // Only current friends; ids that are not friends are ignored rather than revealed.
      const { rows: friends } = await c.query<{ friend_id: string }>(
        body.allFriends ? FRIENDS_OF : `${FRIENDS_OF} AND (CASE WHEN f.requester_id = $1 THEN f.addressee_id ELSE f.requester_id END) = ANY($2::uuid[])`,
        body.allFriends ? [me.id] : [me.id, body.friendIds],
      );
      if (!friends.length) throw new ConflictException('Add friends first: live location is only shared with friends.');
      await c.query(
        `INSERT INTO location_shares (owner_id, viewer_id, ends_at)
         SELECT $1, unnest($2::uuid[]), now() + make_interval(mins => $3)
         ON CONFLICT (owner_id, viewer_id) DO UPDATE SET ends_at = EXCLUDED.ends_at, stopped_at = NULL`,
        [me.id, friends.map((f) => f.friend_id), body.minutes],
      );
      await writeOutbox(c, {
        aggregateType: 'user',
        aggregateId: me.id,
        type: 'location.share_started',
        payload: { viewers: friends.length, minutes: body.minutes },
      });
      return this.outgoing(c, me.id);
    });
  }

  @Delete('me/location/shares')
  @HttpCode(204)
  @ApiNoContentResponse({ description: 'Stopped sharing with everyone; the stored position is deleted' })
  async stopAll(@Auth() auth: DynamicClaims): Promise<void> {
    await this.db.tx(async (c) => {
      const me = await this.users.ensure(auth, c);
      await c.query(`UPDATE location_shares SET stopped_at = now() WHERE owner_id = $1 AND stopped_at IS NULL`, [me.id]);
      await c.query(`DELETE FROM live_locations WHERE user_id = $1`, [me.id]);
      await writeOutbox(c, { aggregateType: 'user', aggregateId: me.id, type: 'location.share_stopped' });
    });
  }

  @Delete('me/location/shares/:viewerId')
  @HttpCode(204)
  @ApiNoContentResponse({ description: 'Stopped sharing with one friend' })
  async stopOne(@Auth() auth: DynamicClaims, @Param('viewerId', ParseUUIDPipe) viewerId: string): Promise<void> {
    await this.db.tx(async (c) => {
      const me = await this.users.ensure(auth, c);
      await c.query(`UPDATE location_shares SET stopped_at = now() WHERE owner_id = $1 AND viewer_id = $2 AND stopped_at IS NULL`, [me.id, viewerId]);
      await this.dropPositionIfUnshared(c, me.id);
    });
  }

  /** The phone sends its position while sharing. 409 tells it to stop: nothing is shared any more. */
  @Put('me/location')
  @HttpCode(204)
  @ApiBody({ type: PositionBody })
  @ApiNoContentResponse({ description: 'Stored (only the latest position is kept)' })
  async position(@Auth() auth: DynamicClaims, @Body(new ZodPipe(livePositionSchema)) body: PositionBody & LivePositionInput): Promise<void> {
    const recordedAt = new Date(body.recordedAt);
    if (!isFreshFix(recordedAt)) throw new ConflictException(`That position is older than ${LIVE_POSITION_MAX_AGE_S / 60} minutes.`);
    await this.db.tx(async (c) => {
      const me = await this.users.ensure(auth, c);
      if (!(await this.dropPositionIfUnshared(c, me.id))) throw new ConflictException('You are not sharing your location with anyone.');
      await c.query(
        `INSERT INTO live_locations (user_id, lat, lng, accuracy_m, heading, recorded_at) VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (user_id) DO UPDATE SET lat = EXCLUDED.lat, lng = EXCLUDED.lng, accuracy_m = EXCLUDED.accuracy_m,
           heading = EXCLUDED.heading, recorded_at = EXCLUDED.recorded_at, updated_at = now()
         WHERE EXCLUDED.recorded_at >= live_locations.recorded_at`,
        [me.id, body.lat, body.lng, body.accuracyM ?? null, body.heading ?? null, recordedAt],
      );
    });
  }

  /** Friends who are sharing with you right now, with a fresh fix. */
  @Get('friends/locations')
  @ApiOkResponse({ type: [FriendLocation] })
  async friendLocations(@Auth() auth: DynamicClaims): Promise<FriendLocation[]> {
    const me = await this.users.ensure(auth);
    const { rows } = await this.db.query<{
      id: string; username: string | null; display_name: string | null; lat: number; lng: number;
      accuracy_m: number | null; heading: number | null; recorded_at: Date; ends_at: Date;
    }>(
      `SELECT u.id, u.username, u.display_name, l.lat, l.lng, l.accuracy_m, l.heading, l.recorded_at, s.ends_at
         FROM location_shares s
         JOIN live_locations l ON l.user_id = s.owner_id
         JOIN users u ON u.id = s.owner_id AND u.deleted_at IS NULL AND u.status = 'active'
        WHERE s.viewer_id = $1 AND s.stopped_at IS NULL AND s.ends_at > now()
          AND l.recorded_at > now() - make_interval(secs => $2)
          AND s.owner_id IN (${FRIENDS_OF})
        ORDER BY l.recorded_at DESC`,
      [me.id, LIVE_POSITION_MAX_AGE_S],
    );
    return rows.map((r) => ({
      user: { id: r.id, username: r.username ?? 'player', displayName: r.display_name },
      lat: r.lat,
      lng: r.lng,
      accuracyM: r.accuracy_m,
      heading: r.heading,
      recordedAt: r.recorded_at.toISOString(),
      endsAt: r.ends_at.toISOString(),
    }));
  }

  /** True while the user still shares with a current friend; otherwise deletes their stored position. */
  private async dropPositionIfUnshared(c: pg.PoolClient, userId: string): Promise<boolean> {
    const { rows } = await c.query(
      `SELECT 1 FROM location_shares s
        WHERE s.owner_id = $1 AND s.stopped_at IS NULL AND s.ends_at > now() AND s.viewer_id IN (${FRIENDS_OF}) LIMIT 1`,
      [userId],
    );
    if (rows[0]) return true;
    await c.query(`DELETE FROM live_locations WHERE user_id = $1`, [userId]);
    return false;
  }

  private async outgoing(q: Queryable, userId: string): Promise<OutgoingShare[]> {
    const { rows } = await q.query<{ id: string; username: string | null; display_name: string | null; ends_at: Date }>(
      `SELECT u.id, u.username, u.display_name, s.ends_at
         FROM location_shares s JOIN users u ON u.id = s.viewer_id
        WHERE s.owner_id = $1 AND s.stopped_at IS NULL AND s.ends_at > now() AND s.viewer_id IN (${FRIENDS_OF})
        ORDER BY u.username`,
      [userId],
    );
    return rows.map((r) => ({ viewer: { id: r.id, username: r.username ?? 'player', displayName: r.display_name }, endsAt: r.ends_at.toISOString() }));
  }
}
