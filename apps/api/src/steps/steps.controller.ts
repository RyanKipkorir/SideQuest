import { BadRequestException, Body, Controller, Get, Param, Put, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiOkResponse, ApiProperty, ApiPropertyOptional, ApiQuery, ApiTags } from '@nestjs/swagger';
import { STEP_SOURCES, assessDailySteps, dailyStepsSchema, isValidTimeZone, localTime, stepDaySchema, type DailyStepsInput } from '@sidequest/shared';
import { Auth, DynamicAuthGuard } from '../auth/auth.guard';
import type { DynamicClaims } from '../auth/dynamic-jwt';
import { ZodPipe } from '../common/zod.pipe';
import { DbService } from '../db/db.service';
import { UsersService } from '../users/users.service';

class DailyStepsBody {
  @ApiProperty({ example: 8421 }) steps!: number;
  @ApiPropertyOptional({ description: 'Metres from accurate GPS fixes' }) gpsDistanceM?: number;
  @ApiPropertyOptional({ description: 'Steps estimated from GPS distance' }) gpsEstimatedSteps?: number;
  @ApiPropertyOptional({ description: 'Steps dropped while in a vehicle' }) vehicleStepsDropped?: number;
  @ApiProperty({ enum: STEP_SOURCES }) source!: DailyStepsInput['source'];
  @ApiProperty({ example: 'Africa/Nairobi' }) timezone!: string;
}

class DailySteps {
  @ApiProperty({ example: '2026-12-08' }) day!: string;
  @ApiProperty() steps!: number;
  @ApiPropertyOptional({ nullable: true, type: Number }) gpsDistanceM!: number | null;
  @ApiProperty({ enum: STEP_SOURCES }) source!: DailyStepsInput['source'];
  @ApiProperty({ enum: ['device', 'gps_backed', 'suspicious'], description: 'Only the server’s verdict counts for rewards' })
  confidence!: 'device' | 'gps_backed' | 'suspicious';
  @ApiProperty({ type: [String] }) flags!: string[];
  @ApiProperty() updatedAt!: string;
}

const MAX_LATE_DAYS = 2;

/** YYYY-MM-DD of `now` in a timezone. */
function localDay(now: Date, timeZone: string) {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/**
 * Daily step totals. The phone re-sends today's running total; the server keeps the highest value,
 * rejects future days, and stores its own trust verdict next to the number.
 */
@ApiTags('me')
@ApiBearerAuth()
@UseGuards(DynamicAuthGuard)
@Controller('v1/me/steps')
export class StepsController {
  constructor(
    private readonly db: DbService,
    private readonly users: UsersService,
  ) {}

  @Put(':day')
  @ApiBody({ type: DailyStepsBody })
  @ApiOkResponse({ type: DailySteps })
  async put(
    @Auth() auth: DynamicClaims,
    @Param('day') rawDay: string,
    @Body(new ZodPipe(dailyStepsSchema)) body: DailyStepsBody & DailyStepsInput,
  ): Promise<DailySteps> {
    const day = stepDaySchema.safeParse(rawDay);
    if (!day.success) throw new BadRequestException('Use YYYY-MM-DD');
    if (!isValidTimeZone(body.timezone)) throw new BadRequestException('Unknown timezone');

    const now = new Date();
    const today = localDay(now, body.timezone);
    const oldest = localDay(new Date(now.getTime() - MAX_LATE_DAYS * 86_400_000), body.timezone);
    if (day.data > today) throw new BadRequestException('That day has not happened yet.');
    if (day.data < oldest) throw new BadRequestException(`Steps can be synced up to ${MAX_LATE_DAYS} days late.`);

    const elapsed = day.data === today ? localTime(now, body.timezone).minute * 60 + now.getUTCSeconds() : 86_400;
    const verdict = assessDailySteps(body, elapsed);

    const me = await this.users.ensure(auth);
    // Keep the higher total: a re-sent smaller number (a reinstall, a second phone) never erases steps.
    const { rows } = await this.db.query<DailyRow>(
      `INSERT INTO daily_steps (user_id, day, timezone, steps, gps_distance_m, gps_estimated_steps, vehicle_steps_dropped, source, confidence, flags)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       ON CONFLICT (user_id, day) DO UPDATE SET
         timezone = EXCLUDED.timezone, steps = EXCLUDED.steps, gps_distance_m = EXCLUDED.gps_distance_m,
         gps_estimated_steps = EXCLUDED.gps_estimated_steps, vehicle_steps_dropped = EXCLUDED.vehicle_steps_dropped,
         source = EXCLUDED.source, confidence = EXCLUDED.confidence, flags = EXCLUDED.flags
       WHERE EXCLUDED.steps > daily_steps.steps
       RETURNING day::text, steps, gps_distance_m, source, confidence, flags, updated_at`,
      [me.id, day.data, body.timezone, body.steps, body.gpsDistanceM ?? null, body.gpsEstimatedSteps ?? null,
        body.vehicleStepsDropped ?? null, body.source, verdict.confidence, verdict.reasons],
    );
    const row =
      rows[0] ??
      (await this.db.query<DailyRow>(
        `SELECT day::text, steps, gps_distance_m, source, confidence, flags, updated_at FROM daily_steps WHERE user_id = $1 AND day = $2`,
        [me.id, day.data],
      )).rows[0];
    return toDaily(row);
  }

  @Get()
  @ApiQuery({ name: 'days', required: false, description: 'How many recent days, up to 90 (default 7)' })
  @ApiOkResponse({ type: [DailySteps] })
  async list(@Auth() auth: DynamicClaims, @Query('days') days?: string): Promise<DailySteps[]> {
    const n = Math.min(90, Math.max(1, Number(days) || 7));
    const me = await this.users.ensure(auth);
    const { rows } = await this.db.query<DailyRow>(
      `SELECT day::text, steps, gps_distance_m, source, confidence, flags, updated_at FROM daily_steps
        WHERE user_id = $1 ORDER BY day DESC LIMIT $2`,
      [me.id, n],
    );
    return rows.map(toDaily);
  }
}

type DailyRow = { day: string; steps: number; gps_distance_m: string | null; source: DailySteps['source']; confidence: DailySteps['confidence']; flags: string[]; updated_at: Date };

function toDaily(r: DailyRow): DailySteps {
  return {
    day: r.day,
    steps: r.steps,
    gpsDistanceM: r.gps_distance_m == null ? null : Number(r.gps_distance_m),
    source: r.source,
    confidence: r.confidence,
    flags: r.flags,
    updatedAt: r.updated_at.toISOString(),
  };
}
