# @sidequest/db

Plain numbered SQL migrations (`migrations/NNNN_name.sql`), seed data and a small runner.

```bash
npm run db:migrate   # apply pending migrations (direct connection: DATABASE_URL_UNPOOLED)
npm run db:status    # list applied / pending
npm run db:seed      # idempotent seed data
```

- Each migration runs in its own transaction with its bookkeeping row in `schema_migrations`.
- Applied migrations are checksummed. **Never edit an applied migration**: the runner refuses. Add a new file.
- An advisory lock stops two runners applying migrations at once.
- Money is stored as exact integers in the smallest unit (`numeric`), times as `timestamptz` (UTC).
- Every table has a `uuid` id and `created_at`/`updated_at`; synced tables also have `version` (bumped by trigger) and `deleted_at`.
