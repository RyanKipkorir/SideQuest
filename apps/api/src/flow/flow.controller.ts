import { createHmac, timingSafeEqual } from 'node:crypto';
import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Logger,
  NotFoundException,
  Param,
  Post,
  Req,
  ServiceUnavailableException,
  UnauthorizedException,
  UnprocessableEntityException,
  UseGuards,
  BadGatewayException,
} from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiExcludeEndpoint, ApiOkResponse, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { z } from 'zod';
import { Auth, DynamicAuthGuard } from '../auth/auth.guard';
import type { DynamicClaims } from '../auth/dynamic-jwt';
import { RateLimit } from '../common/rate-limit';
import { ZodPipe } from '../common/zod.pipe';
import { DbService } from '../db/db.service';
import { UsersService } from '../users/users.service';
import { flowConfig } from './flow.config';

class FlowSourceChainView {
  @ApiProperty({ example: 'EVM' }) chainName!: string;
  @ApiProperty({ example: '84532' }) chainId!: string;
  @ApiProperty({ example: 'Base Sepolia' }) label!: string;
}
class FlowConfigView {
  @ApiProperty({ description: 'False until Dynamic enables Flow and the API token is set' }) enabled!: boolean;
  @ApiProperty() settlementChainId!: string;
  @ApiProperty() settlementChainLabel!: string;
  @ApiProperty() settlementToken!: string;
  @ApiProperty({ type: [FlowSourceChainView] }) sourceChains!: FlowSourceChainView[];
  @ApiProperty() minUsd!: number;
  @ApiProperty() maxUsd!: number;
}
class PayinView {
  @ApiProperty() id!: string;
  @ApiProperty() flowId!: string;
  @ApiProperty({ example: '25.00' }) amountUsd!: string;
  @ApiProperty() destination!: string;
  @ApiProperty() settlementChainId!: string;
  @ApiProperty({ description: 'initiated … source_confirmed, cancelled, expired, failed' }) executionState!: string;
  @ApiProperty({ description: 'none, routing, bridging, swapping, settling, completed, failed' }) settlementState!: string;
  @ApiProperty({ description: 'unknown, cleared, blocked' }) riskState!: string;
  @ApiProperty({ enum: ['pending', 'settling', 'completed', 'failed'] }) status!: 'pending' | 'settling' | 'completed' | 'failed';
  @ApiPropertyOptional({ nullable: true, type: String }) sourceTxHash!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) settlementTxHash!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) settledAmount!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) failure!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) expiresAt!: string | null;
  @ApiProperty() createdAt!: string;
}
class CreatePayinBody {
  @ApiProperty({ example: 25, description: 'US dollars, settled as USDC to your wallet' }) amountUsd!: number;
}

const createPayinSchema = z.object({ amountUsd: z.number().finite() });

type PayinRow = {
  id: string;
  flow_id: string;
  amount_usd: string;
  destination: string;
  settlement_chain_id: string;
  execution_state: string;
  settlement_state: string;
  risk_state: string;
  source_tx_hash: string | null;
  settlement_tx_hash: string | null;
  settled_amount: string | null;
  failure: string | null;
  expires_at: Date | null;
  created_at: Date;
};

/** One word for the app: the three Dynamic state axes folded into what the player needs to know. */
function statusOf(r: Pick<PayinRow, 'execution_state' | 'settlement_state' | 'risk_state'>): PayinView['status'] {
  if (r.settlement_state === 'completed') return 'completed';
  if (r.settlement_state === 'failed' || r.risk_state === 'blocked' || ['cancelled', 'expired', 'failed'].includes(r.execution_state)) return 'failed';
  if (['routing', 'bridging', 'swapping', 'settling'].includes(r.settlement_state) || r.execution_state === 'source_confirmed') return 'settling';
  return 'pending';
}

function view(r: PayinRow): PayinView {
  return {
    id: r.id,
    flowId: r.flow_id,
    amountUsd: r.amount_usd,
    destination: r.destination,
    settlementChainId: r.settlement_chain_id,
    executionState: r.execution_state,
    settlementState: r.settlement_state,
    riskState: r.risk_state,
    status: statusOf(r),
    sourceTxHash: r.source_tx_hash,
    settlementTxHash: r.settlement_tx_hash,
    settledAmount: r.settled_amount,
    failure: r.failure,
    expiresAt: r.expires_at?.toISOString() ?? null,
    createdAt: r.created_at.toISOString(),
  };
}

const COLUMNS = `id, flow_id, amount_usd::text AS amount_usd, destination, settlement_chain_id, execution_state, settlement_state,
  risk_state, source_tx_hash, settlement_tx_hash, settled_amount, failure, expires_at, created_at`;

/**
 * Pay-in with Dynamic Flow: the player pays any supported token on any supported chain and Dynamic
 * settles USDC to the player's own wallet. The API only creates the flow (server token) and records
 * the states Dynamic's webhooks report. It never holds funds or keys.
 */
@ApiTags('payins')
@Controller('v1')
export class FlowController {
  private readonly log = new Logger('Flow');

  constructor(
    private readonly db: DbService,
    private readonly users: UsersService,
  ) {}

  @Get('payins/config')
  @ApiOkResponse({ type: FlowConfigView })
  config(): FlowConfigView {
    return {
      enabled: !!flowConfig.apiToken(),
      settlementChainId: flowConfig.settlementChainId(),
      settlementChainLabel: flowConfig.settlementChainLabel(),
      settlementToken: 'USDC',
      sourceChains: flowConfig.sourceChains(),
      minUsd: flowConfig.minUsd(),
      maxUsd: flowConfig.maxUsd(),
    };
  }

  @Post('me/payins')
  @RateLimit({ limit: 10, windowSec: 60 })
  @ApiBearerAuth()
  @UseGuards(DynamicAuthGuard)
  @ApiBody({ type: CreatePayinBody })
  @ApiOkResponse({ type: PayinView })
  async create(@Auth() auth: DynamicClaims, @Body(new ZodPipe(createPayinSchema)) body: z.infer<typeof createPayinSchema>): Promise<PayinView> {
    const token = flowConfig.apiToken();
    if (!token) throw new ServiceUnavailableException('Pay-in is not available yet: Dynamic Flow is not enabled for this app.');
    const amount = Math.round(body.amountUsd * 100) / 100;
    if (amount < flowConfig.minUsd() || amount > flowConfig.maxUsd()) {
      throw new UnprocessableEntityException(`Pay in between $${flowConfig.minUsd()} and $${flowConfig.maxUsd()}.`);
    }
    const me = await this.users.ensure(auth);
    if (!me.walletAddress) throw new UnprocessableEntityException('Set up your wallet first, so there is somewhere to send the USDC.');

    const res = await fetch(`${flowConfig.apiBase()}/server/${flowConfig.environmentId()}/flow/payment`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        amount: amount.toFixed(2),
        currency: 'USD',
        settlementConfig: {
          strategy: 'cheapest',
          settlements: [
            { chainName: 'EVM', chainId: flowConfig.settlementChainId(), tokenAddress: flowConfig.settlementUsdc(), symbol: 'USDC', tokenDecimals: 6 },
          ],
        },
        destinationConfig: { destinations: [{ chainName: 'EVM', type: 'address', identifier: me.walletAddress }] },
        // The memo carries no personal data: only our own pay-in reference.
        memo: { kind: 'sidequest_payin' },
      }),
      signal: AbortSignal.timeout(20_000),
    }).catch((err: unknown) => {
      throw new BadGatewayException(`Could not reach Dynamic: ${(err as Error).message}`);
    });
    const payload = (await res.json().catch(() => ({}))) as { flow?: { id?: string; expiresAt?: string }; error?: string };
    if (!res.ok || !payload.flow?.id) {
      this.log.warn(`Flow create failed with ${res.status}`);
      if (res.status === 400) throw new ServiceUnavailableException('Dynamic refused the pay-in. Flow may not be enabled for this environment yet.');
      throw new BadGatewayException(payload.error ? `Dynamic: ${payload.error}` : `Dynamic answered ${res.status}.`);
    }
    const { rows } = await this.db.query<PayinRow>(
      `INSERT INTO flow_payins (user_id, flow_id, amount_usd, destination, settlement_chain_id, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING ${COLUMNS}`,
      [me.id, payload.flow.id, amount, me.walletAddress.toLowerCase(), flowConfig.settlementChainId(), payload.flow.expiresAt ?? null],
    );
    return view(rows[0]);
  }

  @Get('me/payins')
  @ApiBearerAuth()
  @UseGuards(DynamicAuthGuard)
  @ApiOkResponse({ type: [PayinView] })
  async list(@Auth() auth: DynamicClaims): Promise<PayinView[]> {
    const me = await this.users.ensure(auth);
    const { rows } = await this.db.query<PayinRow>(`SELECT ${COLUMNS} FROM flow_payins WHERE user_id = $1 ORDER BY created_at DESC LIMIT 20`, [me.id]);
    return rows.map(view);
  }

  @Get('me/payins/:flowId')
  @ApiBearerAuth()
  @UseGuards(DynamicAuthGuard)
  @ApiOkResponse({ type: PayinView })
  async one(@Auth() auth: DynamicClaims, @Param('flowId') flowId: string): Promise<PayinView> {
    const me = await this.users.ensure(auth);
    const { rows } = await this.db.query<PayinRow>(`SELECT ${COLUMNS} FROM flow_payins WHERE user_id = $1 AND flow_id = $2`, [me.id, flowId]);
    if (!rows[0]) throw new NotFoundException('No such pay-in.');
    return view(rows[0]);
  }

  /**
   * Dynamic's webhook (Console → Developer → Webhooks, events flow.execution.updated, flow.settlement.updated
   * and flow.risk.updated). Verified with HMAC-SHA256 of the raw body; each event is applied once.
   */
  @Post('webhooks/dynamic-flow')
  @HttpCode(200)
  @RateLimit(false)
  @ApiExcludeEndpoint()
  async webhook(@Req() req: Request & { rawBody?: Buffer }, @Headers('x-dynamic-signature-256') signature: string | undefined): Promise<{ ok: true }> {
    const secret = flowConfig.webhookSecret();
    if (!secret) throw new ServiceUnavailableException('Webhook secret is not configured.');
    if (!req.rawBody || !signature || !verifySignature(req.rawBody, signature, secret)) throw new UnauthorizedException('Bad signature');

    const event = req.body as {
      eventId?: string;
      eventName?: string;
      data?: { axis?: string; flowId?: string; newState?: string; additionalData?: Record<string, unknown> };
    };
    const flowId = event.data?.flowId;
    const axis = event.data?.axis;
    const state = event.data?.newState;
    if (!event.eventId || !flowId || !axis || !state || !/^[a-z_]{2,40}$/.test(state)) return { ok: true };

    await this.db.tx(async (c) => {
      const fresh = await c.query(
        `INSERT INTO flow_webhook_events (event_id, flow_id, event_name) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
        [event.eventId, flowId, event.eventName ?? axis],
      );
      if (!fresh.rowCount) return; // already applied
      const extra = event.data?.additionalData ?? {};
      const str = (v: unknown) => (typeof v === 'string' && v.length <= 200 ? v : null);
      if (axis === 'execution') {
        await c.query(
          `UPDATE flow_payins SET execution_state = $2, source_tx_hash = COALESCE($3, source_tx_hash),
             failure = COALESCE($4, failure), updated_at = now() WHERE flow_id = $1`,
          [flowId, state, str(extra.txHash), state === 'failed' ? failureText(extra.failure) : null],
        );
      } else if (axis === 'settlement') {
        const settled = extra.settledAmount as { amount?: unknown } | undefined;
        // Out-of-order deliveries: never move a completed settlement backwards.
        await c.query(
          `UPDATE flow_payins SET settlement_state = CASE WHEN settlement_state = 'completed' THEN settlement_state ELSE $2 END,
             settlement_tx_hash = COALESCE($3, settlement_tx_hash), settled_amount = COALESCE($4, settled_amount),
             completed_at = CASE WHEN $2 = 'completed' THEN COALESCE(completed_at, now()) ELSE completed_at END,
             failure = COALESCE($5, failure), updated_at = now() WHERE flow_id = $1`,
          [flowId, state, str(extra.settlementTxHash), str(settled?.amount), state === 'failed' ? failureText(extra.failure) : null],
        );
      } else if (axis === 'risk') {
        await c.query(`UPDATE flow_payins SET risk_state = $2, updated_at = now() WHERE flow_id = $1`, [flowId, state]);
      }
    });
    return { ok: true };
  }
}

function failureText(f: unknown): string {
  if (f && typeof f === 'object' && 'message' in f && typeof (f as { message: unknown }).message === 'string') {
    return (f as { message: string }).message.slice(0, 200);
  }
  return 'The payment failed.';
}

/** `x-dynamic-signature-256: sha256=<hex>` = HMAC-SHA256(secret, raw body), compared in constant time. */
export function verifySignature(raw: Buffer, header: string, secret: string): boolean {
  const got = header.startsWith('sha256=') ? header.slice(7) : header;
  if (!/^[0-9a-f]{64}$/i.test(got)) return false;
  const want = createHmac('sha256', secret).update(raw).digest('hex');
  return timingSafeEqual(Buffer.from(got.toLowerCase(), 'hex'), Buffer.from(want, 'hex'));
}
