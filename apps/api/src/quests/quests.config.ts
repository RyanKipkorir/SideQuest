import { getAddress, isAddress } from 'viem';
import { paymentsConfig } from '../payments/payments.config';

function address(name: string): `0x${string}` | null {
  const raw = process.env[name];
  return raw && isAddress(raw, { strict: false }) ? getAddress(raw) : null;
}

/**
 * Phase 4 quest settings, all from the environment.
 * - QUEST_REGISTRY_ADDRESS / QUEST_VAULT_ADDRESS / COMPLETION_ATTESTOR_ADDRESS / QUEST_MODERATION_ADDRESS:
 *   the quest contracts on Arc Testnet. With any of them (or AUTHORITY_ADDRESS / VERIFIER_SIGNER_URL)
 *   unset, on-chain quests are off and the app keeps its SIMULATED quests.
 * - QUEST_DEPOSIT_BPS: creator's good-behaviour deposit as a share of the prize (default 1000 = 10%),
 *   returned at finalize unless the quest is frozen as fake.
 * - QUEST_CREATION_FEE_USDC: fee to Treasury per quest (default 0; capped by the registry's maxCreationFee).
 * - QUEST_PERMIT_MINUTES: how long a signed create/join/completion permit stays valid (max 30).
 */
export const questsConfig = {
  registry: () => address('QUEST_REGISTRY_ADDRESS'),
  vault: () => address('QUEST_VAULT_ADDRESS'),
  attestor: () => address('COMPLETION_ATTESTOR_ADDRESS'),
  moderation: () => address('QUEST_MODERATION_ADDRESS'),
  depositBps: () => Math.min(10_000, Math.max(0, Number(process.env.QUEST_DEPOSIT_BPS ?? 1000))),
  creationFeeUsdc: () => Math.max(0, Number(process.env.QUEST_CREATION_FEE_USDC ?? 0)),
  permitMinutes: () => Math.min(30, Math.max(2, Number(process.env.QUEST_PERMIT_MINUTES ?? 20))),
  enabled(): boolean {
    return !!(this.registry() && this.vault() && this.attestor() && paymentsConfig.authority() && paymentsConfig.signerUrl());
  },
};
