import { Controller, Get, HttpCode, ServiceUnavailableException } from '@nestjs/common';
import { ApiOkResponse, ApiProperty, ApiTags } from '@nestjs/swagger';
import { DbService } from '../db/db.service';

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
}
