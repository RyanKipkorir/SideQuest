/**
 * Phase 6 load test of the public map query (GET /v1/map/pins).
 *
 *   npm run build && node --env-file-if-exists=../../.env.local test/load/map.load.mjs [locations] [requests] [concurrency]
 *
 * Seeds synthetic approved merchants across Nairobi in the DEVELOPMENT database (never point this at
 * production), starts the API locally, fires map requests with slightly different viewports, prints
 * latency percentiles, throughput and the query plan, then deletes everything it seeded.
 * Latency includes the round trip from this machine to Neon, so it is an upper bound for Render.
 */
import pg from 'pg';
import { startHarness } from '../harness.mjs';

const LOCATIONS = Number(process.argv[2] ?? 2000);
const REQUESTS = Number(process.argv[3] ?? 600);
const CONCURRENCY = Number(process.argv[4] ?? 20);
const PER_MERCHANT = 10;
const TAG = `LoadTest ${Date.now().toString(36)}`;
const NAIROBI = { w: 36.65, s: -1.45, e: 37.1, n: -1.15 };

if (/prod|main/i.test(process.env.DATABASE_URL ?? '') && !process.env.LOAD_TEST_I_MEAN_IT) {
  console.error('Refusing: DATABASE_URL looks like production.');
  process.exit(1);
}

const h = await startHarness();
const { db } = h;
// Neon may drop an idle connection mid-run; report it instead of crashing before cleanup.
db.on('error', (e) => console.warn('db connection dropped:', e.message));
const pct = (a, p) => a[Math.min(a.length - 1, Math.floor((p / 100) * a.length))];

try {
  console.log(`Seeding ${LOCATIONS} locations (${Math.ceil(LOCATIONS / PER_MERCHANT)} merchants)…`);
  const t0 = performance.now();
  await db.query(
    `WITH m AS (
       INSERT INTO merchants (name, phone, status)
       SELECT $1::text || ' ' || g, '+254700000000', 'approved' FROM generate_series(1, $2::int) g
       RETURNING id
     ), l AS (
       INSERT INTO merchant_locations (merchant_id, name, address, geo, opening_hours, timezone)
       SELECT m.id, 'Spot ' || g, 'Synthetic',
              ST_SetSRID(ST_MakePoint($3::float8 + random() * ($5::float8 - $3::float8), $4::float8 + random() * ($6::float8 - $4::float8)), 4326)::geography,
              '{}'::jsonb, 'Africa/Nairobi'
         FROM m CROSS JOIN generate_series(1, $7::int) g
       RETURNING id, merchant_id
     )
     INSERT INTO listings (merchant_id, location_id, type, name, price_minor, currency, active)
     SELECT merchant_id, id, (ARRAY['food','water','stay','rental'])[1 + floor(random() * 4)::int], 'Item', 10000, 'KES', true FROM l`,
    [TAG, Math.ceil(LOCATIONS / PER_MERCHANT), NAIROBI.w, NAIROBI.s, NAIROBI.e, NAIROBI.n, PER_MERCHANT],
  );
  await db.query('ANALYZE merchant_locations; ANALYZE listings; ANALYZE merchants;');
  console.log(`  seeded in ${Math.round(performance.now() - t0)} ms`);

  // A city-wide viewport and a neighbourhood one, as a phone shows them.
  const views = [
    ['city', [36.7, -1.35, 36.95, -1.2]],
    ['neighbourhood', [36.8, -1.29, 36.83, -1.26]],
  ];
  const plan = await db.query(
    `EXPLAIN (ANALYZE, BUFFERS, FORMAT TEXT)
     SELECT l.id FROM merchant_locations l
       JOIN merchants m ON m.id = l.merchant_id AND m.status = 'approved' AND m.deleted_at IS NULL
            AND NOT EXISTS (SELECT 1 FROM merchant_invoices i WHERE i.merchant_id = m.id AND i.paid_at IS NULL AND i.due_at < now())
       JOIN listings li ON li.location_id = l.id AND li.active AND li.deleted_at IS NULL
      WHERE l.deleted_at IS NULL AND l.geo && ST_MakeEnvelope($1, $2, $3, $4, 4326)::geography
      GROUP BY l.id, m.name ORDER BY l.id LIMIT 301`,
    views[0][1],
  );
  console.log('\nQuery plan (city view):');
  for (const r of plan.rows) console.log('  ' + r['QUERY PLAN']);

  for (const [label, [w, s, e, n]] of views) {
    const times = [];
    let errors = 0;
    let pins = 0;
    let truncated = 0;
    let next = 0;
    const started = performance.now();
    const worker = async () => {
      while (next < REQUESTS) {
        next += 1;
        const j = (Math.random() - 0.5) * 0.01; // a slightly different viewport each time, like panning
        const url = `${h.baseUrl}/v1/map/pins?bbox=${w + j},${s + j},${e + j},${n + j}`;
        const t = performance.now();
        try {
          const res = await fetch(url);
          const body = await res.json();
          if (!res.ok) errors += 1;
          else {
            pins += body.pins.length;
            if (body.truncated) truncated += 1;
          }
        } catch {
          errors += 1;
        }
        times.push(performance.now() - t);
      }
    };
    await Promise.all(Array.from({ length: CONCURRENCY }, worker));
    const secs = (performance.now() - started) / 1000;
    times.sort((a, b) => a - b);
    console.log(
      `\n${label}: ${REQUESTS} requests, ${CONCURRENCY} at a time → ${(REQUESTS / secs).toFixed(1)} req/s, ` +
        `p50 ${Math.round(pct(times, 50))} ms, p95 ${Math.round(pct(times, 95))} ms, p99 ${Math.round(pct(times, 99))} ms, ` +
        `${errors} errors, ${Math.round(pins / Math.max(1, REQUESTS - errors))} pins per response, ${truncated} truncated at 300`,
    );
  }
} finally {
  console.log('\nRemoving seeded data…');
  // A fresh connection (the harness one may have dropped), retried: leftovers break other tests' map areas.
  for (let attempt = 1; attempt <= 5; attempt++) {
    const clean = new pg.Client({ connectionString: process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL, connectionTimeoutMillis: 30_000 });
    try {
      await clean.connect();
      const ms = `SELECT id FROM merchants WHERE name LIKE $1`;
      await clean.query(`DELETE FROM listings WHERE merchant_id IN (${ms})`, [`${TAG}%`]);
      await clean.query(`DELETE FROM merchant_locations WHERE merchant_id IN (${ms})`, [`${TAG}%`]);
      const gone = await clean.query(`DELETE FROM merchants WHERE name LIKE $1`, [`${TAG}%`]);
      console.log(`  removed ${gone.rowCount} synthetic merchants`);
      break;
    } catch (e) {
      console.warn(`  cleanup attempt ${attempt} failed: ${e.message}${attempt === 5 ? ` — delete merchants named '${TAG}%' by hand` : ''}`);
    } finally {
      await clean.end().catch(() => {});
    }
  }
  await h.stop().catch((e) => console.warn('harness stop:', e.message));
}
