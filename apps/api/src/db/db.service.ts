import { Injectable, Logger, OnApplicationShutdown } from '@nestjs/common';
import pg from 'pg';
import { config } from '../config';

/**
 * node-postgres Pool over Neon's POOLED connection string. The API is a long-running server, so a
 * TCP pool is the right driver (the HTTP/WebSocket serverless driver is for edge/serverless runtimes).
 */
@Injectable()
export class DbService implements OnApplicationShutdown {
  private readonly logger = new Logger(DbService.name);
  readonly pool = new pg.Pool({
    connectionString: config.databaseUrl(),
    max: 10,
    idleTimeoutMillis: 30_000,
    // Non-production Neon computes scale to zero; waking one can take a few seconds.
    connectionTimeoutMillis: 15_000,
  });

  constructor() {
    this.pool.on('error', (err) => this.logger.error(`idle client error: ${err.message}`));
  }

  /** Retries the first connection while a scaled-to-zero compute wakes up. */
  async waitUntilReady(attempts = 6): Promise<void> {
    for (let i = 0; ; i++) {
      try {
        await this.pool.query('SELECT 1');
        return;
      } catch (err) {
        if (i + 1 >= attempts) throw err;
        const wait = Math.min(1000 * 2 ** i, 15_000);
        this.logger.warn(`database not ready (attempt ${i + 1}/${attempts}), retrying in ${wait}ms`);
        await new Promise((r) => setTimeout(r, wait));
      }
    }
  }

  query<R extends pg.QueryResultRow = pg.QueryResultRow>(text: string, values?: unknown[]) {
    return this.pool.query<R>(text, values);
  }

  /** Runs `fn` in one transaction. Every write also writes its outbox event inside `fn`. */
  async tx<T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  async onApplicationShutdown() {
    await this.pool.end();
  }
}

/** Anything that runs a query: the pool-backed DbService or a transaction's client. */
export type Queryable = {
  query<R extends pg.QueryResultRow = pg.QueryResultRow>(text: string, values?: unknown[]): Promise<pg.QueryResult<R>>;
};

/** Writes an outbox event on the same client (same transaction) as the change it describes. */
export function writeOutbox(
  client: Queryable,
  event: { aggregateType: string; aggregateId: string; type: string; payload?: unknown },
) {
  return client.query(
    `INSERT INTO outbox_events (aggregate_type, aggregate_id, event_type, payload) VALUES ($1, $2, $3, $4)`,
    [event.aggregateType, event.aggregateId, event.type, JSON.stringify(event.payload ?? {})],
  );
}
