import { ServiceUnavailableException } from '@nestjs/common';
import { authorityAbi } from '@sidequest/shared';
import { getAddress, recoverTypedDataAddress, type Hex } from 'viem';
import { arcClient } from '../chain/arc';
import { paymentsConfig } from './payments.config';
import { signTypedDataRemote } from './verifier-signer';

type Cached<T> = { value: T; at: number };
const TTL_MS = 15_000;
const cache = new Map<string, Cached<unknown>>();

async function cached<T>(key: string, load: () => Promise<T>): Promise<T> {
  const hit = cache.get(key) as Cached<T> | undefined;
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
  const value = await load();
  cache.set(key, { value, at: Date.now() });
  return value;
}

function authority() {
  const a = paymentsConfig.authority();
  if (!a) throw new ServiceUnavailableException('AUTHORITY_ADDRESS is not configured.');
  return a;
}

/** Live Authority state: the fee every quote must carry, the pause switch and the verifier. */
export const protocol = {
  feeBps: () => cached('feeBps', async () => Number(await arcClient.readContract({ address: authority(), abi: authorityAbi, functionName: 'feeBps' }))),
  paused: () => cached('paused', () => arcClient.readContract({ address: authority(), abi: authorityAbi, functionName: 'paused' })),
  verifier: () => cached('verifier', async () => getAddress(await arcClient.readContract({ address: authority(), abi: authorityAbi, functionName: 'verifier' }))),
  /** For tests. */
  reset: () => cache.clear(),
};

export async function assertNotPaused() {
  if (await protocol.paused()) {
    throw new ServiceUnavailableException('SideQuest payments are paused right now. Nothing was charged. Try again later.');
  }
}

type TypedData = { domain: Record<string, unknown>; types: Record<string, readonly { name: string; type: string }[]>; primaryType: string; message: Record<string, unknown> };

/**
 * Signs with the remote verifier and checks the signature recovers to Authority.verifier(), so a quote
 * that the contract would reject (verifier not rotated yet: integration guide section 2) is never handed out.
 */
export async function signForChain(td: TypedData): Promise<Hex> {
  const signature = await signTypedDataRemote(td as unknown as Record<string, unknown>);
  const signer = await (recoverTypedDataAddress as (a: Record<string, unknown>) => Promise<string>)({
    domain: td.domain,
    types: { [td.primaryType]: td.types[td.primaryType] },
    primaryType: td.primaryType,
    message: td.message,
    signature,
  });
  const onChain = await protocol.verifier();
  if (getAddress(signer) !== onChain) {
    throw new ServiceUnavailableException(
      'On-chain payments are not switched on yet: the SideQuest verifier key is not active on Arc. Nothing was charged.',
    );
  }
  return signature;
}
