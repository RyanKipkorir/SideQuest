# Operations (Phase 6)

How SideQuest is watched, limited and restored. Everything here is for the Arc Testnet deployment on
Render and Neon; read the "Before mainnet" list at the end before real money is involved.

## Monitoring

| What | Where | Notes |
|---|---|---|
| Liveness | `GET /health` | Database round trip and the latest migration. Render's health check uses it and restarts the API when it fails. Never rate limited. |
| Readiness | `GET /health/ready` | Database, Arc RPC (latest block) and the verifier signer, each with latency. Answers 503 only when the database is down; Arc or signer trouble shows as `ok: false` with `status: "degraded"`. |
| Request metrics | `GET /v1/admin/metrics` (staff), or the portal admin page → Health | Requests by status class, p50/p95/p99 latency over the last 2,000 requests, rate-limited counts, slowest routes. In memory: resets when the API restarts. |
| Request logs | Render → sidequest-api → Logs | One JSON line per request: `{ route, status, ms }`, with the route pattern (`/v1/quests/chain/:id`), never ids, query strings, bodies or tokens. 5xx and requests over 1.5 s log as warnings. |
| Audit log | portal admin page → Audit log, or `GET /v1/admin/audit` | Every staff decision, merchant change, sponsored quest and voucher redemption, with who and why. |

**Alerts to set up (by you, in your accounts):**
1. Render → sidequest-api → Settings → Notifications: email on failed deploys and on health check failures.
2. An external uptime monitor (any free one) on `https://sidequest-api-bazo.onrender.com/health/ready`
   every 5 minutes, alerting when the status is not 200 **or** the body contains `"degraded"`.
   On the free plan the API sleeps when idle; a 5-minute monitor also keeps it awake, which uses
   Render's monthly free hours. Choose one or the other.
3. Neon console → the production project → Monitoring: check connection counts after busy days.

## Rate limits

In-memory fixed windows (`apps/api/src/common/rate-limit.ts`), keyed by the signed-in player (or the IP
when signed out), plus 600 requests a minute per IP across the API. Over the limit: `429` with
`Retry-After`.

| Route | Limit a minute |
|---|---|
| Default (every route not listed) | 120 |
| Map pins (public) | 300 |
| Username availability | 90 |
| Username challenge, username claim | 10 each |
| Create a quest, create a sponsored quest | 10 each |
| Checkpoint check-in | 30 |
| Voucher check / redeem | 60 / 30 |
| Friend requests, orders | 20 each |
| Player search, username → wallet | 60 / 30 |
| SOS and SOS resolve, `/health` | never limited |

The counters live in the API process. With one instance (today) the limits are exact; with N instances
each counts on its own, so move the counters to Postgres or Redis before scaling out. Tests run with
`RATE_LIMIT_MULTIPLIER=100`; production leaves it unset.

## Load test of the map query

`apps/api/test/load/map.load.mjs` seeds synthetic approved merchants in the **development** database,
runs the map query under concurrency, prints latency percentiles and the query plan, and deletes what it
seeded. It refuses a `DATABASE_URL` that looks like production.

```
cd apps/api
npm run build
node --env-file-if-exists=../../.env.local test/load/map.load.mjs 2000 600 20
```

Results on 2026-12-10 with 2,000 locations in Nairobi:
- The SQL itself runs in **1.5 to 1.9 ms** (spatial index on `merchant_locations.geo`, then hash joins).
- The first run found the real bottleneck: building a date formatter for every pin's "open now" cost
  **120 ms of blocking CPU** per city-wide response (300 pins), so 20 phones panning at once queued behind
  each other (2.4 requests a second, p50 5.6 s). Formatters are now cached per time zone: **6 ms**.
- End-to-end numbers measured from a laptop in Kenya against Neon in eu-west-2 were dominated by dropped
  and slow database connections, so they are not a fair measure. Re-run the script from a machine close to
  Neon (for example a CI job in Europe) to get throughput numbers worth quoting.

## Neon point-in-time restore drill

Do this once now and again before mainnet. It proves a bad migration or a deleted table can be undone,
and how long it takes. It does not touch production data: the restore goes into a new branch.

1. Note the time, then make a harmless, visible change in a **development** branch (for example insert a
   row into `reserved_usernames` with a name like `restoredrill`) and note the time again.
2. Neon console → the project → Branches → Create branch. Choose to branch from a **point in time** and
   pick a moment between your two notes, before the change.
3. Open the new branch's connection string (direct, not `-pooler`) and check the row is **not** there:
   `SELECT * FROM reserved_usernames WHERE username = 'restoredrill';`
4. Write down how long steps 2–3 took and the oldest point in time your plan lets you pick (the restore
   window). If the window is shorter than you are comfortable with, that is a plan decision.
5. Delete the drill branch and the drill row.

To actually recover production: create a branch from the point in time just before the incident, check
it, then point Render's `DATABASE_URL` at it (or restore the primary branch from the console) and redeploy.

## Before mainnet

- **External smart contract audit** of `packages/contracts` (QuestRegistry, QuestVault, CompletionAttestor,
  QuestModeration, PaymentVault, DepositEscrow, MerchantBilling, Authority). Testnet only until then.
- Rotate the Neon production password (it was shared in a chat) and update Render.
- Move rate-limit counters out of process if the API runs on more than one instance.
- Decide the open items in the brief's section 13 (platform fee, Epic payout model, tier amounts…).
- Run the restore drill and the load test again on the mainnet setup.
