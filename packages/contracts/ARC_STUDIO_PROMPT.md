# Prompt for Arc Studio AI: SideQuest smart contracts

Copy everything below the line into Arc Studio. It describes the complete on-chain system end to end.
Amounts marked **[OPEN]** are product decisions not made yet; keep them as constructor or config values.

---

## Who you are building for

SideQuest is a real-world adventure app on **Arc Testnet** (chain ID **5042002**). Players do quests
(walk to checkpoints, finish challenges) for USDC prizes, and buy food, water, stays and equipment rentals
from local merchants (mostly small shops in Kenya). A NestJS backend (the "API") is the only off-chain
writer; it verifies quest check-ins and signs short permits and attestations. A chain indexer reads your
events. Players use Dynamic embedded wallets (EOAs) or external wallets. Each merchant has a **Dynamic
business account** that owns the business's own wallet (an MPC wallet that signs like an EOA); that
wallet is the merchant's verified payout wallet. Players are known to merchants only by their SideQuest
**@username**, never by wallet address.

Build a **Foundry** project with Solidity `^0.8.24` and **OpenZeppelin Contracts 5.x**. Testnet only until an
independent security audit.

## Arc facts you must respect

- USDC is the native gas token. Use **only the USDC ERC-20 interface at
  `0x3600000000000000000000000000000000000000`**, which has **6 decimals**. The native balance is the same
  money counted with 18 decimals: never mix `msg.value` with ERC-20 amounts. No contract function is `payable`.
- Do not assume EIP-2612 `permit` on USDC. Support plain `approve` + `transferFrom`, and optionally
  Uniswap **Permit2** at `0x000000000022D473030F116dDEE9F6B43aC78BA3` (deployed on Arc).
- USDC transfers to or from a blocklisted address revert. Transfers to `address(0)` revert. Therefore
  every payout is **pull-based**, so one blocked wallet can never block anyone else.
- Finality is deterministic and instant (no reorgs). Still make every event self-describing so the
  indexer can process each event exactly once.
- `PREVRANDAO` returns 0: never use on-chain randomness.

## Roles (shared by all contracts)

Use OpenZeppelin `AccessManager` (or `AccessControl` plus a `TimelockController`):

| Role | Holder | Can do |
|---|---|---|
| `ADMIN` | Multisig behind a **48-hour timelock** | Change fees and caps, rotate the verifier, set the treasury, unpause. Every admin change waits for the delay. |
| `VERIFIER` | The API's server key (in a secret manager) | Sign quest creation permits, join permits and completion attestations. **Nothing else**: it cannot move funds. |
| `MODERATOR` | Staff multisig or staff wallets | Freeze quests, resolve disputes, approve Epic quests. |
| `PAUSER` | Hot staff wallet | Pause new quests, joins, attestations and payments instantly. Unpausing needs `ADMIN`. Claims and refunds of already-final money stay open while paused. |

Rotating the verifier key is a two-step, delayed action: propose a new key, then activate it after the timelock.

## Fee model

- **Platform fee: 0.3% (30 basis points) of every merchant transaction**, meaning payments through
  `PaymentVault` and amounts released to merchants from `DepositEscrow`. It goes to `Treasury` (the
  developers' revenue). Store it as `feeBps = 30`, hard-capped at `MAX_FEE_BPS = 100` (1%). Changes are
  ADMIN-only behind the timelock, and each change emits an event.
- Fee arithmetic: `fee = amount * feeBps / 10_000`, rounded down. The merchant receives `amount - fee`.
  Payer, merchant and treasury amounts must always add up exactly to `amount`. Fuzz-test this.
- An order or booking records the `feeBps` in force when it was created. A later fee change never
  touches existing orders.
- **Merchant registration fee: 1 USDC (1_000_000 units), once per merchant**, paid before staff can
  approve the business.
- **Monthly merchant plans**, priced by the number of customer payments the merchant had last month:

  | Plan | Payments last month | Fee per month |
  |---|---|---|
  | Starter | 0–99 | free |
  | Bronze | 100–999 | 1 USDC |
  | Silver | 1,000–10,000 | 10 USDC |
  | Gold | over 10,000 | 100 USDC |

  The API counts payments (from `PaymentHeld` events, minus refunds) and issues an invoice for each finished
  month. Nothing is ever pulled from a merchant automatically: the merchant pays each invoice
  themselves (see `MerchantBilling`). Unpaid after 14 days, the API hides the business from the map. Plan
  prices live in the API; the contract only checks the amount the verifier signed for that invoice.
- Quest money is not a merchant transaction. Quests pay the platform only through the per-tier
  **creation fee** **[OPEN amounts]**, which also goes to `Treasury`. No 0.3% is taken from prizes.

## Contract 1: `Treasury`

Receives platform fees, merchant registration and plan fees, quest creation fees and slashed deposits.
It never holds customer payments (those sit in `PaymentVault`, which is accounted separately). Only
`ADMIN` (through the timelock) can withdraw. Emits `FeeReceived(source, ref, amount)` and
`Withdrawn(to, amount)`.

## Contract 1b: `MerchantBilling` (registration and monthly plan fees)

```
payRegistration(bytes32 merchantRef)
payInvoice(InvoicePermit permit, bytes verifierSig)
```

- `payRegistration`: pulls exactly `registrationFee` (1 USDC, ADMIN-settable behind the timelock, hard cap
  10 USDC) from `msg.sender` to `Treasury`. Each `merchantRef` can pay once (`mapping(bytes32 => bool)`).
  Event: `RegistrationPaid(bytes32 indexed merchantRef, address indexed payer, uint256 amount)`.
- `payInvoice`: EIP-712 `InvoicePermit {merchantRef, invoiceRef, month, tier, amount, payer, deadline}` signed by
  `VERIFIER` (so the merchant cannot underpay, and nobody can pay a fake invoice). `msg.sender == payer`.
  Each `invoiceRef` is paid once. Pulls `amount` to `Treasury`.
  Event: `InvoicePaid(bytes32 indexed merchantRef, bytes32 indexed invoiceRef, uint8 tier, uint256 amount)`.
- Both only ever pull from the caller, after the merchant confirmed the amount in the portal. No function
  can charge a merchant who did not sign the transaction.
- Today the API accepts a plain USDC transfer to the treasury and checks it on chain; once this contract is
  deployed, the portal calls it instead and the indexer reads these events.

## Contract 2: `PaymentVault` (food, water and other instant purchases)

Customer money is **held by SideQuest first and released to the merchant afterwards**, never sent
straight from customer to merchant. This lets SideQuest refund a failed order, and it keeps the two
sides' wallets apart: the customer pays the vault (never sees the merchant's payout address) and the
merchant is paid by the vault (never sees the customer's address).

```
pay(PayQuote quote, bytes verifierSig)
payWithPermit2(PayQuote quote, bytes verifierSig, PermitTransferFrom permit, bytes permitSig)   // optional
release(bytes32 paymentId, address merchant, bytes32 salt)          // anyone, after autoReleaseAt
releaseWithAttestation(ReleaseAttestation a, bytes verifierSig)      // early release when the order is done
refund(RefundAttestation a, bytes verifierSig)                       // declined, failed or disputed order
claim()                                                              // pull: merchants and refunded customers
```

- `PayQuote {orderRef, payer, amount, merchantCommitment, feeBps, autoReleaseAt, expiresAt, nonce}` is signed by
  `VERIFIER` when the API locks the price (10 minutes). `merchantCommitment = keccak256(abi.encode(merchant, salt))`:
  the merchant's address is **not stored or emitted in clear**, so the payment record does not link payer
  and merchant. `msg.sender == payer`, the quote is unexpired and unused, `amount > 0`.
- `pay` pulls `amount` from the payer into the vault and records
  `Payment {payer, amount, merchantCommitment, feeBps, autoReleaseAt, status = Held}` under
  `paymentId = keccak256(orderRef)`. Event: `PaymentHeld(bytes32 indexed paymentId, address indexed payer, uint256 amount)`.
  An `orderRef` can be paid once.
- **Release** credits the merchant `amount - fee` (pull) and sends `fee` to `Treasury`, after checking
  `keccak256(abi.encode(merchant, salt)) == merchantCommitment`. The verifier cannot redirect money: it can only
  release to the merchant the payer committed to. Two ways:
  - `releaseWithAttestation`: `ReleaseAttestation {paymentId, merchant, salt, nonce}` signed by `VERIFIER` after the
    merchant marks the order handed over (and the customer did not dispute).
  - `release`: anyone (normally the merchant, who gets `salt` from the API) after `autoReleaseAt`
    (for example 24 hours), so money is never stuck if the API is down.
- **Refund**: `RefundAttestation {paymentId, reason, nonce}` signed by `VERIFIER` (merchant declined, item
  unavailable, or a moderator upheld a dispute) while `status == Held`: the whole `amount` is credited to the
  payer (no fee). After release, refunds are off-chain between merchant and customer.
- Releases may be batched per merchant (`releaseBatch`) so the merchant's incoming transfers do not line up
  one-to-one with customer payments.
- Events: `PaymentHeld`, `PaymentReleased(bytes32 indexed paymentId, address indexed merchant, uint256 net, uint256 fee)`,
  `PaymentRefunded(bytes32 indexed paymentId, uint256 amount)`, `Claimed(account, amount)`.
- `whenNotPaused` on `pay` only. Release, refund and claim stay open while paused.
- Invariant: vault USDC balance == sum of `Held` amounts + sum of unclaimed credits.
- Honest limit: Arc is a public chain. This design keeps payer and merchant addresses out of each other's
  view and out of the receipt, but timing and amounts can still be correlated by a determined observer.
  Do not describe it as confidential payments.

## Contract 2b: `PaymentReceipt` (receipt NFT, minted on release)

A **soulbound ERC-721** (`transferFrom`, `safeTransferFrom`, `approve`, `setApprovalForAll` revert) minted by
`PaymentVault` to the **merchant's payout wallet** each time a payment is released (and, if
`mintPayerCopy` is on **[OPEN]**, a second copy to the payer).

- On-chain data per token: `paymentId`, `merchantRef` (SideQuest merchant id, not an address),
  `payerUsername` (string, max 32 bytes, from the `ReleaseAttestation`; never the payer's address),
  `amount`, `fee`, `releasedAt`, and `encryptedRef`.
- `encryptedRef` (bytes, max 64): the payment's transaction id, encrypted by the API
  (AES-256-GCM, a random IV, bound to `chainId:receiptContract:tokenId`). The contract stores it as opaque
  bytes and never decrypts it. Only SideQuest (support and disputes) and, through the API, the receipt's
  owner can open it, so the receipt cannot be used to look up the other side's wallet or balance.
- `tokenURI` returns on-chain JSON with `@username`, merchant ref, amount (6 decimals), date and an "encrypted
  reference" field. No wallet addresses.
- Only `PaymentVault` can mint. Event: `ReceiptMinted(uint256 indexed tokenId, bytes32 indexed paymentId, address indexed to)`.

## Contract 3: `DepositEscrow` (stays and equipment rentals)

Holds the booking payment and the refundable deposit until the stay ends or the item is returned.
Deadlines release money without anyone's approval.

```
struct Booking {
  address customer; address merchant;
  uint128 payment;          // price of the stay or rental
  uint128 deposit;          // refundable security deposit
  uint64  startsAt;         // check-in or pick-up
  uint64  endsAt;           // check-out or return due
  uint64  freeCancelUntil;  // full refund before this
  uint16  lateCancelRefundBps; // refund share of `payment` after freeCancelUntil, before startsAt
  uint16  damageCapBps;     // max share of `deposit` the merchant may claim
  uint64  merchantDeadline; // endsAt + grace: after this, the customer can reclaim everything
  uint16  feeBps;           // fee locked at creation
  Status  status;           // Funded, Accepted, Declined, Cancelled, Completed, Reclaimed
}
```

Functions:

- `book(BookingTerms terms, bytes verifierSig)`: the customer funds `payment + deposit`. The terms
  come from the API's quote, signed by `VERIFIER` (EIP-712, see below); `msg.sender == terms.customer`,
  `block.timestamp <= terms.expiresAt`, and a `bookingRef` can be booked once. Store a hash of the terms.
  Emits `BookingFunded(bytes32 indexed bookingRef, address indexed customer, uint256 payment, uint256 deposit)`.
  `BookingTerms {bookingRef, customer, merchant, payment (uint128), deposit (uint128), startsAt, endsAt,
  freeCancelUntil, lateCancelRefundBps, damageCapBps, merchantDeadline, feeBps, expiresAt}`.
- `accept(bookingRef)` and `decline(bookingRef)` (merchant). A decline makes `payment + deposit`
  claimable by the customer.
- `cancel(bookingRef)` (customer, before `startsAt`): before `freeCancelUntil` a full refund; after it,
  refund `payment * lateCancelRefundBps / 10_000` plus the full deposit. The kept part goes to the
  merchant, minus the fee.
- `complete(bookingRef, uint256 damageClaim)` (merchant, after `startsAt`): `damageClaim <= deposit * damageCapBps / 10_000`.
  The merchant is credited `payment + damageClaim - fee`, the treasury the fee, and the customer
  `deposit - damageClaim`.
- `reclaim(bookingRef)` (customer, after `merchantDeadline`, if never completed): a full refund of
  `payment + deposit`.
- `claim(address token?)`: **pull payments**. Every outcome credits `claimable[account]`, and accounts
  withdraw their own. A blocklisted wallet's credit just stays there.
- Cancellation policy amounts per listing type are **[OPEN]**. They are inputs from the API, validated
  against sane bounds (`bps <= 10_000`, `endsAt > startsAt`, etc.).
- Invariant: the contract's USDC balance equals the sum of open bookings plus the sum of unclaimed credits.

## Quest system (contracts 4–8)

Separate contracts with separate roles. The registry stores rules, the vault holds money, and the
attestor holds proofs.

### Tiers (API config, mirrored on-chain as caps only)

Spark, Trailblaze, Pursuit, Odyssey, Epic. Level gates live in the API and arrive through signed permits.
On-chain, per tier: `maxPrizePool`, `maxWinners`, `largePayoutThreshold`. Per-tier creation fee, deposit
and minimum prize are **[OPEN]**; each tier's fee and deposit is roughly 2–3 times the previous tier's.

### Contract 4: `QuestRegistry`

Stores quest metadata and lifecycle:

`tier, creator, sponsor (optional merchant), detailsHash, payoutModel, maxWinners, rankSplitBps[], joinOpensAt, endsAt, settleWindow, minLevel (informational), entryFee, status`.

- `createQuest(CreatePermit permit, bytes verifierSig)`. The EIP-712 `CreatePermit` holds
  `{creator, tier, detailsHash, payoutModel, maxWinners, rankSplitBps hash, entryFee, prizePool, deposit, creationFee, joinOpensAt, endsAt, settleWindow, sponsor, nonce, deadline}`.
  It is signed by `VERIFIER`, is short-lived, and each nonce works once. **Creation without a valid permit is
  impossible.** `msg.sender` must equal `permit.creator` (or `permit.sponsor`).
  It pulls `creationFee → Treasury`, and `prizePool + deposit → QuestVault`.
  Event: `QuestCreated(questId, creator, tier, detailsHash, prizePool, maxWinners, endsAt, ...)`. The
  indexer publishes the quest using these on-chain values.
- Epic quests start as `PendingReview`. A `MODERATOR` calls `approveEpic(questId)` before joins open.
- `cancel(questId)`: creator only, and only while **zero players have joined**. Refunds prize and deposit;
  the creation fee is not refunded. Cancelling after anyone joins reverts.

### Contract 5: `QuestVault`

Holds all quest money with **per-quest accounting** (`prizePool`, `entryFees`, `deposit`, `reserved`,
`paidOut`). It only moves funds on instructions from the registry, the attestor and moderation, and it
credits **pull** balances.

- `join(questId, JoinPermit permit, bytes verifierSig)` (player). The EIP-712 `JoinPermit` holds
  `{player, questId, nonce, deadline}` and proves the API checked level, block lists, friends-only rules
  and capacity. The entry fee is pulled into this quest's prize pool. A player joins a quest only once.
- **Per-quest payout cap**: total paid out can never exceed the quest's funded total. This is enforced in
  every path.
- **Large payout hold**: a single claim above the tier's `largePayoutThreshold` unlocks only after
  `holdPeriod` (for example 24 hours), so a compromised verifier can be caught and paused before money leaves.
- **Dispute reserve**: `reserveBps` of the prize (for example 5%) is held until the dispute window closes.

### Contract 6: `CompletionAttestor`

- `attest(CompletionAttestation a, bytes verifierSig)`. The EIP-712 attestation holds
  `{questId, player, finishedAt, rank, nonce}`. It can be **submitted by anyone** (usually the player),
  but it is valid only with the verifier's signature.
- **Exactly one attestation per player per quest**; nonce and deadline give replay protection. Only
  players who joined can be attested, and only between `joinOpensAt` and `endsAt`.
- Event: `CompletionAttested(questId, player, rank, finishedAt)`.

### Contract 7: `QuestModeration`

- `freeze(questId, reason)` (MODERATOR): stops joins and attestations; entry fees become refundable to
  each player (pull); the creator's **deposit is slashed** to `Treasury`; the prize pool returns to its
  funder (creator or sponsor) after any ruling.
- `openDispute(questId)`: a player who says they finished but was not attested can open one during the
  settle window.
- `resolveDispute(questId, player, approved)` (MODERATOR): if approved, the player is paid from the
  dispute reserve.
- `pause()` and `unpause()` are wired to `PAUSER` and `ADMIN`.

### Contract 8: `CompletionReceipt` (optional)

A non-transferable ERC-721 (soulbound: `transfer`, `approve` and `setApprovalForAll` revert), minted on
attestation. It also goes to late finishers on a full quest, who get a receipt but no prize.

### Payout models (chosen at creation)

1. **EqualShare**: up to `maxWinners` finishers split the prize equally at settlement.
2. **FirstN**: the first `maxWinners` attested finishers each get `prize / maxWinners` the moment they are attested.
3. **Ranked**: `rankSplitBps[]` (sum = 10 000) applied by attested rank.
4. **EpicMilestones** **[OPEN, keep pluggable]**: shared progress with milestone payouts. If the target
   is not reached, either refund pro rata or pay the milestones reached, as fixed at creation.

Rounding dust always returns to the funder. It never gets stuck and is never paid twice.

### Settlement

`finalize(questId)` can be called by **anyone** after `endsAt + settleWindow`. It fixes each winner's
claimable share, returns the unpaid remainder and the deposit to the creator or sponsor (deposit only if
not slashed), and releases the dispute reserve that was not used. Everyone then withdraws with `claim()`.

## The twelve quest outcomes: each one needs a Foundry test

1. A player finishes and spots remain: their share becomes claimable.
2. The quest is full: late finishers get a receipt (and XP off-chain) but no prize.
3. Nobody finishes: the creator reclaims the pool after the settle window, and the deposit is returned.
4. Some finish: winners are paid and the remainder returns to the creator.
5. The creator cancels before anyone joins: refund minus the creation fee. Cancelling after a join reverts.
6. The creator disappears: anyone can `finalize` after the deadline.
7. A fake or reported quest: a moderator freezes it, entry fees are refunded, the deposit is slashed.
8. A winner's wallet cannot receive funds (blocklisted, or a contract that reverts): their winnings stay claimable and nobody else is blocked.
9. The verifier key is compromised: pause works, key rotation is delayed, per-quest caps hold, large payouts are held.
10. A player says they finished but was not attested: within the dispute window a moderator pays them from the reserve.
11. Merchant-sponsored funding: the same refund rules as a creator's (`sponsor` funds and receives the refunds).
12. An Epic target is not reached: refund pro rata, or pay the milestones reached, as set at creation.

Also test:

- **Merchant payments (PaymentVault)**: duplicate order reference, expired or replayed quote, zero amount,
  fee rounding across sizes from 1 unit to 10^12, release to a wrong merchant/salt reverts, early release
  needs the verifier, auto-release after `autoReleaseAt` by anyone, refund only while held, no fee on
  refunds, a blocklisted merchant wallet does not block other releases (pull), and a fee change does not
  affect payments already held.
- **Receipts**: minted once per release, to the payout wallet, soulbound (all transfers revert), no
  address in `tokenURI`, `encryptedRef` stored byte for byte.
- **Billing**: registration paid once per merchant, invoice permit replay and expiry, underpayment impossible,
  only the caller is ever charged.
- **Escrow**: every cancel and complete path, the damage cap, and reclaim after the merchant deadline.
- **Fuzz** all payout arithmetic.
- **Invariants**: (a) each contract's USDC balance equals its internal accounting; (b) `PaymentVault`
  balance equals held payments plus unclaimed credits; (c) money out of a quest never exceeds money in;
  (d) for every released payment, merchant net + fee == amount.
- EIP-712 signature checks: wrong signer, expired, replayed nonce, wrong chain ID, wrong contract.

## EIP-712 domains and exact signatures (the API and app already use these)

- PaymentVault: domain `{name: "SideQuest PaymentVault", version: "1", chainId: 5042002, verifyingContract}`,
  type `PayQuote(bytes32 orderRef,address payer,uint256 amount,bytes32 merchantCommitment,uint16 feeBps,uint64 autoReleaseAt,uint64 expiresAt,uint256 nonce)`.
  `pay((bytes32,address,uint256,bytes32,uint16,uint64,uint64,uint256) quote, bytes verifierSig)`; the payer first
  `approve`s the vault for exactly `amount` on the USDC ERC-20. `paymentId = keccak256(abi.encode(orderRef))` is emitted
  in `PaymentHeld(bytes32 indexed paymentId, address indexed payer, uint256 amount)`. `nonce` equals `uint256(paymentId)`.
- DepositEscrow: domain `{name: "SideQuest DepositEscrow", version: "1", chainId: 5042002, verifyingContract}`,
  type `BookingTerms(bytes32 bookingRef,address customer,address merchant,uint128 payment,uint128 deposit,uint64 startsAt,uint64 endsAt,uint64 freeCancelUntil,uint16 lateCancelRefundBps,uint16 damageCapBps,uint64 merchantDeadline,uint16 feeBps,uint64 expiresAt)`.
- `merchantCommitment = keccak256(abi.encode(address merchant, bytes32 salt))`.
- The verifier key lives in a remote signer (KMS/HSM). The API never holds it; it only asks the signer to sign
  these typed messages. The verifier can attest but never choose where money goes.

## Events the indexer needs (stable signatures, indexed refs)

`RegistrationPaid`, `InvoicePaid`, `PaymentHeld`, `PaymentReleased`, `PaymentRefunded`, `ReceiptMinted`, `BookingFunded`, `BookingAccepted`, `BookingDeclined`, `BookingCancelled`, `BookingCompleted`,
`BookingReclaimed`, `QuestCreated`, `QuestApproved`, `QuestCancelled`, `PlayerJoined`,
`CompletionAttested`, `QuestFrozen`, `DisputeOpened`, `DisputeResolved`, `QuestFinalized`,
`Claimed(account, amount)`, `FeeBpsChanged`, `VerifierRotationProposed`, `VerifierRotated`, `Paused`, `Unpaused`.
Every money event includes the exact amounts and the reference (`paymentId`, `bookingRef`, `invoiceRef` or `questId`).

## Deliverables

1. A Foundry project in `packages/contracts`: `src/`, `test/`, `script/Deploy.s.sol` (Arc Testnet,
   chain 5042002, USDC at `0x3600…0000`), and NatSpec on every external function.
2. ABIs exported as JSON to `packages/contracts/abi/` for the TypeScript apps (viem).
3. A README covering roles, the deploy order, which addresses must be multisigs, how to rotate the verifier,
   and a table mapping each of the twelve outcomes to its test.
4. Gas notes for `pay`, `release`, `join` and `attest`, the hot paths.

Keep contracts small and single-purpose. No upgradeable proxies on testnet unless needed. If you add them,
the upgrade admin is the timelocked multisig. No admin function can take user funds that belong to an open
quest, booking or claim.
