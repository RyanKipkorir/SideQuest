import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, NotFoundException, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiProperty, ApiPropertyOptional, ApiQuery, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { Auth, DynamicAuthGuard } from '../auth/auth.guard';
import type { DynamicClaims } from '../auth/dynamic-jwt';
import { metrics } from '../common/metrics';
import { RateLimit } from '../common/rate-limit';
import { ZodPipe } from '../common/zod.pipe';
import { DbService } from '../db/db.service';
import { MerchantsService } from '../merchants/merchants.service';
import { UsersService } from '../users/users.service';

class AuditEntry {
  @ApiProperty() id!: string;
  @ApiProperty() createdAt!: string;
  @ApiProperty({ enum: ['user', 'merchant_member', 'staff', 'system'] }) actorType!: string;
  @ApiPropertyOptional({ nullable: true, type: String }) actorId!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) actorUsername!: string | null;
  @ApiProperty() action!: string;
  @ApiPropertyOptional({ nullable: true, type: String }) targetType!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) targetId!: string | null;
  @ApiProperty({ type: Object }) details!: Record<string, unknown>;
}

class AdminUser {
  @ApiProperty() id!: string;
  @ApiPropertyOptional({ nullable: true, type: String }) username!: string | null;
  @ApiProperty({ enum: ['active', 'suspended'] }) status!: 'active' | 'suspended';
  @ApiPropertyOptional({ nullable: true, type: String }) walletAddress!: string | null;
  @ApiPropertyOptional({ nullable: true, enum: ['admin', 'moderator'] }) staffRole!: 'admin' | 'moderator' | null;
  @ApiProperty() createdAt!: string;
}

class UserStatusBody {
  @ApiProperty({ enum: ['active', 'suspended'] }) status!: 'active' | 'suspended';
  @ApiProperty() reason!: string;
}

class StaffGrantBody {
  @ApiProperty() username!: string;
  @ApiProperty({ enum: ['admin', 'moderator'] }) role!: 'admin' | 'moderator';
}

class LatencyMs {
  @ApiProperty() p50!: number;
  @ApiProperty() p95!: number;
  @ApiProperty() p99!: number;
  @ApiProperty() sample!: number;
}
class RouteStat {
  @ApiProperty() route!: string;
  @ApiProperty() count!: number;
  @ApiProperty() errors!: number;
  @ApiProperty() avgMs!: number;
  @ApiProperty() maxMs!: number;
}
class Metrics {
  @ApiProperty() upSeconds!: number;
  @ApiProperty() requests!: number;
  @ApiProperty({ type: Object }) byStatus!: Record<string, number>;
  @ApiProperty({ type: LatencyMs }) latencyMs!: LatencyMs;
  @ApiProperty({ type: Object }) rateLimited!: Record<string, number>;
  @ApiProperty({ type: [RouteStat] }) slowestRoutes!: RouteStat[];
}

const reason = z.string().trim().min(3).max(500);
const userStatusSchema = z.object({ status: z.enum(['active', 'suspended']), reason });
const staffGrantSchema = z.object({ username: z.string().trim().toLowerCase().regex(/^[a-z0-9_]{3,20}$/), role: z.enum(['admin', 'moderator']) });

/**
 * Phase 6 admin tools. Staff (admin or moderator) can read the audit log, find players and see live
 * metrics; only admins suspend players and grant or remove staff. Every change is written to the audit log.
 */
@ApiTags('admin')
@ApiBearerAuth()
@UseGuards(DynamicAuthGuard)
@Controller('v1/admin')
export class OpsController {
  constructor(
    private readonly db: DbService,
    private readonly users: UsersService,
    private readonly merchants: MerchantsService,
  ) {}

  private async staff(auth: DynamicClaims, need?: 'admin') {
    const me = await this.users.ensure(auth);
    const role = await this.merchants.isStaff(me.id);
    if (!role) throw new ForbiddenException('Staff only');
    if (need === 'admin' && role !== 'admin') throw new ForbiddenException('Admins only');
    return { userId: me.id, role };
  }

  @Get('metrics')
  @ApiOkResponse({ type: Metrics })
  async metrics(@Auth() auth: DynamicClaims): Promise<Metrics> {
    await this.staff(auth);
    return metrics.snapshot();
  }

  @Get('audit')
  @ApiQuery({ name: 'action', required: false, description: 'Prefix, e.g. merchant. or quest.' })
  @ApiQuery({ name: 'targetId', required: false })
  @ApiQuery({ name: 'before', required: false, description: 'ISO time; for paging' })
  @ApiOkResponse({ type: [AuditEntry] })
  async audit(
    @Auth() auth: DynamicClaims,
    @Query('action') action?: string,
    @Query('targetId') targetId?: string,
    @Query('before') before?: string,
  ): Promise<AuditEntry[]> {
    await this.staff(auth);
    if (targetId && !/^[0-9a-f-]{36}$/i.test(targetId)) throw new BadRequestException('targetId must be a uuid');
    if (before && Number.isNaN(Date.parse(before))) throw new BadRequestException('before must be an ISO time');
    const prefix = action ? action.replace(/[%_\\]/g, '\\$&').slice(0, 60) + '%' : null;
    const { rows } = await this.db.query<{
      id: string; created_at: Date; actor_type: string; actor_id: string | null; actor_username: string | null;
      action: string; target_type: string | null; target_id: string | null; details: Record<string, unknown>;
    }>(
      `SELECT a.id, a.created_at, a.actor_type, a.actor_id, u.username AS actor_username, a.action, a.target_type, a.target_id, a.details
         FROM audit_log a LEFT JOIN users u ON u.id = a.actor_id
        WHERE ($1::text IS NULL OR a.action LIKE $1)
          AND ($2::uuid IS NULL OR a.target_id = $2)
          AND ($3::timestamptz IS NULL OR a.created_at < $3)
        ORDER BY a.created_at DESC
        LIMIT 100`,
      [prefix, targetId ?? null, before ?? null],
    );
    return rows.map((r) => ({
      id: r.id, createdAt: r.created_at.toISOString(), actorType: r.actor_type, actorId: r.actor_id, actorUsername: r.actor_username,
      action: r.action, targetType: r.target_type, targetId: r.target_id, details: r.details,
    }));
  }

  @Get('users')
  @RateLimit({ limit: 60, windowSec: 60 })
  @ApiQuery({ name: 'q', description: 'Username prefix, or a full 0x wallet address' })
  @ApiOkResponse({ type: [AdminUser] })
  async findUsers(@Auth() auth: DynamicClaims, @Query('q') q = ''): Promise<AdminUser[]> {
    await this.staff(auth);
    const term = q.trim().toLowerCase();
    if (term.length < 2) return [];
    const isWallet = /^0x[0-9a-f]{40}$/.test(term);
    const { rows } = await this.db.query<{ id: string; username: string | null; status: 'active' | 'suspended'; wallet_address: string | null; role: 'admin' | 'moderator' | null; created_at: Date }>(
      `SELECT u.id, u.username, u.status, u.wallet_address, s.role, u.created_at
         FROM users u LEFT JOIN staff_users s ON s.user_id = u.id AND s.deleted_at IS NULL
        WHERE u.deleted_at IS NULL AND (CASE WHEN $2 THEN lower(u.wallet_address) = $1 ELSE u.username LIKE $3 END)
        ORDER BY u.username
        LIMIT 25`,
      [term, isWallet, term.replace(/[%_\\]/g, '\\$&') + '%'],
    );
    return rows.map((r) => ({ id: r.id, username: r.username, status: r.status, walletAddress: r.wallet_address, staffRole: r.role, createdAt: r.created_at.toISOString() }));
  }

  /** Suspended players are refused on every signed-in request (UsersService.ensure). */
  @Post('users/:id/status')
  @HttpCode(200)
  @ApiOkResponse({ type: AdminUser })
  async setUserStatus(
    @Auth() auth: DynamicClaims,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(userStatusSchema)) body: UserStatusBody,
  ): Promise<AdminUser> {
    const me = await this.staff(auth, 'admin');
    if (id === me.userId) throw new ConflictException('You cannot change your own account here.');
    return this.db.tx(async (c) => {
      if (body.status === 'suspended' && (await this.merchants.isStaff(id, c))) throw new ConflictException('Remove their staff role first.');
      const { rows } = await c.query<{ id: string; username: string | null; status: 'active' | 'suspended'; wallet_address: string | null; created_at: Date }>(
        `UPDATE users SET status = $2 WHERE id = $1 AND deleted_at IS NULL RETURNING id, username, status, wallet_address, created_at`,
        [id, body.status],
      );
      if (!rows[0]) throw new NotFoundException('Player not found');
      await c.query(
        `INSERT INTO audit_log (actor_type, actor_id, action, target_type, target_id, details) VALUES ('staff', $1, $2, 'user', $3, $4)`,
        [me.userId, `user.${body.status === 'suspended' ? 'suspended' : 'reinstated'}`, id, JSON.stringify({ reason: body.reason })],
      );
      const r = rows[0];
      return { id: r.id, username: r.username, status: r.status, walletAddress: r.wallet_address, staffRole: null, createdAt: r.created_at.toISOString() };
    });
  }

  @Get('staff')
  @ApiOkResponse({ type: [AdminUser] })
  async listStaff(@Auth() auth: DynamicClaims): Promise<AdminUser[]> {
    await this.staff(auth);
    const { rows } = await this.db.query<{ id: string; username: string | null; status: 'active' | 'suspended'; wallet_address: string | null; role: 'admin' | 'moderator'; created_at: Date }>(
      `SELECT u.id, u.username, u.status, u.wallet_address, s.role, s.created_at
         FROM staff_users s JOIN users u ON u.id = s.user_id
        WHERE s.deleted_at IS NULL ORDER BY s.role, u.username`,
    );
    return rows.map((r) => ({ id: r.id, username: r.username, status: r.status, walletAddress: r.wallet_address, staffRole: r.role, createdAt: r.created_at.toISOString() }));
  }

  @Post('staff')
  @HttpCode(200)
  @ApiOkResponse({ type: AdminUser })
  async grantStaff(@Auth() auth: DynamicClaims, @Body(new ZodPipe(staffGrantSchema)) body: StaffGrantBody): Promise<AdminUser> {
    const me = await this.staff(auth, 'admin');
    return this.db.tx(async (c) => {
      const { rows: u } = await c.query<{ id: string; username: string; status: 'active' | 'suspended'; wallet_address: string | null; created_at: Date }>(
        `SELECT id, username, status, wallet_address, created_at FROM users WHERE username = $1 AND deleted_at IS NULL`,
        [body.username],
      );
      if (!u[0]) throw new NotFoundException('No player goes by that username.');
      if (u[0].status !== 'active') throw new ConflictException('Reinstate the player first.');
      if (u[0].id === me.userId) throw new ConflictException('You cannot change your own role.');
      await c.query(
        `INSERT INTO staff_users (user_id, role) VALUES ($1, $2)
         ON CONFLICT (user_id) DO UPDATE SET role = EXCLUDED.role, deleted_at = NULL`,
        [u[0].id, body.role],
      );
      await c.query(
        `INSERT INTO audit_log (actor_type, actor_id, action, target_type, target_id, details) VALUES ('staff', $1, 'staff.granted', 'user', $2, $3)`,
        [me.userId, u[0].id, JSON.stringify({ role: body.role })],
      );
      const r = u[0];
      return { id: r.id, username: r.username, status: r.status, walletAddress: r.wallet_address, staffRole: body.role, createdAt: r.created_at.toISOString() };
    });
  }

  @Delete('staff/:userId')
  @HttpCode(204)
  async removeStaff(@Auth() auth: DynamicClaims, @Param('userId', ParseUUIDPipe) userId: string): Promise<void> {
    const me = await this.staff(auth, 'admin');
    if (userId === me.userId) throw new ConflictException('You cannot remove yourself. Ask another admin.');
    await this.db.tx(async (c) => {
      const { rowCount } = await c.query(`UPDATE staff_users SET deleted_at = now() WHERE user_id = $1 AND deleted_at IS NULL`, [userId]);
      if (!rowCount) throw new NotFoundException('Not on staff');
      await c.query(
        `INSERT INTO audit_log (actor_type, actor_id, action, target_type, target_id) VALUES ('staff', $1, 'staff.removed', 'user', $2)`,
        [me.userId, userId],
      );
    });
  }
}
