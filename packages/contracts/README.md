# @sidequest/contracts

The SideQuest contracts are **deployed on Arc Testnet (chain 5042002)** by Arc Studio from
[ARC_STUDIO_PROMPT.md](ARC_STUDIO_PROMPT.md). **UNREVIEWED testnet code**: no security review, no quest tests,
no fork integration tests yet. The Solidity source stays in the Arc Studio project; this package holds what the
apps need:

- `abi/*.json`: the deployed ABIs (copied from the Arc Studio export, `contracts/abi/`).
- `deployments.json`: addresses, deploy transactions and deploy blocks (the indexer starts there, never at 0).
- `scripts/gen-abi.mjs` (`npm run gen:abi -w @sidequest/contracts`): writes `packages/shared/src/contracts.ts`
  (typed `as const` ABIs and `ARC_TESTNET_DEPLOYMENT`). EIP-712 types live in `packages/shared/src/eip712.ts`.

| Contract | Address | Used by SideQuest now |
|---|---|---|
| Authority | `0x5D8A8BE168fb3ec196C13662Fa2b73c4bCb98f29` | fee (`feeBps`), pause, verifier |
| Treasury | `0xF6aaC46C4789F5F3234E8dFA9a1706A7b7E7Ca12` | receives fees (via the vaults' `sweepFees`) |
| MerchantBilling | `0x55a599F610aB964d89075e8a97a49ba0c5C9581D` | registration fee, plan invoices |
| PaymentVault | `0x9Cb1920c9448906b6014CE704509B48f944AE0Ca` | food / water orders |
| PaymentReceipt | `0x1062342bb7B764EA09aeD37574Aa2aF7E0294A86` | minted on release |
| DepositEscrow | `0x390eE418024f81684AdF74B0c3170EF2347Ad24e` | stays / rentals |
| QuestRegistry | `0x0481aC7057C8a7778831dcb42806446DA8992B76` | not yet (quests phase) |
| QuestVault | `0xa41063618C569b4A96D14BE69ba441c412A29db9` | not yet |
| CompletionAttestor | `0xb4D3e89f0Cb97602aCAAF0f6324e5e74eE625789` | not yet |
| QuestModeration | `0x520431bd742A2893d547257B62EB88050Bf0dC51` | not yet |
| CompletionReceipt | `0xe5D5BA0BBBe49aa88A376DC4Da9C5e7B8aAAF9cb` | not yet |

Known issues from the integration guide (do not work around silently): the verifier is a placeholder (the
deployer wallet) until it is rotated; the admin is a single wallet on testnet; `QuestModeration.freeze` can revert
`InsolventQuest` on a finalized quest; a creator can join their own sponsor-funded quest; FirstN entry fees go back
to the funder; tier caps are placeholders; no Permit2 path.
