import { Body, ConflictException, Controller, Get, Headers, HttpCode, NotFoundException, Param, ParseUUIDPipe, Post, UseGuards } from '@nestjs/common';
import { RateLimit } from '../common/rate-limit';
import { ApiBearerAuth, ApiBody, ApiHeader, ApiOkResponse, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { createOrderSchema, type CreateOrderInput } from '@sidequest/shared';
import { Auth, DynamicAuthGuard } from '../auth/auth.guard';
import type { DynamicClaims } from '../auth/dynamic-jwt';
import { idempotent } from '../common/idempotency';
import { ZodPipe } from '../common/zod.pipe';
import { DbService } from '../db/db.service';
import { UsersService } from '../users/users.service';
import { OrdersService, OrderView, SignedAttestation } from './orders.service';

class CreateOrderBody {
  @ApiProperty() listingId!: string;
  @ApiPropertyOptional() optionId?: string;
  @ApiPropertyOptional({ default: 1 }) quantity?: number;
  @ApiPropertyOptional({ description: 'Bookings: check-in / pick-up (ISO)' }) startsAt?: string;
  @ApiPropertyOptional({ description: 'Bookings: check-out / return (ISO)' }) endsAt?: string;
  @ApiPropertyOptional({ maxLength: 280 }) note?: string;
}

class NotificationView {
  @ApiProperty() id!: string;
  @ApiProperty() kind!: string;
  @ApiProperty() title!: string;
  @ApiProperty() body!: string;
  @ApiProperty({ type: Object }) data!: Record<string, unknown>;
  @ApiPropertyOptional({ nullable: true, type: String }) readAt!: string | null;
  @ApiProperty() createdAt!: string;
}

/** Player side of orders (food, water) and bookings (stays, rentals). */
@ApiTags('orders')
@ApiBearerAuth()
@UseGuards(DynamicAuthGuard)
@Controller('v1')
export class OrdersController {
  constructor(
    private readonly db: DbService,
    private readonly users: UsersService,
    private readonly orders: OrdersService,
  ) {}

  /**
   * Locks a quote for 10 minutes and returns what the wallet must send. Nothing is paid here: the app
   * shows the amount and asks the player to confirm before any transaction.
   */
  @RateLimit({ limit: 20, windowSec: 60 })
  @Post('orders')
  @ApiBody({ type: CreateOrderBody })
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @ApiOkResponse({ type: OrderView })
  async create(
    @Auth() auth: DynamicClaims,
    @Headers('idempotency-key') key: string | undefined,
    @Body(new ZodPipe(createOrderSchema)) body: CreateOrderBody & CreateOrderInput,
  ): Promise<OrderView> {
    return this.db.tx(async (c) => {
      const me = await this.users.ensure(auth, c);
      return idempotent(c, me.id, 'POST /v1/orders', key, body, () => this.orders.create(c, me, body));
    });
  }

  @Get('orders')
  @ApiOkResponse({ type: [OrderView] })
  async list(@Auth() auth: DynamicClaims): Promise<OrderView[]> {
    const me = await this.users.ensure(auth);
    return this.orders.listForUser(me.id);
  }

  @Get('orders/:id')
  @ApiOkResponse({ type: OrderView })
  async get(@Auth() auth: DynamicClaims, @Param('id', ParseUUIDPipe) id: string): Promise<OrderView> {
    const me = await this.users.ensure(auth);
    await this.orders.expireStale();
    const row = await this.orders.load(this.db, id);
    if (!row || row.user_id !== me.id) throw new NotFoundException();
    return this.orders.toView(row, 'player');
  }

  /** A fresh RefundAttestation for a declined on-chain purchase; the app submits PaymentVault.refund with it. */
  @Post('orders/:id/refund-attestation')
  @HttpCode(200)
  @ApiOkResponse({ type: SignedAttestation })
  async refundAttestation(@Auth() auth: DynamicClaims, @Param('id', ParseUUIDPipe) id: string): Promise<SignedAttestation> {
    const me = await this.users.ensure(auth);
    return this.orders.attestation(this.db, { userId: me.id }, id, 'refund');
  }

  @Post('orders/:id/cancel')
  @HttpCode(200)
  @ApiOkResponse({ type: OrderView })
  async cancel(@Auth() auth: DynamicClaims, @Param('id', ParseUUIDPipe) id: string): Promise<OrderView> {
    return this.db.tx(async (c) => this.orders.cancel(c, (await this.users.ensure(auth, c)).id, id));
  }

  /**
   * SIMULATED payment: only for orders created while no contract is configured. No transaction is sent
   * and no funds move; the order goes through the same checks as a real payment and is marked simulated.
   */
  @Post('orders/:id/simulate-payment')
  @HttpCode(200)
  @ApiOkResponse({ type: OrderView })
  async simulatePayment(@Auth() auth: DynamicClaims, @Param('id', ParseUUIDPipe) id: string): Promise<OrderView> {
    return this.db.tx(async (c) => {
      const me = await this.users.ensure(auth, c);
      await this.orders.expireStale(c);
      const row = await this.orders.load(c, id);
      if (!row || row.user_id !== me.id) throw new NotFoundException();
      if (row.payment_mode !== 'simulated') throw new ConflictException('This order is paid on Arc. Send it from your wallet.');
      if (row.status !== 'awaiting_payment') throw new ConflictException(`This order is ${row.status.replace('_', ' ')}.`);
      await this.orders.applyPayment(
        c,
        {
          simulated: true,
          txHash: '0x',
          logIndex: 0,
          contract: '0x0000000000000000000000000000000000000000',
          ref: row.payment_id,
          payer: me.walletAddress ?? '0x0000000000000000000000000000000000000000',
          amountMinor: BigInt(row.amount_minor),
          blockNumber: 0n,
          blockTime: new Date(),
        },
        0n,
      );
      return this.orders.toView((await this.orders.load(c, id))!, 'player');
    });
  }

  @Get('me/notifications')
  @ApiOkResponse({ type: [NotificationView] })
  async notifications(@Auth() auth: DynamicClaims): Promise<NotificationView[]> {
    const me = await this.users.ensure(auth);
    const { rows } = await this.db.query<{ id: string; kind: string; title: string; body: string; data: Record<string, unknown>; read_at: Date | null; created_at: Date }>(
      `SELECT id, kind, title, body, data, read_at, created_at FROM notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50`,
      [me.id],
    );
    return rows.map((r) => ({ id: r.id, kind: r.kind, title: r.title, body: r.body, data: r.data, readAt: r.read_at?.toISOString() ?? null, createdAt: r.created_at.toISOString() }));
  }

  @Post('me/notifications/read')
  @HttpCode(204)
  async readAll(@Auth() auth: DynamicClaims): Promise<void> {
    const me = await this.users.ensure(auth);
    await this.db.query(`UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL`, [me.id]);
  }
}
