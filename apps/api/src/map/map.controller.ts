import { BadRequestException, Controller, Get, Header, NotFoundException, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { RateLimit } from '../common/rate-limit';
import { ApiOkResponse, ApiProperty, ApiPropertyOptional, ApiQuery, ApiTags } from '@nestjs/swagger';
import { LISTING_TYPES, isOpenAt, mapPinsQuerySchema, type ListingType, type OpeningHours } from '@sidequest/shared';
import { DbService } from '../db/db.service';
import { LISTING_COLUMNS, ListingView, toListing, type ListingRow } from '../merchants/merchants.service';

class MapPin {
  @ApiProperty({ description: 'Location id' }) id!: string;
  @ApiProperty() merchantId!: string;
  @ApiProperty() merchantName!: string;
  @ApiProperty() name!: string;
  @ApiProperty() latitude!: number;
  @ApiProperty() longitude!: number;
  @ApiProperty({ enum: LISTING_TYPES, isArray: true }) types!: ListingType[];
  @ApiProperty() openNow!: boolean;
}

class MapPins {
  @ApiProperty({ type: [MapPin] }) pins!: MapPin[];
  @ApiProperty({ description: 'True when the area had more pins than were returned; zoom in' }) truncated!: boolean;
  @ApiProperty() generatedAt!: string;
}

class MapPlace {
  @ApiProperty() id!: string;
  @ApiProperty() merchantId!: string;
  @ApiProperty() merchantName!: string;
  @ApiPropertyOptional({ nullable: true, type: String }) merchantDescription!: string | null;
  @ApiProperty() phone!: string;
  @ApiProperty() name!: string;
  @ApiProperty() address!: string;
  @ApiProperty() latitude!: number;
  @ApiProperty() longitude!: number;
  @ApiProperty() timezone!: string;
  @ApiProperty({ type: 'object', additionalProperties: true }) openingHours!: OpeningHours;
  @ApiProperty() openNow!: boolean;
  @ApiProperty({ type: [ListingView] }) listings!: ListingView[];
}

const MAX_PINS = 300;

/**
 * Public map of approved merchants. Light pins for the visible area; full detail only when a pin is
 * opened. Express adds an ETag to every JSON response and answers If-None-Match with 304, and
 * clients may cache for a minute, so a merchant edit shows up on the next refresh.
 */
@ApiTags('map')
@Controller('v1/map')
export class MapController {
  constructor(private readonly db: DbService) {}

  @RateLimit({ limit: 300, windowSec: 60 }) // panning the map fires many requests
  @Get('pins')
  @Header('Cache-Control', 'public, max-age=60')
  @ApiQuery({ name: 'bbox', description: 'west,south,east,north', example: '36.70,-1.35,36.95,-1.20' })
  @ApiQuery({ name: 'types', required: false, description: 'Comma-separated: food,water,stay,rental' })
  @ApiQuery({ name: 'openNow', required: false, enum: ['true', 'false'] })
  @ApiOkResponse({ type: MapPins })
  async pins(@Query() query: Record<string, string>): Promise<MapPins> {
    const parsed = mapPinsQuerySchema.safeParse(query);
    if (!parsed.success) throw new BadRequestException(parsed.error.issues[0]?.message ?? 'Bad map query');
    const { bbox, types, openNow } = parsed.data;
    const { rows } = await this.db.query<{
      id: string; merchant_id: string; merchant_name: string; name: string; latitude: number; longitude: number;
      opening_hours: OpeningHours; timezone: string; types: ListingType[];
    }>(
      `SELECT l.id, l.merchant_id, m.name AS merchant_name, l.name,
              ST_Y(l.geo::geometry) AS latitude, ST_X(l.geo::geometry) AS longitude,
              l.opening_hours, l.timezone, array_agg(DISTINCT li.type ORDER BY li.type) AS types
         FROM merchant_locations l
         JOIN merchants m ON m.id = l.merchant_id AND m.status = 'approved' AND m.deleted_at IS NULL
              AND NOT EXISTS (SELECT 1 FROM merchant_invoices i WHERE i.merchant_id = m.id AND i.paid_at IS NULL AND i.due_at < now())
         JOIN listings li ON li.location_id = l.id AND li.active AND li.deleted_at IS NULL
        WHERE l.deleted_at IS NULL
          AND l.geo && ST_MakeEnvelope($1, $2, $3, $4, 4326)::geography
          AND (cardinality($5::text[]) = 0 OR li.type = ANY ($5::text[]))
        GROUP BY l.id, m.name
        ORDER BY l.id
        LIMIT ${MAX_PINS + 1}`,
      [...bbox, types],
    );
    const now = new Date();
    const pins = rows.slice(0, MAX_PINS).map((r) => ({
      id: r.id,
      merchantId: r.merchant_id,
      merchantName: r.merchant_name,
      name: r.name,
      latitude: r.latitude,
      longitude: r.longitude,
      types: r.types,
      openNow: isOpenAt(r.opening_hours, r.timezone, now),
    }));
    // Minute resolution keeps the ETag stable within a cache window.
    const minute = new Date(Math.floor(now.getTime() / 60_000) * 60_000).toISOString();
    return { pins: openNow ? pins.filter((p) => p.openNow) : pins, truncated: rows.length > MAX_PINS, generatedAt: minute };
  }

  @Get('places/:id')
  @Header('Cache-Control', 'public, max-age=60')
  @ApiOkResponse({ type: MapPlace })
  async place(@Param('id', ParseUUIDPipe) id: string): Promise<MapPlace> {
    const { rows } = await this.db.query(
      `SELECT l.id, l.merchant_id, m.name AS merchant_name, m.description AS merchant_description, m.phone, l.name, l.address,
              ST_Y(l.geo::geometry) AS latitude, ST_X(l.geo::geometry) AS longitude, l.timezone, l.opening_hours
         FROM merchant_locations l
         JOIN merchants m ON m.id = l.merchant_id AND m.status = 'approved' AND m.deleted_at IS NULL
              AND NOT EXISTS (SELECT 1 FROM merchant_invoices i WHERE i.merchant_id = m.id AND i.paid_at IS NULL AND i.due_at < now())
        WHERE l.id = $1 AND l.deleted_at IS NULL`,
      [id],
    );
    const r = rows[0];
    if (!r) throw new NotFoundException('This place is not on the map');
    const { rows: listings } = await this.db.query<ListingRow>(
      `SELECT ${LISTING_COLUMNS} FROM listings WHERE location_id = $1 AND active AND deleted_at IS NULL ORDER BY type, name`,
      [id],
    );
    return {
      id: r.id,
      merchantId: r.merchant_id,
      merchantName: r.merchant_name,
      merchantDescription: r.merchant_description,
      phone: r.phone,
      name: r.name,
      address: r.address,
      latitude: r.latitude,
      longitude: r.longitude,
      timezone: r.timezone,
      openingHours: r.opening_hours,
      openNow: isOpenAt(r.opening_hours, r.timezone),
      listings: listings.map(toListing),
    };
  }
}
