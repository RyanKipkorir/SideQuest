/**
 * Applies packages/db/migrations/NNNN_name.sql in order, once each, over the DIRECT (unpooled)
 * Neon connection. Each file runs in its own transaction together with its bookkeeping row.
 * Applied files are checksummed: editing a migration after it ran fails loudly instead of drifting.
 *
 *   npm run migrate              apply pending migrations
 *   npm run migrate -- --status  list applied / pending, change nothing
 */
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const MIGRATIONS_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
const FILE_PATTERN = /^(\d{4})_[a-z0-9_]+\.sql$/;
// A fixed key so two runners (two CI jobs, say) never apply migrations at the same time.
const LOCK_KEY = 5042002;

/** pg 8 warns that sslmode=require will mean something weaker later; pin today's behaviour (verify-full). */
export function withVerifiedSsl(url: string): string {
  return url.replace(/([?&])sslmode=(require|prefer|verify-ca)(?=&|$)/, '$1sslmode=verify-full');
}

export function directUrl(): string {
  const url = process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL_DIRECT;
  if (!url) {
    throw new Error(
      'DATABASE_URL_UNPOOLED is not set. Migrations need the direct (non-pooled) Neon connection string.',
    );
  }
  return withVerifiedSsl(url);
}

/** Neon computes on non-production branches scale to zero; the first connection can take a few seconds. */
export async function connectWithRetry(connectionString: string, attempts = 6): Promise<pg.Client> {
  let lastError: unknown;
  for (let i = 0; i < attempts; i++) {
    const client = new pg.Client({ connectionString, connectionTimeoutMillis: 15_000 });
    try {
      await client.connect();
      return client;
    } catch (err) {
      lastError = err;
      await client.end().catch(() => {});
      const wait = Math.min(1000 * 2 ** i, 15_000);
      console.warn(`connect attempt ${i + 1}/${attempts} failed, retrying in ${wait}ms`);
      await new Promise((r) => setTimeout(r, wait));
    }
  }
  throw lastError;
}

async function main() {
  const statusOnly = process.argv.includes('--status');
  const files = (await readdir(MIGRATIONS_DIR)).filter((f) => FILE_PATTERN.test(f)).sort();
  const client = await connectWithRetry(directUrl());
  try {
    await client.query('SELECT pg_advisory_lock($1)', [LOCK_KEY]);
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version     text PRIMARY KEY,
        name        text NOT NULL,
        checksum    text NOT NULL,
        applied_at  timestamptz NOT NULL DEFAULT now()
      )`);
    const { rows } = await client.query<{ version: string; checksum: string }>(
      'SELECT version, checksum FROM schema_migrations',
    );
    const applied = new Map(rows.map((r) => [r.version, r.checksum]));

    let ran = 0;
    for (const file of files) {
      const version = file.slice(0, 4);
      const sql = await readFile(join(MIGRATIONS_DIR, file), 'utf8');
      const checksum = createHash('sha256').update(sql).digest('hex');
      const done = applied.get(version);
      if (done) {
        if (done !== checksum) {
          throw new Error(`${file} was edited after it was applied. Add a new migration instead.`);
        }
        if (statusOnly) console.log(`applied  ${file}`);
        continue;
      }
      if (statusOnly) {
        console.log(`pending  ${file}`);
        continue;
      }
      process.stdout.write(`applying ${file} ... `);
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (version, name, checksum) VALUES ($1, $2, $3)', [
          version,
          file,
          checksum,
        ]);
        await client.query('COMMIT');
        console.log('ok');
        ran++;
      } catch (err) {
        await client.query('ROLLBACK');
        console.log('FAILED');
        throw err;
      }
    }
    if (!statusOnly) console.log(ran ? `${ran} migration(s) applied` : 'database is up to date');
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [LOCK_KEY]).catch(() => {});
    await client.end();
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
