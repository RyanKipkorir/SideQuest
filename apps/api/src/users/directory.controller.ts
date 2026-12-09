import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiQuery, ApiTags } from '@nestjs/swagger';
import { usernameSchema, userSearchSchema } from '@sidequest/shared';
import { Auth, DynamicAuthGuard } from '../auth/auth.guard';
import type { DynamicClaims } from '../auth/dynamic-jwt';
import { ZodPipe } from '../common/zod.pipe';
import { DbService } from '../db/db.service';
import { PUBLIC_SELECT, PublicUser, toPublic, UsersService, type PublicRow } from './users.service';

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

  @Get(':username')
  @ApiOkResponse({ type: PublicUser })
  async byUsername(@Auth() auth: DynamicClaims, @Param('username', new ZodPipe(usernameSchema)) username: string): Promise<PublicUser> {
    const me = await this.users.ensure(auth);
    return this.users.publicByUsername(me.id, username);
  }
}
