import { ConflictException, Body, Controller, ForbiddenException, Get, HttpCode, NotFoundException, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiOkResponse, ApiProperty, ApiPropertyOptional, ApiQuery, ApiTags } from '@nestjs/swagger';
import { MERCHANT_STATUSES, merchantStatusChangeSchema, type MerchantStatusChangeInput } from '@sidequest/shared';
import { Auth, DynamicAuthGuard } from '../auth/auth.guard';
import type { DynamicClaims } from '../auth/dynamic-jwt';
import { ZodPipe } from '../common/zod.pipe';
import { DbService, writeOutbox } from '../db/db.service';
import { UsersService } from '../users/users.service';
import { MerchantsService, MerchantView, toMerchant, type MerchantRow } from './merchants.service';

class StaffMe {
  @ApiProperty({ enum: ['admin', 'moderator'] }) role!: 'admin' | 'moderator';
}

class AdminMerchant extends MerchantView {
  @ApiPropertyOptional({ nullable: true, type: String }) ownerUsername!: string | null;
  @ApiProperty() locations!: number;
  @ApiProperty() activeListings!: number;
}

class StatusChangeBody {
  @ApiProperty({ enum: ['approved', 'suspended'] }) status!: 'approved' | 'suspended';
  @ApiProperty({ example: 'Visited the shop, phone number confirmed' }) reason!: string;
}

/**
 * Staff-only. What staff check before approving is an open decision (brief section 13); the
 * reason they type is kept in the audit log either way.
 */
@ApiTags('admin')
@ApiBearerAuth()
@UseGuards(DynamicAuthGuard)
@Controller('v1/admin')
export class AdminController {
  constructor(
    private readonly db: DbService,
    private readonly users: UsersService,
    private readonly merchants: MerchantsService,
  ) {}

  private async staff(auth: DynamicClaims) {
    const me = await this.users.ensure(auth);
    const role = await this.merchants.isStaff(me.id);
    if (!role) throw new ForbiddenException('Staff only');
    return { userId: me.id, role };
  }

  @Get('me')
  @ApiOkResponse({ type: StaffMe })
  async me(@Auth() auth: DynamicClaims): Promise<StaffMe> {
    return { role: (await this.staff(auth)).role };
  }

  @Get('merchants')
  @ApiQuery({ name: 'status', enum: MERCHANT_STATUSES, required: false })
  @ApiOkResponse({ type: [AdminMerchant] })
  async list(@Auth() auth: DynamicClaims, @Query('status') status?: string): Promise<AdminMerchant[]> {
    await this.staff(auth);
    const filter = MERCHANT_STATUSES.includes(status as never) ? status : null;
    const { rows } = await this.db.query<MerchantRow & { owner_username: string | null; locations: number; active_listings: number }>(
      `SELECT m.*,
              (SELECT u.username FROM merchant_members mm JOIN users u ON u.id = mm.user_id
                WHERE mm.merchant_id = m.id AND mm.role = 'owner' AND mm.deleted_at IS NULL LIMIT 1) AS owner_username,
              (SELECT count(*)::int FROM merchant_locations l WHERE l.merchant_id = m.id AND l.deleted_at IS NULL) AS locations,
              (SELECT count(*)::int FROM listings li WHERE li.merchant_id = m.id AND li.active AND li.deleted_at IS NULL) AS active_listings
         FROM merchants m
        WHERE m.deleted_at IS NULL AND ($1::text IS NULL OR m.status = $1)
        ORDER BY (m.status = 'pending') DESC, m.created_at DESC
        LIMIT 200`,
      [filter],
    );
    return rows.map((r) => ({ ...toMerchant(r), ownerUsername: r.owner_username, locations: r.locations, activeListings: r.active_listings }));
  }

  /** Approve shows the merchant on the map at the next refresh; suspend removes it. */
  @Post('merchants/:id/status')
  @ApiBody({ type: StatusChangeBody })
  @ApiOkResponse({ type: MerchantView })
  @HttpCode(200)
  async setStatus(
    @Auth() auth: DynamicClaims,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(merchantStatusChangeSchema)) body: StatusChangeBody & MerchantStatusChangeInput,
  ): Promise<MerchantView> {
    const staff = await this.staff(auth);
    return this.db.tx(async (c) => {
      if (body.status === 'approved') {
        const { rows: fee } = await c.query<{ registration_paid_at: Date | null }>(
          'SELECT registration_paid_at FROM merchants WHERE id = $1 AND deleted_at IS NULL',
          [id],
        );
        if (fee[0] && !fee[0].registration_paid_at) {
          throw new ConflictException('This merchant has not paid the 1 USDC registration fee yet.');
        }
      }
      const { rows } = await c.query<MerchantRow>(
        `UPDATE merchants SET status = $2, status_reason = $3, status_changed_at = now(), status_changed_by = $4
          WHERE id = $1 AND deleted_at IS NULL RETURNING *`,
        [id, body.status, body.reason, staff.userId],
      );
      if (!rows[0]) throw new NotFoundException('Merchant not found');
      await writeOutbox(c, { aggregateType: 'merchant', aggregateId: id, type: `merchant.${body.status}`, payload: { reason: body.reason } });
      await c.query(
        `INSERT INTO audit_log (actor_type, actor_id, action, target_type, target_id, details)
         VALUES ('staff', $1, $2, 'merchant', $3, $4)`,
        [staff.userId, `merchant.${body.status}`, id, JSON.stringify({ reason: body.reason })],
      );
      return toMerchant(rows[0]);
    });
  }
}
