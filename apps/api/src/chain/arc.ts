import { createPublicClient, fallback, http } from 'viem';
import { arcTestnet } from 'viem/chains';

/** Read-only Arc Testnet client. Tries ARC_RPC_URL first, then viem's published Arc endpoints. */
const urls = [process.env.ARC_RPC_URL, ...arcTestnet.rpcUrls.default.http].filter((u): u is string => !!u);

export const arcClient = createPublicClient({
  chain: arcTestnet,
  transport: fallback(urls.map((url) => http(url, { timeout: 10_000 }))),
});
