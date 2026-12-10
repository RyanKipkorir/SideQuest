# SideQuest

Real-world adventure app on Arc. Players explore a map, join quests that send them to real places, check in on the spot and earn XP and USDC. Merchants sell food, water, stays and rentals to players along the way and get paid wallet to wallet.

**Testnet only.** Everything runs on Arc Testnet (chain 5042002, USDC is the native gas token with 18 decimals). Test USDC has no value.

## Layout

| Path | What it is |
| --- | --- |
| `apps/mobile` | Expo SDK 58 player app (Expo Router, NativeWind, Dynamic embedded wallet, Mapbox, viem). See its README. |
| `apps/merchant-web` | Next.js 16 landing page and merchant portal (staff admin later). Talks only to the API. |
| `apps/api` | NestJS API. **The only service that touches the database.** |
| `packages/shared` | Validation schemas, tier and level config, and the typed API client generated from the API's OpenAPI document. |
| `packages/db` | Numbered SQL migrations, seed data and the migration runner. |
| `packages/contracts` | ABIs, addresses and deploy blocks of the SideQuest contracts deployed on Arc Testnet by Arc Studio (unreviewed). |
| `apps/verifier-signer` | Remote EIP-712 signer for the verifier, backed by a Circle developer-controlled wallet. Never holds a key, never sends transactions. |
| `neon.ts` | Neon branch policy (`neon deploy` applies it). |

## Rules that never bend

One backend, one database: the apps never connect to Postgres. Money moves between wallets and contracts only: customer payments are held by the SideQuest vault contract and released to the merchant, and no server ever holds funds or a key that can move them. The server re-validates everything. No private keys in the apps or the database. Usernames are permanent. Anything not real yet carries a **SIMULATED** tag.

## Run it locally

Needs Node 22+ (24 recommended) and the Neon CLI (`npm i -g neon@latest`, then `neon login`).

```bash
npm install                 # all workspaces
neon checkout dev           # pin the dev branch and pull DATABASE_URL / DATABASE_URL_UNPOOLED into .env.local
cp apps/api/.env.example apps/api/.env
cp apps/merchant-web/.env.example apps/merchant-web/.env.local

npm run build               # shared → db → api → merchant-web
npm run db:migrate          # applies packages/db/migrations over the direct connection
npm run db:seed

npm run api                 # http://localhost:3000  (Swagger UI at /docs, health at /health)
npm run web                 # http://localhost:3001  (landing page, /merchant portal)
npm run mobile              # Metro for the Expo app (see apps/mobile/README.md)
```

On an Android phone over USB, forward the API port so `localhost:3000` in the app reaches this machine: `adb reverse tcp:3000 tcp:3000`.

### Tests

```bash
npm test -w @sidequest/shared   # level gating, tier rules, XP curve, season drop
npm test -w @sidequest/api      # integration tests: real API process against the Neon branch in .env.local
npm run typecheck               # every workspace
```

The API integration tests sign their own RS256 tokens and serve them from a local JWKS, which the API accepts only when `NODE_ENV=test`. They delete the rows they create.

### API contract

The API publishes an OpenAPI document; the typed client in `packages/shared` is generated from it. After changing an endpoint:

```bash
npm run openapi    # writes apps/api/openapi.json and packages/shared/src/api/schema.d.ts
```

CI fails if either file is out of date.

## Neon

Project `red-cloud-65874816`. Branches:

| Branch | Use |
| --- | --- |
| `production` | default branch (the brief's `main`). Migrated by hand with the *Migrate production* workflow. |
| `staging` | long-lived; migrated by CI on every push to `main`. |
| `dev` | long-lived; local development. |
| `pr-<number>` | created by CI per pull request from `dev`, expires after 7 days, deleted when the PR closes. |

The API uses the **pooled** `DATABASE_URL` with `pg` (node-postgres), the right driver for a long-running server. Migrations use the **direct** `DATABASE_URL_UNPOOLED`. Non-production branches scale to zero, so the API and the migrator retry their first connection.

Production scale-to-zero is still on: an always-on compute would use up the Free plan's compute hours and suspend the project. Flip `PRODUCTION_ALWAYS_ON` in `neon.ts` and run `neon deploy` once the project is on a paid plan.

CI needs one repository secret: `NEON_API_KEY` (create it in the Neon console; never commit it).

## Merchant portal and staff

- Merchants sign in at `http://localhost:3001/merchant` with a Dynamic email code. Add `http://localhost:3001` to the Dynamic dashboard's allowed origins first.
- Staff approve merchants at `http://localhost:3001/admin`. The first admin is granted by hand; after that, admins add staff on the admin page (Staff tab):

  ```sql
  INSERT INTO staff_users (user_id, role) SELECT id, 'admin' FROM users WHERE username = '<your username>';
  ```
- Listing prices are integers in the smallest unit: KES cents, or USDC in 6-decimal units (Arc's USDC ERC-20 interface, what the contracts move). Migration 0003's comment says 18 decimals; that comment is wrong but applied migrations are never edited.
- Smart contracts: see [packages/contracts/ARC_STUDIO_PROMPT.md](packages/contracts/ARC_STUDIO_PROMPT.md). Platform fee: 0.3% of merchant transactions. Customer payments are held by the SideQuest `PaymentVault` contract and then released to the merchant, with a soulbound receipt NFT (`@username`, encrypted transaction id).

### Business accounts, fees and plans

- **Business account (LIVE).** In *Business & wallet* the owner creates a Dynamic business account for the shop (found again by its `externalRef` = our merchant id, so retries never make a second one). Its own EVM wallet signs the API's challenge and becomes the payout wallet. Business accounts must be enabled for the Dynamic environment; if not, the owner can use their personal wallet instead.
- **Registration fee (LIVE, Arc Testnet).** 1 USDC, once. In *Fees & plan* the owner sees amount, sender, treasury and network, confirms, and the portal sends a USDC (ERC-20) transfer from the payout wallet. The API checks the transfer on Arc (successful, USDC contract, to the treasury, from the payout wallet or the member's wallet, enough, never used before) before recording it. Staff cannot approve a merchant until it is paid.
- **Plans.** Starter (0–99 payments a month) free, Bronze (100–999) 1 USDC, Silver (1,000–10,000) 10 USDC, Gold (over 10,000) 100 USDC a month, priced from last month's count. Invoices are issued for each finished month; free months close as paid. An invoice unpaid 14 days after issue hides the business from the map. Payments are counted from `merchant_transactions`, which the Phase 3 indexer fills, so every business is on Starter until then.
- **Environment variables (API):**
  - `SIDEQUEST_TREASURY_ADDRESS`: where fees go. Use the Treasury contract or a multisig you control; the API never holds its key. Unset: fee payment is switched off.
  - `RECEIPT_REF_KEY`: 64 hex characters (32 bytes), encrypts transaction ids in receipt NFTs (Phase 3). Generate one with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` and keep it in a secret manager.

## Mobile: AR lens, Health Connect, experience level

These need a **new EAS build** (native code: `@reactvision/react-viro` 3.4, `react-native-health-connect` 5.x, min SDK 26). Older dev builds keep working: the AR lens shows a list and steps stay on the pedometer.

- **AR lens** (camera button next to the Explore search bar). Nearby businesses (LIVE), quests (SIMULATED) and your own tags float where they are, placed by GPS and compass. "Tag this spot" saves a business suggestion, quest idea or meet-up point (SIMULATED: on this phone only). Friends who share their live location with you show up too (LIVE). Viro runs with `provider: "none"` (no ReactVision cloud anchors, no key) and telemetry off.
- **Health Connect** (Android). "Count steps all day with Health Connect" asks to read steps only. Its all-day total (including steps taken while SideQuest is closed) is used when higher than the live count, with the same GPS vehicle correction, and saved with source `health_connect`. Google Play needs a Health Connect declaration in the Play Console before release.
- **Experience level** (Me tab). `judgeExperience` in `packages/shared/src/experience.ts` scores walking (capped per day, discounted when not GPS-backed, nothing for suspicious days), verified quests by tier, created quests once 3+ players finish, check-ins, business visits (3 per business), streaks, and takes XP away for upheld reports. Walking and streak use your saved steps; the rest is demo activity (SIMULATED) until quests go live.

## Age, live location, orders and bookings

- **Age.** Onboarding asks for a birth date (set once; corrections go through support). Only the player sees their age. `packages/shared/src/age.ts` picks quests: under 13 cannot sign up; under 18 never see quests with an entry fee or USDC prize, Epic, overnight, late-night (after 21:00) or public meetup quests; a quest's own minimum age always wins; 60+ see everything, easy ones first, with an intensity note on hard ones. These are defaults, not legal advice: review before launch.
- **Live location.** Friends screen → "Share live location": all friends or chosen ones, for 15 min, 1 h, 4 h or 8 h, stoppable any time. Sent only while the app is open (foreground location). The server keeps the latest position only and deletes it when the last share ends. Friends see you on the Explore map and in the AR lens.
- **Orders and bookings (Phase 3).** Explore → a business → Order (food, water) or Book (stays, rentals). The API locks a quote for 10 minutes; KES prices convert at a live USD/KES rate (open.er-api.com, cached 10 min, behind a `RateProvider` interface). The player confirms the exact USDC amount before paying. Merchants work the Inbox in the portal (live over server-sent events, polling fallback): accept, decline (full refund), ready, checked in, completed (bookings take a damage claim up to the listing's cap). Per-listing cancellation terms default to free until 24 h before, then 50 % back; damage cap 50 % of the deposit. In-app notifications for both sides; push and SMS senders read the outbox (not built yet).
- **Contracts (Arc Testnet, UNREVIEWED).** The Arc Studio contracts are deployed; ABIs, addresses and deploy blocks are in `packages/contracts`. Money is the USDC ERC-20 (6 decimals); every payment is approve-exactly-then-call; all payouts are pull-based (`claimable` + `claim()` on the vault and the escrow, shown as "Withdraw" in the app and the portal). `GET /v1/chain/config` tells the app and portal the addresses, the live fee and whether `Authority.paused()` is on (a banner shows; refunds and withdrawals stay open).
- **Purchases (PaymentVault).** The API signs a `PayQuote` with the live `Authority.feeBps()`; the merchant address only appears as `keccak256(merchant, salt)`. The merchant completes the order, then "Release payment" in the inbox fetches a verifier `ReleaseAttestation` (with `@username`, the business ref and the payment tx encrypted with `RECEIPT_REF_KEY`) and submits it from the payout wallet. A decline lets the customer ("Claim refund") or the business submit a `RefundAttestation`. Anyone can release after the auto-release time (24 h).
- **Bookings (DepositEscrow).** `BookingTerms` carry the listing's cancellation policy. Accept, decline and complete (with a damage claim up to the cap) are escrow calls from the payout wallet; the customer cancels from the app; check-in stays off-chain. The indexer applies `BookingAccepted / Declined / Cancelled / Completed / Reclaimed`.
- **Indexer.** `apps/api/src/payments/indexer.ts` reads every vault and escrow event from the deploy block in 2,000-block ranges with a cursor in Postgres; each log is applied once (`order_payments` / `chain_events`, unique on tx + log index). The chain is the source of truth for releases and refunds.
- **Verifier signer.** `apps/verifier-signer` signs EIP-712 messages with a **Circle developer-controlled wallet** (the key never exists in SideQuest), after checking each request against a strict policy (known type, exact fields, the right contract and chain, at most 30 minutes' lifetime, sane amounts) and that the signature recovers to the verifier. The API also checks the signature against `Authority.verifier()` and refuses with "not switched on" until the verifier is rotated (`npm run rotate-verifier -w @sidequest/verifier-signer`: propose, wait 1 h, activate, from the Circle admin wallet).
- **Fees (MerchantBilling).** With `MERCHANT_BILLING_ADDRESS` set, the portal pays the registration fee with `payRegistration(merchantRef)` and plan invoices with an API-signed `InvoicePermit` + `payInvoice`; the API checks the `RegistrationPaid` / `InvoicePaid` event before recording it.
- **SIMULATED mode.** Without the contract addresses, `AUTHORITY_ADDRESS` and `VERIFIER_SIGNER_URL`, orders run simulated: the app says "simulated", nothing is sent and no funds move. Refused in production unless `ALLOW_SIMULATED_PAYMENTS=true`.
- Env vars (API): `AUTHORITY_ADDRESS`, `PAYMENT_VAULT_ADDRESS`, `DEPOSIT_ESCROW_ADDRESS`, `MERCHANT_BILLING_ADDRESS`, `PAYMENT_RECEIPT_ADDRESS`, `VERIFIER_SIGNER_URL` + `VERIFIER_SIGNER_TOKEN`, `RECEIPT_REF_KEY`, `PAYMENTS_START_BLOCK` (only for a non-default deployment), `PAYMENT_CONFIRMATIONS` (1), `PAYMENT_AUTO_RELEASE_HOURS` (24), `BOOKING_MERCHANT_GRACE_HOURS` (72), `ATTESTATION_MINUTES` (15), `KES_RATE_URL`, `KES_PER_USD_FIXED` (tests and demos only), `INDEXER_ENABLED`. Signer: see `apps/verifier-signer/.env.example`.
- Not built yet: a keeper for `release` after auto-release, `sweepFees`, and quest `finalize`; quests on chain (QuestRegistry / QuestVault / CompletionAttestor); receipt NFT display; push and SMS.

## Build phases

Work follows the build brief's phases. Status:

- [x] **Phase 0, foundation.** Monorepo, Neon branches, migration runner, shared package, OpenAPI client generation, CI, API health check, Dynamic token verification, mobile app calling the API.
- [x] **Phase 1, identity and social.** Usernames claimed by wallet signature (permanent, reserved names), player search and profiles, friend requests, friend QR codes and `sidequest://u/<name>` links, mobile profile from the API.
- [x] **Phase 2, merchants and map.** Merchant sign-up (Dynamic email) in the web portal, payout wallet verified by signature (changes wait 24 h), locations with hours and listings, staff approval at `/admin`, public map endpoint (bbox, type and open-now filters, ETag, 60 s cache), Explore on real merchants. Daily step totals stored server-side with a GPS-checked trust verdict.
  - Not yet: email/SMS confirmation of a payout-wallet change, a click-to-pin map picker (lat/lng + "use my location" + map preview today), photo uploads, inviting managers/staff, listing options and availability (Phase 3).
- [x] **Phase 2.5, business accounts and billing.** Dynamic business accounts with their own payout wallet, the 1 USDC registration fee verified on Arc, monthly plans and invoices, encrypted receipt references, AR lens, Health Connect steps, experience judge.
- [~] **Phase 3, payments.** Done: orders and bookings in both apps, KES→USDC quotes, idempotent create, cancellation and damage rules, merchant inbox with live updates, chain indexer with cursor and confirmations, payment verification for every section 9 case, in-app notifications, simulated payments while no contract is deployed.
  - Done since: contracts deployed (Arc Studio), real ABIs wired in, live fee and pause, Circle-backed verifier signer with a signing policy, release/refund attestations, booking actions from the payout wallet, every vault and escrow event indexed, withdraw buttons, fees through MerchantBilling.
  - Not yet: rotating `Authority.verifier()` to the Circle signer (needs the admin wallet, 1 h delay), a keeper (auto-release, `sweepFees`), receipt NFT display and `ReceiptMinted` indexing, push and SMS, listing availability calendar. "Done" needs one full purchase and one booking on Arc Testnet after the rotation.
- [~] **Phase 4, quests.** LIVE on Arc Testnet: prize quests with QuestRegistry / QuestVault / CompletionAttestor. The API signs CreatePermit, JoinPermit and CompletionAttestation (remote Circle verifier, verifier activated 2026-12-09); the player's wallet sends every transaction after confirming the amount. First-to-finish, equal-split and ranked payouts; finish is checked by GPS against the pinned finish point; 18+ for money quests. An indexer (apps/api/src/quests) follows QuestCreated, PlayerJoined, CompletionAttested, WinnerEntitled, QuestFinalized and QuestFrozen. Anyone can settle from the app after the settle window (no keeper key). Not yet: Epic milestone quests (need moderator review), disputes UI, multi-checkpoint routes on chain. The older in-app quests stay SIMULATED.
- [x] **Safety.** Emergency contacts (1 phone contact, 1 SideQuest friend), SOS sends an Expo push + in-app alert with location to the friend (`POST /v1/sos`), call/SMS the contact in one tap. Android push needs FCM credentials on the EAS project.
- **Deploy.** `render.yaml` describes the API and the verifier signer on Render; secrets are entered in the Render Dashboard.
- [x] Phase 5, merchants and quests together (LIVE on Arc Testnet; unaudited contracts).
  - **Sponsored quests:** an approved business's owner creates a prize quest in the portal (Sponsor quests). Staff approve or reject it with a reason (admin page, Sponsored quests tab) before a permit can be signed. The owner then publishes it from the business payout wallet after confirming the exact USDC total; that wallet is creator and sponsor, so unwon prize and the deposit return to it. Labelled Sponsored in the app. This follows the brief's default for an open decision (approved merchant, labelled, reviewed by staff, exempt from player levels) until it is decided otherwise.
  - **Merchant checkpoints:** up to 10 of the business's own locations, visited in order before the finish. Check-ins are GPS-checked by the API (accuracy, radius, travel speed); off-chain, nothing moves.
  - **Vouchers:** optional reward for finishers (goods or discounts, not money), issued when the finish is attested on Arc, capped to the first N if set, with an expiry. Players show a QR in Me → Vouchers; staff of the business check and redeem it once in the portal (Vouchers), which shows its worth.
  - **Deploy note:** migration `0009_sponsors_checkpoints_vouchers` must be applied to production (manual step) before this API version serves traffic.
- [x] Phase 6, hardening (testnet). Rate limits on every route (SOS and health exempt), request logs and metrics, `/health/ready` (database, Arc, signer), staff tools in the portal admin page (players: find, suspend, reinstate; staff: grant, remove; audit log viewer; health), a map load test that found and fixed a 120 ms per-request CPU cost, and an internal security review. See [docs/operations.md](docs/operations.md) and [docs/security-review.md](docs/security-review.md).
  - **Still yours before mainnet:** the Neon point-in-time restore drill (steps in docs/operations.md), alerting in Render and an uptime monitor, an **external smart contract audit**, and the open decisions in the brief's section 13.
  - **Deploy note:** migration `0010_audit_indexes` (indexes only) should be applied to production; the API works without it.
