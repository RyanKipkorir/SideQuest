/** Idempotent seed data shared by every branch. Safe to run repeatedly. */
import { fileURLToPath } from 'node:url';
import { connectWithRetry, directUrl } from './migrate.js';

async function main() {
  const client = await connectWithRetry(directUrl());
  try {
    const { rowCount } = await client.query(
      `INSERT INTO seasons (number, starts_at, ends_at)
       VALUES (1, '2026-01-01T00:00:00Z', '2027-01-01T00:00:00Z')
       ON CONFLICT (number) DO NOTHING`,
    );
    console.log(rowCount ? 'seeded season 1' : 'season 1 already present');
  } finally {
    await client.end();
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
