import { Body, ConflictException, Controller, Get, Headers, Patch, PreconditionFailedException, Put, UseGuards } from '@nestjs/common';
import { ApiBody, ApiBearerAuth, ApiHeader, ApiOkResponse, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { setBirthDateSchema, updateProfileSchema, type SetBirthDateInput, type UpdateProfileInput } from '@sidequest/shared';
import { Auth, DynamicAuthGuard } from '../auth/auth.guard';
import type { DynamicClaims } from '../auth/dynamic-jwt';
import { ZodPipe } from '../common/zod.pipe';
import { DbService, writeOutbox } from '../db/db.service';
import { MeResponse, UsersService } from './users.service';

class UpdateMeBody {
  @ApiPropertyOptional({ maxLength: 40 }) displayName?: string;
  @ApiPropertyOptional({ example: 'KE' }) country?: string;
  @ApiPropertyOptional({ minimum: 1000, maximum: 50000, example: 8000 }) stepGoal?: number;
}

class BirthDateBody {
  @ApiProperty({ example: '1998-04-21', description: 'YYYY-MM-DD. Set once; used to choose quests, never shown to others.' })
  birthDate!: string;
}

@ApiTags('me')
@ApiBearerAuth()
@UseGuards(DynamicAuthGuard)
@Controller('v1/me')
export class UsersController {
  constructor(
    private readonly db: DbService,
    private readonly users: UsersService,
  ) {}

  /** Signs the player in: creates their row on first call, keeps the wallet in step with the token. */
  @Get()
  @ApiOkResponse({ type: MeResponse })
  async me(@Auth() auth: DynamicClaims): Promise<MeResponse> {
    return this.db.tx(async (c) => this.users.me((await this.users.ensure(auth, c)).id, c));
  }

  /** Optimistic concurrency: send the version you read in If-Match; a stale write gets 409. */
  @Patch()
  @ApiBody({ type: UpdateMeBody })
  @ApiHeader({ name: 'If-Match', required: true, description: 'version from GET /v1/me' })
  @ApiOkResponse({ type: MeResponse })
  async update(
    @Auth() auth: DynamicClaims,
    @Headers('if-match') ifMatch: string | undefined,
    @Body(new ZodPipe(updateProfileSchema)) body: UpdateMeBody & UpdateProfileInput,
  ): Promise<MeResponse> {
    const expected = Number(ifMatch?.replace(/"/g, ''));
    if (!Number.isInteger(expected)) throw new PreconditionFailedException('If-Match header with the current version is required');
    return this.db.tx(async (c) => {
      const { rows } = await c.query<{ id: string }>(
        `UPDATE users SET display_name = COALESCE($3, display_name), country = COALESCE($4, country),
              step_goal = COALESCE($5, step_goal)
          WHERE dynamic_user_id = $1 AND version = $2 AND deleted_at IS NULL
          RETURNING id`,
        [auth.sub, expected, body.displayName ?? null, body.country ?? null, body.stepGoal ?? null],
      );
      if (!rows[0]) throw new ConflictException('Profile changed since you loaded it. Reload and try again.');
      await writeOutbox(c, { aggregateType: 'user', aggregateId: rows[0].id, type: 'user.updated', payload: body });
      return this.users.me(rows[0].id, c);
    });
  }

  /**
   * Sets the birth date once. Sending the same date again is fine; a different date is refused, so a
   * teen cannot unlock 18+ quests by editing it. Corrections go through support.
   */
  @Put('birth-date')
  @ApiBody({ type: BirthDateBody })
  @ApiOkResponse({ type: MeResponse })
  async setBirthDate(
    @Auth() auth: DynamicClaims,
    @Body(new ZodPipe(setBirthDateSchema)) body: BirthDateBody & SetBirthDateInput,
  ): Promise<MeResponse> {
    return this.db.tx(async (c) => {
      const me = await this.users.ensure(auth, c);
      const { rows } = await c.query<{ id: string }>(
        `UPDATE users SET birth_date = $2 WHERE id = $1 AND (birth_date IS NULL OR birth_date = $2) RETURNING id`,
        [me.id, body.birthDate],
      );
      if (!rows[0]) throw new ConflictException('Your birth date is already set. Contact support to correct it.');
      await writeOutbox(c, { aggregateType: 'user', aggregateId: me.id, type: 'user.updated', payload: { birthDate: 'set' } });
      return this.users.me(me.id, c);
    });
  }
}
