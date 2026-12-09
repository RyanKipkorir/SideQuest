import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { LISTING_TYPES, MERCHANT_ROLES, MERCHANT_STATUSES, MERCHANT_TIERS, type MerchantRole, type MerchantTier, type OpeningHours } from '@sidequest/shared';
import { DbService, writeOutbox, type Queryable } from '../db/db.service';

export class MerchantView {
  @ApiProperty() id!: string;
  @ApiProperty() name!: string;
  @ApiPropertyOptional({ nullable: true, type: String }) description!: string | null;
  @ApiProperty() phone!: string;
  @ApiProperty() country!: string;
  @ApiProperty({ enum: MERCHANT_STATUSES }) status!: 'pending' | 'approved' | 'suspended';
  @ApiPropertyOptional({ nullable: true, type: String }) statusReason!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String, description: 'Verified payout wallet' }) payoutWallet!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) payoutWalletVerifiedAt!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String, description: 'Takes effect at pendingPayoutEffectiveAt' }) pendingPayoutWallet!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) pendingPayoutEffectiveAt!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String, description: 'Dynamic business account that owns the wallet and team' }) businessAccountId!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String, description: 'When the one-time registration fee was verified on Arc' }) registrationPaidAt!: string | null;
  @ApiProperty({ enum: MERCHANT_TIERS, description: "This month's plan, from last month's transaction count" }) tier!: MerchantTier;
  @ApiProperty() version!: number;
  @ApiProperty() createdAt!: string;
}

export class MyMerchant {
  @ApiProperty({ type: MerchantView }) merchant!: MerchantView;
  @ApiProperty({ enum: MERCHANT_ROLES }) role!: MerchantRole;
}

export class LocationView {
  @ApiProperty() id!: string;
  @ApiProperty() name!: string;
  @ApiProperty() address!: string;
  @ApiProperty() latitude!: number;
  @ApiProperty() longitude!: number;
  @ApiProperty({ example: 'Africa/Nairobi' }) timezone!: string;
  @ApiProperty({ type: 'object', additionalProperties: true, example: { mon: [['08:00', '18:00']] } }) openingHours!: OpeningHours;
  @ApiProperty() version!: number;
  @ApiProperty() updatedAt!: string;
}

export class ListingView {
  @ApiProperty() id!: string;
  @ApiProperty() locationId!: string;
  @ApiProperty({ enum: LISTING_TYPES }) type!: 'food' | 'water' | 'stay' | 'rental';
  @ApiProperty() name!: string;
  @ApiPropertyOptional({ nullable: true, type: String }) description!: string | null;
  @ApiProperty({ type: [String] }) photos!: string[];
  @ApiProperty({ description: 'Integer in the smallest unit of currency' }) priceMinor!: string;
  @ApiProperty({ enum: ['KES', 'USDC'] }) currency!: 'KES' | 'USDC';
  @ApiProperty() active!: boolean;
  @ApiProperty({ description: 'Stays and rentals: refundable deposit, listing currency minor units' }) depositMinor!: string;
  @ApiPropertyOptional({ nullable: true, type: Number, description: 'Null = default (24)' }) freeCancelHours!: number | null;
  @ApiPropertyOptional({ nullable: true, type: Number, description: 'Null = default (50)' }) lateRefundPct!: number | null;
  @ApiPropertyOptional({ nullable: true, type: Number, description: 'Null = default (50)' }) damageCapPct!: number | null;
  @ApiProperty() version!: number;
  @ApiProperty() updatedAt!: string;
}

export type MerchantRow = {
  id: string; name: string; description: string | null; phone: string; country: string; status: MerchantView['status'];
  status_reason: string | null; payout_wallet: string | null; payout_wallet_verified_at: Date | null;
  pending_payout_wallet: string | null; pending_payout_effective_at: Date | null; version: number; created_at: Date;
  business_account_id: string | null; registration_paid_at: Date | null; tier: MerchantTier;
};

export const toMerchant = (r: MerchantRow): MerchantView => ({
  id: r.id,
  name: r.name,
  description: r.description,
  phone: r.phone,
  country: r.country,
  status: r.status,
  statusReason: r.status_reason,
  payoutWallet: r.payout_wallet,
  payoutWalletVerifiedAt: r.payout_wallet_verified_at?.toISOString() ?? null,
  pendingPayoutWallet: r.pending_payout_wallet,
  pendingPayoutEffectiveAt: r.pending_payout_effective_at?.toISOString() ?? null,
  businessAccountId: r.business_account_id,
  registrationPaidAt: r.registration_paid_at?.toISOString() ?? null,
  tier: r.tier,
  version: r.version,
  createdAt: r.created_at.toISOString(),
});

export const LOCATION_COLUMNS = `id, name, address, ST_Y(geo::geometry) AS latitude, ST_X(geo::geometry) AS longitude,
  timezone, opening_hours, version, updated_at`;

export type LocationRow = {
  id: string; name: string; address: string; latitude: number; longitude: number; timezone: string;
  opening_hours: OpeningHours; version: number; updated_at: Date;
};

export const toLocation = (r: LocationRow): LocationView => ({
  id: r.id,
  name: r.name,
  address: r.address,
  latitude: r.latitude,
  longitude: r.longitude,
  timezone: r.timezone,
  openingHours: r.opening_hours,
  version: r.version,
  updatedAt: r.updated_at.toISOString(),
});

export const LISTING_COLUMNS = `id, location_id, type, name, description, photos, price_minor::text AS price_minor, currency, active,
  deposit_minor::text AS deposit_minor, free_cancel_hours, late_refund_pct, damage_cap_pct, version, updated_at`;

export type ListingRow = {
  id: string; location_id: string; type: ListingView['type']; name: string; description: string | null; photos: string[];
  price_minor: string; currency: ListingView['currency']; active: boolean; version: number; updated_at: Date;
  deposit_minor: string; free_cancel_hours: number | null; late_refund_pct: number | null; damage_cap_pct: number | null;
};

export const toListing = (r: ListingRow): ListingView => ({
  id: r.id,
  locationId: r.location_id,
  type: r.type,
  name: r.name,
  description: r.description,
  photos: r.photos,
  priceMinor: r.price_minor,
  currency: r.currency,
  active: r.active,
  depositMinor: r.deposit_minor,
  freeCancelHours: r.free_cancel_hours,
  lateRefundPct: r.late_refund_pct,
  damageCapPct: r.damage_cap_pct,
  version: r.version,
  updatedAt: r.updated_at.toISOString(),
});

/** What each member role may do. Staff can look; managers run the catalog; only owners touch money. */
const CAN: Record<'catalog' | 'profile' | 'payout' | 'billing', MerchantRole[]> = {
  catalog: ['owner', 'manager'],
  profile: ['owner', 'manager'],
  payout: ['owner'],
  billing: ['owner'],
};

export type Membership = { merchantId: string; role: MerchantRole };

@Injectable()
export class MerchantsService {
  constructor(private readonly db: DbService) {}

  /**
   * The merchant always comes from the signed-in member, never from a request parameter,
   * so one merchant can never reach another's data.
   */
  async membership(userId: string, q: Queryable = this.db): Promise<Membership> {
    const { rows } = await q.query<{ merchant_id: string; role: MerchantRole }>(
      `SELECT mm.merchant_id, mm.role FROM merchant_members mm
         JOIN merchants m ON m.id = mm.merchant_id AND m.deleted_at IS NULL
        WHERE mm.user_id = $1 AND mm.deleted_at IS NULL`,
      [userId],
    );
    if (!rows[0]) throw new NotFoundException('You are not a member of a merchant yet.');
    return { merchantId: rows[0].merchant_id, role: rows[0].role };
  }

  async require(userId: string, action: keyof typeof CAN, q: Queryable = this.db): Promise<Membership> {
    const m = await this.membership(userId, q);
    if (!CAN[action].includes(m.role)) throw new ForbiddenException(`Your role (${m.role}) cannot do this.`);
    return m;
  }

  /** A payout wallet change takes effect 24 hours after it was verified. Applied lazily on read. */
  async promotePendingPayout(merchantId: string, q: Queryable) {
    const { rows } = await q.query<{ payout_wallet: string }>(
      `UPDATE merchants SET payout_wallet = pending_payout_wallet, payout_wallet_verified_at = pending_payout_effective_at,
              pending_payout_wallet = NULL, pending_payout_effective_at = NULL
        WHERE id = $1 AND pending_payout_wallet IS NOT NULL AND pending_payout_effective_at <= now()
        RETURNING payout_wallet`,
      [merchantId],
    );
    if (rows[0]) {
      await writeOutbox(q, { aggregateType: 'merchant', aggregateId: merchantId, type: 'merchant.payout_wallet_changed', payload: { payoutWallet: rows[0].payout_wallet } });
    }
  }

  async view(merchantId: string, q: Queryable = this.db): Promise<MerchantView> {
    const { rows } = await q.query<MerchantRow>('SELECT * FROM merchants WHERE id = $1 AND deleted_at IS NULL', [merchantId]);
    if (!rows[0]) throw new NotFoundException('Merchant not found');
    return toMerchant(rows[0]);
  }

  async isStaff(userId: string, q: Queryable = this.db): Promise<'admin' | 'moderator' | null> {
    const { rows } = await q.query<{ role: 'admin' | 'moderator' }>(
      'SELECT role FROM staff_users WHERE user_id = $1 AND deleted_at IS NULL',
      [userId],
    );
    return rows[0]?.role ?? null;
  }
}
