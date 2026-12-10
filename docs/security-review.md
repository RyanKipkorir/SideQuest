# Security review (Phase 6, 2026-12-10)

An internal review of the API, signer, portal and app as they stand on Arc Testnet. It is **not** a
substitute for the external smart contract audit required before mainnet. Each item says what was
checked, what was found and what was done.

## What holds

- **Authentication.** Dynamic access tokens are verified against Dynamic's JWKS: RS256 only, issuer
  `app.dynamicauth.com/<environment id>`, expiry, matching `environment_id`, and the `user:basic` scope
  (`apps/api/src/auth/dynamic-jwt.ts`). Tokens are never logged.
- **Wallet ownership.** Minified tokens carry no wallet list, so a wallet is proved by signing a server
  challenge, never read from the token or trusted from the client.
- **Keys.** The backend holds no private keys. The verifier key lives in a Circle developer-controlled
  wallet; the signer service only signs EIP-712 types its policy allows (`apps/verifier-signer/src/policy.mjs`)
  and requires a bearer token of at least 32 characters, compared in constant time.
- **Money moves only from the user's own wallet**, after the app or portal shows the exact amount, sender,
  recipient and network. The API signs permits; contracts hold funds in vault or escrow.
- **Authorisation on Phase 5 routes** is covered by tests: sponsor actions are owner-only, voucher checks
  and redemptions are scoped to the voucher's own business (others get 404), staff review is staff-only,
  a player cannot redeem their own voucher, check-ins must be in order, near the point, and physically
  plausible (accuracy and travel speed).
- **Admin tools (Phase 6).** Moderators read; only admins suspend players or change staff; nobody changes
  their own account or role; staff must lose the role before suspension. Every change is audited with a reason.
- **SQL.** All queries are parameterised; `LIKE` inputs escape `%`, `_` and `\`.
- **Logs** record route patterns, status and timing only: no ids, query strings, bodies or tokens.
- **Voucher codes** are 10 characters from a 32-symbol alphabet (about 50 bits) from `crypto.randomInt`;
  the check endpoint is limited to 60 a minute per staff member, so guessing is not practical.

## Found and fixed in this phase

| Finding | Fix |
|---|---|
| No rate limiting anywhere: username challenges, quest creation, voucher checks and searches could be hammered. | Per-player and per-IP limits on every route, tighter on sensitive ones; SOS and health exempt. See `docs/operations.md`. |
| The public map spent 120 ms of blocking CPU per city-wide response, so a burst of requests could stall the whole API (a cheap denial of service). | Date formatters cached per time zone: 6 ms. |
| `req.ip` behind Render's proxy was the proxy, so IP limits would have lumped everyone together. | `trust proxy` set to one hop. |
| Quest creation answered with a profile error instead of "switched off" when on-chain quests were disabled. | The switched-off check runs first (503). |
| If a username becomes a required Dynamic field, new players' tokens lack `user:basic` and the API refuses them, so they could never claim a username. | The app sets the Dynamic username first when Dynamic reports it missing, then rotates the token. |

## Accepted risks (decide before mainnet)

- **Smart contracts are unaudited.** Testnet only until an external audit of everything in `packages/contracts`.
- **GPS can be spoofed.** Check-ins and finishes use the phone's reported location; the API rejects
  implausible accuracy, distance and speed, but a rooted phone can fake a plausible path. Prize size per
  tier is the real limit on the damage.
- **Username → wallet lookup** (`GET /v1/users/:username/wallet`) is open to any signed-in player so they
  can send by username. It links a username to an on-chain address. Restrict it to friends if that is
  not acceptable.
- **`/health/ready` is public.** It shows dependency status, latencies and short error messages, which
  helps outsiders time an attack slightly. Put it behind the monitor's IP or a token if that matters.
- **Rate-limit counters are per process.** Exact with one instance; multiply by the instance count otherwise.
- **The signer is a public web service** (free plan). It is protected by its token and policy; a private
  service would remove it from the internet entirely.
- **The Neon production password was shared in a chat.** Rotation is planned for mainnet.
- **The first admin is granted by hand in SQL**; after that, admins manage staff in the portal.

## Not reviewed here

- The Solidity contracts line by line (external audit).
- Dynamic's and Circle's own platforms.
- Mobile binary hardening (obfuscation, root detection), out of scope for a testnet build.
