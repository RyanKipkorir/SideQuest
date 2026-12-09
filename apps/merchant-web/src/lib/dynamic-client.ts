'use client';
/**
 * Dynamic JS SDK in the browser: email sign-in and an embedded (WaaS) EVM wallet, the same SDK the
 * mobile app uses. Imported only from components rendered with ssr: false.
 *
 * The environment ID is public. http://localhost:3001 (and the production domain) must be in the
 * Dynamic dashboard's allowed origins.
 */
import {
  NetworkNotAddedError,
  createDynamicClient,
  getWalletAccounts,
  refreshAuth,
  signMessage,
  switchActiveNetwork,
  type NetworkData,
  type WalletAccount,
} from '@dynamic-labs-sdk/client';
import {
  createBusinessAccount,
  createWaasWalletAccounts,
  createWalletForBusinessAccount,
  getBusinessAccount,
  getChainsMissingWaasWalletAccounts,
  listBusinessAccounts,
} from '@dynamic-labs-sdk/client/waas';
import { addEvmExtension, isEvmWalletAccount } from '@dynamic-labs-sdk/evm';
import { createWalletClientForWalletAccount } from '@dynamic-labs-sdk/evm/viem';
import { ARC_TESTNET_CHAIN_ID, USDC_ERC20_ADDRESS } from '@sidequest/shared';
import { erc20Abi, type Address, type Hash } from 'viem';
import { arcTestnet } from 'viem/chains';

export const DYNAMIC_ENVIRONMENT_ID = process.env.NEXT_PUBLIC_DYNAMIC_ENVIRONMENT_ID ?? 'bd8afad1-00e7-49dc-9f17-1b269f68ed13';
const ARC_NETWORK_ID = String(ARC_TESTNET_CHAIN_ID);

const ARC_NETWORK: NetworkData = {
  chain: 'EVM',
  testnet: true,
  networkId: ARC_NETWORK_ID,
  name: 'Arc Testnet',
  displayName: 'Arc Testnet',
  iconUrl: 'https://www.arc.network/favicon.ico',
  nativeCurrency: { name: 'USDC', symbol: 'USDC', decimals: arcTestnet.nativeCurrency.decimals },
  rpcUrls: { http: [...arcTestnet.rpcUrls.default.http] },
  blockExplorerUrls: arcTestnet.blockExplorers ? [arcTestnet.blockExplorers.default.url] : [],
};

export const dynamicClient = createDynamicClient({
  environmentId: DYNAMIC_ENVIRONMENT_ID,
  metadata: { name: 'SideQuest for merchants', universalLink: window.location.origin },
  transformers: {
    networksData: (networks) =>
      networks.some((n) => n.chain === 'EVM' && n.networkId === ARC_NETWORK_ID) ? networks : [...networks, ARC_NETWORK],
  },
});
addEvmExtension(dynamicClient);

export function findEvmAccount(accounts: WalletAccount[] | undefined) {
  return accounts?.find(isEvmWalletAccount);
}

function tokenHasEvmWallet(token = dynamicClient.token): boolean {
  if (!token) return false;
  try {
    const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const claims = JSON.parse(atob(part.padEnd(part.length + ((4 - (part.length % 4)) % 4), '='))) as {
      verified_credentials?: { format?: string; address?: string; chain?: string }[];
    };
    return (claims.verified_credentials ?? []).some((c) => c.format === 'blockchain' && /^0x[0-9a-fA-F]{40}$/.test(c.address ?? ''));
  } catch {
    return false;
  }
}

let walletSetup: Promise<void> | undefined;

/** Creates the embedded wallet if sign-in did not, then refreshes the token so the API sees it. */
export function ensureEmbeddedWallet(): Promise<void> {
  walletSetup ??= (async () => {
    try {
      const missing = getChainsMissingWaasWalletAccounts(dynamicClient);
      if (missing.length > 0) await createWaasWalletAccounts({ chains: missing }, dynamicClient);
      if (findEvmAccount(getWalletAccounts(dynamicClient)) && !tokenHasEvmWallet()) await refreshAuth(dynamicClient);
    } finally {
      walletSetup = undefined;
    }
  })();
  return walletSetup;
}

/** Signs a server-issued message with the merchant's embedded wallet. No funds move. */
export async function signWithWallet(message: string): Promise<{ address: string; signature: string }> {
  await ensureEmbeddedWallet();
  const walletAccount = findEvmAccount(getWalletAccounts(dynamicClient));
  if (!walletAccount) throw new Error('Your wallet is still being set up. Try again in a moment.');
  const { signature } = await signMessage({ walletAccount, message }, dynamicClient);
  return { address: walletAccount.address, signature };
}

// ---------- Dynamic business accounts ----------

/**
 * LIVE: the merchant's Dynamic business account and the EVM wallet it owns. The account is found by
 * its externalRef (our merchant id) so a retry never makes a second one. Creating it moves no funds.
 */
export async function ensureBusinessAccount(merchantId: string, name: string): Promise<{ businessAccountId: string; walletAddress: string }> {
  await ensureEmbeddedWallet();
  const { items = [] } = await listBusinessAccounts({ externalRefs: [merchantId] }, dynamicClient);
  const account = items[0] ?? (await createBusinessAccount({ name, externalRef: merchantId, metadata: { app: 'sidequest' } }, dynamicClient));
  const detail = await getBusinessAccount({ businessAccountId: account.id }, dynamicClient);
  const existing = detail.wallets?.find((w) => w.chain.toUpperCase() === 'EVM' && /^0x[0-9a-fA-F]{40}$/.test(w.publicKey));
  if (existing) return { businessAccountId: account.id, walletAddress: existing.publicKey };
  const created = await createWalletForBusinessAccount({ businessAccountId: account.id, chain: 'EVM' }, dynamicClient);
  return { businessAccountId: account.id, walletAddress: created.accountAddress };
}

/** The signed-in member's wallet account for an address (embedded or business-owned), if they can sign for it. */
export function walletAccountFor(address: string): WalletAccount | undefined {
  return getWalletAccounts(dynamicClient).find((a) => isEvmWalletAccount(a) && a.address.toLowerCase() === address.toLowerCase());
}

/** Signs a server-issued message with a specific wallet. No funds move. */
export async function signWithAddress(address: string, message: string): Promise<string> {
  const walletAccount = walletAccountFor(address);
  if (!walletAccount) throw new Error('You cannot sign for that wallet from this account.');
  const { signature } = await signMessage({ walletAccount, message }, dynamicClient);
  return signature;
}

/**
 * LIVE, MOVES FUNDS: sends USDC (ERC-20 interface, 6 decimals) on Arc Testnet from one of the member's
 * wallets to the SideQuest treasury. Only call this after the merchant confirms the amount, sender and
 * recipient on screen.
 */
export async function sendUsdcFee(from: string, treasury: Address, amountMinor: bigint): Promise<Hash> {
  const walletAccount = walletAccountFor(from);
  if (!walletAccount) throw new Error('You cannot send from that wallet with this account.');
  try {
    await switchActiveNetwork({ walletAccount, networkId: ARC_NETWORK_ID }, dynamicClient);
  } catch (err) {
    if (err instanceof NetworkNotAddedError) {
      throw new Error('Arc Testnet is not enabled for this Dynamic environment. Enable it in the dashboard under Chains & Networks.');
    }
    throw err;
  }
  const wallet = await createWalletClientForWalletAccount({ walletAccount }, dynamicClient);
  return wallet.writeContract({
    address: USDC_ERC20_ADDRESS as Address,
    abi: erc20Abi,
    functionName: 'transfer',
    args: [treasury, amountMinor],
    chain: arcTestnet,
  });
}
