# @sidequest/api

NestJS API for SideQuest. It is the only service that reads or writes the database.

## Run

```bash
# from the repo root, after `neon checkout dev` has written DATABASE_URL to .env.local
cp apps/api/.env.example apps/api/.env
npm run build -w @sidequest/shared -w @sidequest/api
npm run api            # http://localhost:3000, Swagger UI at /docs
npm test -w @sidequest/api
```

Environment (no secrets are hard-coded):

| Variable | Where it comes from |
| --- | --- |
| `DATABASE_URL` | pooled Neon connection string, from `neon env pull` (repo-root `.env.local`) |
| `DYNAMIC_ENVIRONMENT_ID` | public Dynamic environment id (`.env`) |
| `CORS_ORIGINS` | comma-separated browser origins (`.env`) |
| `PORT` | default 3000 |

## Endpoints

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/health` | database reachability, latest migration, PostGIS version |
| GET | `/v1/me` | Dynamic bearer token. Creates the player on first call; wallet comes from the token's verified credentials |
| PATCH | `/v1/me` | display name, country. Needs `If-Match: <version>`; a stale version returns 409 |
| GET | `/v1/usernames/{username}` | availability: free, `taken`, `reserved` or `invalid` |
| POST | `/v1/me/username/challenge` | issues a message naming the username and the wallet from the token (10 min, max 10 an hour) |
| POST | `/v1/me/username` | wallet signature over that message → username set, permanently. Replays get 410 |
| GET | `/v1/users/search?q=` | prefix + trigram search; public fields only, never wallets |
| GET | `/v1/users/{username}` | public profile with your relationship (`self`, `none`, `friends`, `outgoing`, `incoming`) |
| GET | `/v1/friends` | friends, incoming and outgoing requests |
| POST | `/v1/friends/requests` | by username. Retry-safe; if they already asked you, this accepts. Needs a claimed username |
| POST | `/v1/friends/requests/{id}/accept` · `/decline` | addressee only |
| DELETE | `/v1/friends/{userId}` | unfriend, or cancel a request you sent |

Signatures are checked with viem against Arc Testnet, so smart-contract wallets (ERC-1271/6492) work as well as plain keys.

## Auth

Dynamic **access tokens** are verified on every request against the environment's published JWKS (`app.dynamicauth.com/api/v0/sdk/<env>/.well-known/jwks`, cached): RS256 signature, issuer `app.dynamicauth.com/<env>`, expiry, and `user:basic` in the scope. Tokens are never logged.

## Conventions

- Every write also writes an `outbox_events` row in the same transaction (`DbService.tx` + `writeOutbox`).
- Synced tables carry `version`; updates take `If-Match` and fail with 409 on a stale version.
- Request bodies are validated with schemas from `@sidequest/shared`.
- After changing an endpoint, run `npm run openapi` at the repo root to regenerate the typed client.
