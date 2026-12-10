import { Controller, Get, HttpCode, ServiceUnavailableException } from '@nestjs/common';
import { RateLimit } from '../common/rate-limit';
import { ApiOkResponse, ApiProperty, ApiTags } from '@nestjs/swagger';
import { DbService } from '../db/db.service';
import { arcClient } from '../chain/arc';
import { paymentsConfig } from '../payments/payments.config';

class HealthDb {
  @ApiProperty() ok!: boolean;
  @ApiProperty() latencyMs!: number;
  @ApiProperty({ description: 'Latest applied migration, e.g. 0001' }) migration!: string;
  @ApiProperty() postgis!: string;
}

export class HealthResponse {
  @ApiProperty({ enum: ['ok'] }) status!: 'ok';
  @ApiProperty() time!: string;
  @ApiProperty({ type: HealthDb }) db!: HealthDb;
}

@ApiTags('health')
@Controller('health')
export class HealthController {
  constructor(private readonly db: DbService) {}

  @RateLimit(false)
  @Get()
  @HttpCode(200)
  @ApiOkResponse({ type: HealthResponse })
  async health(): Promise<HealthResponse> {
    const started = performance.now();
    try {
      const { rows } = await this.db.query<{ migration: string | null; postgis: string }>(`
        SELECT
          (SELECT max(version) FROM schema_migrations) AS migration,
          postgis_lib_version() AS postgis`);
      return {
        status: 'ok',
        time: new Date().toISOString(),
        db: {
          ok: true,
          latencyMs: Math.round(performance.now() - started),
          migration: rows[0].migration ?? 'none',
          postgis: rows[0].postgis,
        },
      };
    } catch (err) {
      throw new ServiceUnavailableException({ status: 'error', db: { ok: false, error: (err as Error).message } });
    }
  }

  /**
   * Readiness for monitors (Phase 6): database, Arc RPC and the verifier signer, each with its latency.
   * 503 only when the database is down; Arc or signer trouble shows as ok: false so alerts can tell them apart.
   * /health stays the cheap liveness check Render uses.
   */
  @Get('ready')
  @RateLimit(false)
  async ready() {
    const timed = async <T>(fn: () => Promise<T>) => {
      const t = performance.now();
      try {
        const value = await fn();
        return { ok: true as const, latencyMs: Math.round(performance.now() - t), value };
      } catch (err) {
        return { ok: false as const, latencyMs: Math.round(performance.now() - t), error: (err as Error).message.split('\n')[0].slice(0, 200) };
      }
    };
    const signerUrl = paymentsConfig.signerUrl();
    const [db, arc, signer] = await Promise.all([
      timed(() => this.db.query('SELECT 1')),
      timed(() => arcClient.getBlockNumber()),
      signerUrl
        ? timed(async () => {
            const res = await fetch(signerUrl.replace(/\/sign\/?$/, '/health'), { signal: AbortSignal.timeout(8000) });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            return true;
          })
        : Promise.resolve(null),
    ]);
    const body = {
      status: db.ok && arc.ok && (signer?.ok ?? true) ? 'ok' : 'degraded',
      time: new Date().toISOString(),
      db: { ok: db.ok, latencyMs: db.latencyMs, ...(db.ok ? {} : { error: db.error }) },
      arc: { ok: arc.ok, latencyMs: arc.latencyMs, ...(arc.ok ? { block: String(arc.value) } : { error: arc.error }) },
      signer: signer ? { ok: signer.ok, latencyMs: signer.latencyMs, ...(signer.ok ? {} : { error: signer.error }) } : { ok: null, configured: false },
    };
    if (!db.ok) throw new ServiceUnavailableException(body);
    return body;
  }
}
