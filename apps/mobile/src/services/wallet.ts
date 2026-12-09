import { createPublicClient, fallback, formatUnits, http, isAddress } from 'viem';
import { ARC_RPC_URLS, arcTestnet } from '@/constants/arc';

/**
 * Wallet service.
 *
 * LIVE:      `readArcBalance` reads the native USDC balance from Arc Testnet over RPC.
 * SIMULATED: `simulateTransfer` — signing is not wired yet. Signing belongs to the
 *            Dynamic embedded wallet (see README → "Wallet integration"); this app
 *            never holds keys. Every send goes through an explicit confirmation dialog first.
 */
// Tries each Arc RPC in turn, so one provider being down does not zero the balance.
export const arcClient = createPublicClient({ chain: arcTestnet, transport: fallback(ARC_RPC_URLS.map((url) => http(url, { timeout: 10_000 }))) });

export async function readArcBalance(address: string): Promise<number> {
  if (!isAddress(address)) throw new Error('Invalid address');
  const wei = await arcClient.getBalance({ address });
  return Number(formatUnits(wei, arcTestnet.nativeCurrency.decimals));
}

export type TransferRequest = { to: string; amountUsdc: number; memo?: string };

export function validateTransfer(req: TransferRequest, balance: number): string | null {
  if (!req.to.trim()) return 'Enter a username or address';
  if (!req.to.startsWith('@') && !isAddress(req.to)) return 'Use @username or a 0x address';
  if (!Number.isFinite(req.amountUsdc) || req.amountUsdc <= 0) return 'Enter an amount above 0';
  if (req.amountUsdc > balance) return 'Amount is more than your balance';
  return null;
}

/** SIMULATED — resolves after a delay with a fake hash. Replace with the Dynamic signer. */
export async function simulateTransfer(req: TransferRequest): Promise<{ hash: string; simulated: true }> {
  await new Promise((r) => setTimeout(r, 1200));
  const hash = `0x${Array.from({ length: 64 }, () => Math.floor(Math.random() * 16).toString(16)).join('')}`;
  return { hash, simulated: true as const };
}
