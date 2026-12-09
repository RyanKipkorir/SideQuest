import { ARC_TESTNET_DEPLOYMENT, DEFAULT_CONFIRMATIONS, type SideQuestContract } from '@sidequest/shared';
import { getAddress, isAddress } from 'viem';

function address(name: string): `0x${string}` | null {
  const raw = process.env[name];
  return raw && isAddress(raw, { strict: false }) ? getAddress(raw) : null;
}

/**
 * Phase 3 payment settings, all from the environment.
 *
 * - PAYMENT_VAULT_ADDRESS / DEPOSIT_ESCROW_ADDRESS / AUTHORITY_ADDRESS: the SideQuest contracts deployed on
 *   Arc Testnet (packages/contracts/deployments.json). Unset means that kind of order runs SIMULATED.
 * - VERIFIER_SIGNER_URL: the remote signer (apps/verifier-signer, backed by a Circle developer-controlled
 *   wallet). The API never holds the verifier's key. The verifier key can only attest; it cannot move funds.
 * - When a contract or the signer is not configured, orders run in SIMULATED mode: the app shows
 *   "Simulated payment", no transaction is sent and no funds move. Simulated mode is refused in
 *   production unless ALLOW_SIMULATED_PAYMENTS=true.
 */
export const paymentsConfig = {
  vault: () => address('PAYMENT_VAULT_ADDRESS'),
  escrow: () => address('DEPOSIT_ESCROW_ADDRESS'),
  authority: () => address('AUTHORITY_ADDRESS'),
  billing: () => address('MERCHANT_BILLING_ADDRESS'),
  paymentReceipt: () => address('PAYMENT_RECEIPT_ADDRESS'),
  signerUrl: () => process.env.VERIFIER_SIGNER_URL || null,
  confirmations: () => Number(process.env.PAYMENT_CONFIRMATIONS ?? DEFAULT_CONFIRMATIONS),
  /** Hours after payment when anyone may release a held purchase to the merchant (1h..30d on chain). */
  autoReleaseHours: () => Math.min(720, Math.max(2, Number(process.env.PAYMENT_AUTO_RELEASE_HOURS ?? 24))),
  /** Hours after a booking ends before the customer can reclaim an unconfirmed booking. */
  merchantGraceHours: () => Number(process.env.BOOKING_MERCHANT_GRACE_HOURS ?? 72),
  /** Minutes a release/refund attestation stays valid (the signer refuses more than 30). */
  attestationMinutes: () => Math.min(30, Math.max(2, Number(process.env.ATTESTATION_MINUTES ?? 15))),
  indexerEnabled: () => process.env.INDEXER_ENABLED !== 'false',
  /**
   * First block to index for a contract: PAYMENTS_START_BLOCK if set, else the deploy block when the address
   * is the known Arc Testnet deployment. Never block 0.
   */
  startBlock(addr: string, name: SideQuestContract): bigint | null {
    if (process.env.PAYMENTS_START_BLOCK) return BigInt(process.env.PAYMENTS_START_BLOCK);
    const dep = ARC_TESTNET_DEPLOYMENT[name];
    return dep.address.toLowerCase() === addr.toLowerCase() ? BigInt(dep.deployBlock) : null;
  },
  mode(kind: 'purchase' | 'booking'): 'chain' | 'simulated' {
    const contract = kind === 'purchase' ? this.vault() : this.escrow();
    if (contract && this.authority() && this.signerUrl()) return 'chain';
    if (process.env.NODE_ENV === 'production' && process.env.ALLOW_SIMULATED_PAYMENTS !== 'true') {
      throw new Error('Payments are not configured: set the contract addresses, AUTHORITY_ADDRESS and VERIFIER_SIGNER_URL.');
    }
    return 'simulated';
  },
};
