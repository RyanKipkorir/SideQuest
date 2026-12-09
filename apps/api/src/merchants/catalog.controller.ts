import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiHeader, ApiOkResponse, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import {
  LISTING_TYPES,
  listingSchema,
  locationSchema,
  updateListingSchema,
  updateLocationSchema,
  type ListingInput,
  type LocationInput,
  type OpeningHours,
  type UpdateListingInput,
  type UpdateLocationInput,
} from '@sidequest/shared';
import { Auth, DynamicAuthGuard } from '../auth/auth.guard';
import type { DynamicClaims } from '../auth/dynamic-jwt';
import { parseIfMatch } from '../common/if-match';
import { ZodPipe } from '../common/zod.pipe';
import { DbService, writeOutbox, type Queryable } from '../db/db.service';
import { UsersService } from '../users/users.service';
import { LISTING_COLUMNS, LOCATION_COLUMNS, ListingView, LocationView, MerchantsService, toListing, toLocation, type ListingRow, type LocationRow } from './merchants.service';

class LocationBody {
  @ApiProperty({ example: 'Westlands shop' }) name!: string;
  @ApiProperty({ example: 'Woodvale Grove, Nairobi' }) address!: string;
  @ApiProperty({ example: -1.2655 }) latitude!: number;
  @ApiProperty({ example: 36.8027 }) longitude!: number;
  @ApiPropertyOptional({ example: 'Africa/Nairobi' }) timezone?: string;
  @ApiPropertyOptional({ type: 'object', additionalProperties: true, example: { mon: [['08:00', '18:00']] } }) openingHours?: OpeningHours;
}

class UpdateLocationBody {
  @ApiPropertyOptional() name?: string;
  @ApiPropertyOptional() address?: string;
  @ApiPropertyOptional() latitude?: number;
  @ApiPropertyOptional() longitude?: number;
  @ApiPropertyOptional() timezone?: string;
  @ApiPropertyOptional({ type: 'object', additionalProperties: true }) openingHours?: OpeningHours;
}

class ListingBody {
  @ApiProperty() locationId!: string;
  @ApiProperty({ enum: LISTING_TYPES }) type!: 'food' | 'water' | 'stay' | 'rental';
  @ApiProperty({ example: 'Chapati and beans' }) name!: string;
  @ApiPropertyOptional() description?: string;
  @ApiPropertyOptional({ type: [String] }) photos?: string[];
  @ApiProperty({ example: '25000', description: 'Smallest unit: KES cents or USDC 6-decimal units' }) priceMinor!: string;
  @ApiProperty({ enum: ['KES', 'USDC'] }) currency!: 'KES' | 'USDC';
  @ApiPropertyOptional() active?: boolean;
  @ApiPropertyOptional({ description: 'Stays and rentals: refundable deposit, minor units' }) depositMinor?: string;
  @ApiPropertyOptional({ nullable: true, type: Number }) freeCancelHours?: number | null;
  @ApiPropertyOptional({ nullable: true, type: Number }) lateRefundPct?: number | null;
  @ApiPropertyOptional({ nullable: true, type: Number }) damageCapPct?: number | null;
}

class UpdateListingBody {
  @ApiPropertyOptional() locationId?: string;
  @ApiPropertyOptional({ enum: LISTING_TYPES }) type?: 'food' | 'water' | 'stay' | 'rental';
  @ApiPropertyOptional() name?: string;
  @ApiPropertyOptional() description?: string;
  @ApiPropertyOptional({ type: [String] }) photos?: string[];
  @ApiPropertyOptional() priceMinor?: string;
  @ApiPropertyOptional({ enum: ['KES', 'USDC'] }) currency?: 'KES' | 'USDC';
  @ApiPropertyOptional() active?: boolean;
  @ApiPropertyOptional({ description: 'Stays and rentals: refundable deposit, minor units' }) depositMinor?: string;
  @ApiPropertyOptional({ nullable: true, type: Number }) freeCancelHours?: number | null;
  @ApiPropertyOptional({ nullable: true, type: Number }) lateRefundPct?: number | null;
  @ApiPropertyOptional({ nullable: true, type: Number }) damageCapPct?: number | null;
}

/** Locations and listings of the signed-in member's business. Every query is scoped by merchant_id. */
@ApiTags('merchant')
@ApiBearerAuth()
@UseGuards(DynamicAuthGuard)
@Controller('v1/merchant')
export class CatalogController {
  constructor(
    private readonly db: DbService,
    private readonly users: UsersService,
    private readonly merchants: MerchantsService,
  ) {}

  private async member(auth: DynamicClaims, action: 'catalog' | 'read', c: Queryable) {
    const me = await this.users.ensure(auth);
    return action === 'read' ? this.merchants.membership(me.id, c) : this.merchants.require(me.id, 'catalog', c);
  }

  // ---------- Locations ----------

  @Get('locations')
  @ApiOkResponse({ type: [LocationView] })
  async locations(@Auth() auth: DynamicClaims): Promise<LocationView[]> {
    const m = await this.member(auth, 'read', this.db);
    const { rows } = await this.db.query<LocationRow>(
      `SELECT ${LOCATION_COLUMNS} FROM merchant_locations WHERE merchant_id = $1 AND deleted_at IS NULL ORDER BY created_at`,
      [m.merchantId],
    );
    return rows.map(toLocation);
  }

  @Post('locations')
  @ApiBody({ type: LocationBody })
  @ApiOkResponse({ type: LocationView })
  @HttpCode(201)
  async addLocation(@Auth() auth: DynamicClaims, @Body(new ZodPipe(locationSchema)) body: LocationBody & LocationInput): Promise<LocationView> {
    return this.db.tx(async (c) => {
      const m = await this.member(auth, 'catalog', c);
      const { rows } = await c.query<LocationRow>(
      `INSERT INTO merchant_locations (merchant_id, name, address, geo, timezone, opening_hours)
         VALUES ($1, $2, $3, ST_SetSRID(ST_MakePoint($4, $5), 4326)::geography, $6, $7)
         RETURNING ${LOCATION_COLUMNS}`,
        [m.merchantId, body.name, body.address, body.longitude, body.latitude, body.timezone, JSON.stringify(body.openingHours)],
      );
      await writeOutbox(c, { aggregateType: 'merchant_location', aggregateId: rows[0].id, type: 'merchant_location.created', payload: { merchantId: m.merchantId } });
      return toLocation(rows[0]);
    });
  }

  @Patch('locations/:id')
  @ApiBody({ type: UpdateLocationBody })
  @ApiHeader({ name: 'If-Match', required: true, description: 'location version' })
  @ApiOkResponse({ type: LocationView })
  async updateLocation(
    @Auth() auth: DynamicClaims,
    @Param('id', ParseUUIDPipe) id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Body(new ZodPipe(updateLocationSchema)) body: UpdateLocationBody & UpdateLocationInput,
  ): Promise<LocationView> {
    const expected = parseIfMatch(ifMatch);
    if ((body.latitude == null) !== (body.longitude == null)) throw new BadRequestException('Send latitude and longitude together.');
    return this.db.tx(async (c) => {
      const m = await this.member(auth, 'catalog', c);
      const { rows } = await c.query<LocationRow>(
      `UPDATE merchant_locations SET
            name = COALESCE($4, name), address = COALESCE($5, address),
            geo = CASE WHEN $6::float8 IS NULL THEN geo ELSE ST_SetSRID(ST_MakePoint($6, $7), 4326)::geography END,
            timezone = COALESCE($8, timezone), opening_hours = COALESCE($9::jsonb, opening_hours)
          WHERE id = $1 AND merchant_id = $2 AND version = $3 AND deleted_at IS NULL
          RETURNING ${LOCATION_COLUMNS}`,
        [id, m.merchantId, expected, body.name ?? null, body.address ?? null, body.longitude ?? null, body.latitude ?? null, body.timezone ?? null,
          body.openingHours ? JSON.stringify(body.openingHours) : null],
      );
      if (!rows[0]) await this.missingOrStale(c, 'merchant_locations', id, m.merchantId);
      await writeOutbox(c, { aggregateType: 'merchant_location', aggregateId: id, type: 'merchant_location.updated', payload: body });
      return toLocation(rows[0]);
    });
  }

  /** Soft delete. The location's listings go with it. */
  @Delete('locations/:id')
  @HttpCode(204)
  async deleteLocation(@Auth() auth: DynamicClaims, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.db.tx(async (c) => {
      const m = await this.member(auth, 'catalog', c);
      const { rowCount } = await c.query(
        `UPDATE merchant_locations SET deleted_at = now() WHERE id = $1 AND merchant_id = $2 AND deleted_at IS NULL`,
        [id, m.merchantId],
      );
      if (!rowCount) throw new NotFoundException('Location not found');
      await c.query(`UPDATE listings SET deleted_at = now() WHERE location_id = $1 AND deleted_at IS NULL`, [id]);
      await writeOutbox(c, { aggregateType: 'merchant_location', aggregateId: id, type: 'merchant_location.deleted', payload: {} });
    });
  }

  // ---------- Listings ----------

  @Get('listings')
  @ApiOkResponse({ type: [ListingView] })
  async listings(@Auth() auth: DynamicClaims): Promise<ListingView[]> {
    const m = await this.member(auth, 'read', this.db);
    const { rows } = await this.db.query<ListingRow>(
      `SELECT ${LISTING_COLUMNS} FROM listings WHERE merchant_id = $1 AND deleted_at IS NULL ORDER BY created_at`,
      [m.merchantId],
    );
    return rows.map(toListing);
  }

  @Post('listings')
  @ApiBody({ type: ListingBody })
  @ApiOkResponse({ type: ListingView })
  @HttpCode(201)
  async addListing(@Auth() auth: DynamicClaims, @Body(new ZodPipe(listingSchema)) body: ListingBody & ListingInput): Promise<ListingView> {
    return this.db.tx(async (c) => {
      const m = await this.member(auth, 'catalog', c);
      await this.ownLocation(c, body.locationId, m.merchantId);
      const { rows } = await c.query<ListingRow>(
      `INSERT INTO listings (merchant_id, location_id, type, name, description, photos, price_minor, currency, active,
         deposit_minor, free_cancel_hours, late_refund_pct, damage_cap_pct)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) RETURNING ${LISTING_COLUMNS}`,
        [m.merchantId, body.locationId, body.type, body.name, body.description ?? null, body.photos, body.priceMinor, body.currency, body.active,
          body.depositMinor ?? '0', body.freeCancelHours ?? null, body.lateRefundPct ?? null, body.damageCapPct ?? null],
      );
      await writeOutbox(c, { aggregateType: 'listing', aggregateId: rows[0].id, type: 'listing.created', payload: { merchantId: m.merchantId } });
      return toListing(rows[0]);
    });
  }

  @Patch('listings/:id')
  @ApiBody({ type: UpdateListingBody })
  @ApiHeader({ name: 'If-Match', required: true, description: 'listing version' })
  @ApiOkResponse({ type: ListingView })
  async updateListing(
    @Auth() auth: DynamicClaims,
    @Param('id', ParseUUIDPipe) id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Body(new ZodPipe(updateListingSchema)) body: UpdateListingBody & UpdateListingInput,
  ): Promise<ListingView> {
    const expected = parseIfMatch(ifMatch);
    return this.db.tx(async (c) => {
      const m = await this.member(auth, 'catalog', c);
      if (body.locationId) await this.ownLocation(c, body.locationId, m.merchantId);
      const { rows } = await c.query<ListingRow>(
      `UPDATE listings SET
            location_id = COALESCE($4, location_id), type = COALESCE($5, type), name = COALESCE($6, name),
            description = COALESCE($7, description), photos = COALESCE($8, photos),
            price_minor = COALESCE($9::numeric, price_minor), currency = COALESCE($10, currency), active = COALESCE($11, active),
            deposit_minor = COALESCE($12::numeric, deposit_minor),
            free_cancel_hours = CASE WHEN $13 THEN $14::int ELSE free_cancel_hours END,
            late_refund_pct = CASE WHEN $15 THEN $16::int ELSE late_refund_pct END,
            damage_cap_pct = CASE WHEN $17 THEN $18::int ELSE damage_cap_pct END
          WHERE id = $1 AND merchant_id = $2 AND version = $3 AND deleted_at IS NULL
          RETURNING ${LISTING_COLUMNS}`,
        [id, m.merchantId, expected, body.locationId ?? null, body.type ?? null, body.name ?? null, body.description ?? null,
          body.photos ?? null, body.priceMinor ?? null, body.currency ?? null, body.active ?? null,
          body.depositMinor ?? null, body.freeCancelHours !== undefined, body.freeCancelHours ?? null,
          body.lateRefundPct !== undefined, body.lateRefundPct ?? null, body.damageCapPct !== undefined, body.damageCapPct ?? null],
      );
      if (!rows[0]) await this.missingOrStale(c, 'listings', id, m.merchantId);
      await writeOutbox(c, { aggregateType: 'listing', aggregateId: id, type: 'listing.updated', payload: body });
      return toListing(rows[0]);
    });
  }

  @Delete('listings/:id')
  @HttpCode(204)
  async deleteListing(@Auth() auth: DynamicClaims, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.db.tx(async (c) => {
      const m = await this.member(auth, 'catalog', c);
      const { rowCount } = await c.query(`UPDATE listings SET deleted_at = now() WHERE id = $1 AND merchant_id = $2 AND deleted_at IS NULL`, [id, m.merchantId]);
      if (!rowCount) throw new NotFoundException('Listing not found');
      await writeOutbox(c, { aggregateType: 'listing', aggregateId: id, type: 'listing.deleted', payload: {} });
    });
  }

  private async ownLocation(c: Queryable, locationId: string, merchantId: string) {
    const { rowCount } = await c.query(`SELECT 1 FROM merchant_locations WHERE id = $1 AND merchant_id = $2 AND deleted_at IS NULL`, [locationId, merchantId]);
    if (!rowCount) throw new NotFoundException('Location not found');
  }

  /** After a guarded UPDATE matched nothing: 404 if the row is not ours, otherwise the version was stale. */
  private async missingOrStale(c: Queryable, table: 'listings' | 'merchant_locations', id: string, merchantId: string): Promise<never> {
    const { rowCount } = await c.query(`SELECT 1 FROM ${table} WHERE id = $1 AND merchant_id = $2 AND deleted_at IS NULL`, [id, merchantId]);
    if (!rowCount) throw new NotFoundException('Not found');
    throw new ConflictException('This changed since you loaded it. Reload and try again.');
  }
}
