import { Body, Controller, ForbiddenException, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, Sse, UseGuards, type MessageEvent } from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiOkResponse, ApiProperty, ApiPropertyOptional, ApiQuery, ApiTags } from '@nestjs/swagger';
import { MERCHANT_ORDER_ACTIONS, merchantOrderActionSchema, type MerchantOrderAction, type MerchantOrderActionInput } from '@sidequest/shared';
import { Observable } from 'rxjs';
import { Auth, DynamicAuthGuard } from '../auth/auth.guard';
import type { DynamicClaims } from '../auth/dynamic-jwt';
import { ZodPipe } from '../common/zod.pipe';
import { DbService } from '../db/db.service';
import { MerchantsService } from '../merchants/merchants.service';
import { UsersService } from '../users/users.service';
import { OrdersService, OrderView, SignedAttestation } from './orders.service';

class OrderActionBody {
  @ApiProperty({ enum: Object.keys(MERCHANT_ORDER_ACTIONS) }) action!: MerchantOrderAction;
  @ApiPropertyOptional({ description: 'complete (booking): damage claim, USDC 6-decimal units, capped by the listing' })
  damageClaimMinor?: string;
  @ApiPropertyOptional({ maxLength: 280 }) reason?: string;
}

/**
 * Merchant inbox: orders, reservations and rentals. Near-real-time through server-sent events
 * (`/stream`), with `?since=` polling as the fallback.
 */
@ApiTags('merchant')
@ApiBearerAuth()
@UseGuards(DynamicAuthGuard)
@Controller('v1/merchant/orders')
export class MerchantOrdersController {
  constructor(
    private readonly db: DbService,
    private readonly users: UsersService,
    private readonly merchants: MerchantsService,
    private readonly orders: OrdersService,
  ) {}

  @Get()
  @ApiQuery({ name: 'scope', required: false, enum: ['open', 'all'] })
  @ApiQuery({ name: 'since', required: false, description: 'ISO time: only orders changed after it' })
  @ApiOkResponse({ type: [OrderView] })
  async list(@Auth() auth: DynamicClaims, @Query('scope') scope?: string, @Query('since') since?: string): Promise<OrderView[]> {
    const me = await this.users.ensure(auth);
    const m = await this.merchants.membership(me.id);
    const after = since && !Number.isNaN(Date.parse(since)) ? new Date(since) : undefined;
    return this.orders.listForMerchant(m.merchantId, scope === 'all' ? 'all' : 'open', after);
  }

  @Post(':id/actions')
  @HttpCode(200)
  @ApiBody({ type: OrderActionBody })
  @ApiOkResponse({ type: OrderView })
  async act(
    @Auth() auth: DynamicClaims,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(merchantOrderActionSchema)) body: OrderActionBody & MerchantOrderActionInput,
  ): Promise<OrderView> {
    return this.db.tx(async (c) => {
      const me = await this.users.ensure(auth, c);
      const m = await this.merchants.membership(me.id, c);
      return this.orders.merchantAction(c, m, id, body);
    });
  }

  /**
   * A fresh verifier attestation for an on-chain purchase: release (after completing it) or refund (after
   * declining it). Submit it to PaymentVault from any wallet; the funds can only go to the committed parties.
   */
  @Post(':id/release-attestation')
  @HttpCode(200)
  @ApiOkResponse({ type: SignedAttestation })
  release(@Auth() auth: DynamicClaims, @Param('id', ParseUUIDPipe) id: string): Promise<SignedAttestation> {
    return this.attestation(auth, id, 'release');
  }

  @Post(':id/refund-attestation')
  @HttpCode(200)
  @ApiOkResponse({ type: SignedAttestation })
  refund(@Auth() auth: DynamicClaims, @Param('id', ParseUUIDPipe) id: string): Promise<SignedAttestation> {
    return this.attestation(auth, id, 'refund');
  }

  private async attestation(auth: DynamicClaims, id: string, kind: 'release' | 'refund'): Promise<SignedAttestation> {
    const me = await this.users.ensure(auth);
    const m = await this.merchants.membership(me.id);
    if (m.role === 'staff') throw new ForbiddenException('Only owners and managers can settle payments.');
    return this.orders.attestation(this.db, { merchantId: m.merchantId }, id, kind);
  }

  /** Server-sent events: one `orders` event with every order that changed, checked every 3 seconds. */
  @Sse('stream')
  async stream(@Auth() auth: DynamicClaims): Promise<Observable<MessageEvent>> {
    const me = await this.users.ensure(auth);
    const m = await this.merchants.membership(me.id);
    return new Observable<MessageEvent>((sub) => {
      let since = new Date();
      let busy = false;
      const tick = async () => {
        if (busy) return;
        busy = true;
        try {
          const changed = await this.orders.listForMerchant(m.merchantId, 'all', since);
          if (changed.length) {
            since = new Date(Math.max(...changed.map((o) => Date.parse(o.updatedAt))));
            sub.next({ type: 'orders', data: changed });
          } else {
            sub.next({ type: 'ping', data: {} });
          }
        } catch (err) {
          sub.error(err);
        } finally {
          busy = false;
        }
      };
      const timer = setInterval(tick, 3_000);
      return () => clearInterval(timer);
    });
  }
}
