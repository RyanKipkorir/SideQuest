import { defineChain } from 'viem';
import { arcTestnet as viemArcTestnet } from 'viem/chains';

/**
 * Arc Testnet (chain 5042002). RPCs come from viem's bundled definition (rpc.testnet.arc.io and
 * partners); EXPO_PUBLIC_ARC_RPC_URL, if set, is tried first. USDC is Arc's native gas token, and the
 * native balance uses 18 decimals (the USDC ERC-20 interface at 0x3600… uses 6 for the same funds).
 */
export const ARC_CHAIN_ID = 5042002;

const customRpc = process.env.EXPO_PUBLIC_ARC_RPC_URL;
const explorer = process.env.EXPO_PUBLIC_ARC_EXPLORER_URL ?? 'https://testnet.arcscan.app';

export const ARC_RPC_URLS: string[] = [...(customRpc ? [customRpc] : []), ...viemArcTestnet.rpcUrls.default.http];

export const arcTestnet = defineChain({
  ...viemArcTestnet,
  id: ARC_CHAIN_ID,
  rpcUrls: { default: { http: ARC_RPC_URLS } },
  blockExplorers: { default: { name: 'ArcScan', url: explorer } },
});

export const explorerTx = (hash: string) => `${explorer}/tx/${hash}`;
export const explorerAddress = (addr: string) => `${explorer}/address/${addr}`;
