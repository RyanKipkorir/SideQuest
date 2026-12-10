import { Controller, Get, NotFoundException, Param, Query, UseGuards } from '@nestjs/common';
import { RateLimit } from '../common/rate-limit';
import { ApiBearerAuth, ApiOkResponse, ApiProperty, ApiQuery, ApiTags } from '@nestjs/swagger';
import { usernameSchema, userSearchSchema } from '@sidequest/shared';
import { Auth, DynamicAuthGuard } from '../auth/auth.guard';
import type { DynamicClaims } from '../auth/dynamic-jwt';
import { ZodPipe } from '../common/zod.pipe';
import { DbService } from '../db/db.service';
import { PUBLIC_SELECT, PublicUser, toPublic, UsersService, type PublicRow } from './users.service';

class PaymentTarget {
  @ApiProperty() username!: string;
  @ApiProperty({ description: 'Arc wallet address, lowercase 0x' }) address!: string;
}

/** Finding other players by username, for friend requests and QR scans. Public fields only. */
@ApiTags('users')
@ApiBearerAuth()
@UseGuards(DynamicAuthGuard)
@Controller('v1/users')
export class DirectoryController {
  constructor(
    private readonly db: DbService,
    private readonly users: UsersService,
  ) {}

  @RateLimit({ limit: 60, windowSec: 60 })
  @Get('search')
  @ApiQuery({ name: 'q', description: 'At least 2 characters of a username' })
  @ApiOkResponse({ type: [PublicUser] })
  async search(@Auth() auth: DynamicClaims, @Query(new ZodPipe(userSearchSchema)) query: { q: string }): Promise<PublicUser[]> {
    if (!/^[a-z0-9_]+$/.test(query.q)) return [];
    const me = await this.users.ensure(auth);
    const prefix = query.q.replace(/_/g, '\\_') + '%'; // `_` is a LIKE wildcard
    const { rows } = await this.db.query<PublicRow>(
      `${PUBLIC_SELECT}
        WHERE u.username IS NOT NULL AND u.deleted_at IS NULL AND u.status = 'active' AND u.id <> $1
          AND (u.username LIKE $2 OR u.username % $3)
        ORDER BY (u.username LIKE $2) DESC, similarity(u.username, $3) DESC, u.username
        LIMIT 20`,
      [me.id, prefix, query.q],
    );
    return rows.map(toPublic);
  }

  /**
   * Where to send USDC to a player by username (Send screen). Signed-in players only; the app shows the
   * address and the sender confirms before anything is sent. Players without a wallet yet are a 404.
   */
  @RateLimit({ limit: 30, windowSec: 60 })
  @Get(':username/wallet')
  @ApiOkResponse({ type: PaymentTarget })
  async wallet(@Auth() auth: DynamicClaims, @Param('username', new ZodPipe(usernameSchema)) username: string): Promise<PaymentTarget> {
    await this.users.ensure(auth);
    const { rows } = await this.db.query<{ username: string; wallet_address: string | null }>(
      `SELECT username, wallet_address FROM users WHERE username = $1 AND deleted_at IS NULL AND status = 'active'`,
      [username],
    );
    if (!rows[0]?.wallet_address) throw new NotFoundException('No player with a wallet goes by that username.');
    return { username: rows[0].username, address: rows[0].wallet_address.toLowerCase() };
  }

  @Get(':username')
  @ApiOkResponse({ type: PublicUser })
  async byUsername(@Auth() auth: DynamicClaims, @Param('username', new ZodPipe(usernameSchema)) username: string): Promise<PublicUser> {
    const me = await this.users.ensure(auth);
    return this.users.publicByUsername(me.id, username);
  }
}
