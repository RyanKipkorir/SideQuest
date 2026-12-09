/**
 * Dynamic JS SDK client — embedded (WaaS) EVM wallets with email OTP sign-in.
 *
 * The environment ID is public (it identifies the Dynamic project, it is not a
 * secret). It is read from EXPO_PUBLIC_DYNAMIC_ENVIRONMENT_ID, with the sandbox
 * ID as the fallback so a fresh clone runs.
 *
 * Arc Testnet is appended to the project's networks if the dashboard does not
 * already list it, so the embedded wallet can sign on chain 5042002.
 */
import { Platform } from 'react-native';
import {
  createDynamicClient,
  getWalletAccounts,
  NetworkNotAddedError,
  refreshAuth,
  switchActiveNetwork,
  type NetworkData,
  type WalletAccount,
} from '@dynamic-labs-sdk/client';
import { createWaasWalletAccounts, getChainsMissingWaasWalletAccounts } from '@dynamic-labs-sdk/client/waas';
import { addEvmExtension, isEvmWalletAccount } from '@dynamic-labs-sdk/evm';
import { createWalletClientForWalletAccount } from '@dynamic-labs-sdk/evm/viem';
import { addWalletConnectEvmExtension, connectAndVerifyWithWalletConnectEvm } from '@dynamic-labs-sdk/evm/wallet-connect';
import { parseUnits, type Address, type Hash } from 'viem';

import { arcTestnet } from '@/constants/arc';

export const DYNAMIC_ENVIRONMENT_ID =
  process.env.EXPO_PUBLIC_DYNAMIC_ENVIRONMENT_ID ?? 'bd8afad1-00e7-49dc-9f17-1b269f68ed13';

export const ARC_NETWORK_ID = String(arcTestnet.id); // '5042002'

const ARC_NETWORK: NetworkData = {
  chain: 'EVM',
  testnet: true,
  networkId: ARC_NETWORK_ID,
  name: 'Arc Testnet',
  displayName: 'Arc Testnet',
  iconUrl: 'https://www.arc.network/favicon.ico',
  nativeCurrency: { name: 'USDC', symbol: 'USDC', decimals: arcTestnet.nativeCurrency.decimals },
  rpcUrls: { http: [...arcTestnet.rpcUrls.default.http] },
  blockExplorerUrls: [arcTestnet.blockExplorers!.default.url],
};

/** Origin the embedded wallet WebView loads with — must be in Dynamic's Allowed Origins. */
const universalLink =
  Platform.OS === 'web' && typeof window !== 'undefined'
    ? window.location.origin
    : (process.env.EXPO_PUBLIC_APP_URL ?? 'http://localhost:8081');

export const dynamicClient = createDynamicClient({
  environmentId: DYNAMIC_ENVIRONMENT_ID,
  metadata: {
    name: 'SideQuest',
    universalLink,
    nativeLink: 'sidequest://',
  },
  transformers: {
    networksData: (networks) =>
      networks.some((n) => n.chain === 'EVM' && n.networkId === ARC_NETWORK_ID)
        ? networks
        : [...networks, ARC_NETWORK],
  },
});

addEvmExtension(dynamicClient);
// External wallets (MetaMask, Rainbow, Trust…) over WalletConnect. Needs WalletConnect enabled in the
// Dynamic dashboard, and the app id (app.sidequest.mobile) on the WalletConnect project's allowlist.
addWalletConnectEvmExtension(dynamicClient).catch(() => {});

/**
 * LIVE: starts a WalletConnect session that also signs the user in (the wallet signs a message
 * to prove ownership). `uri` opens the wallet app, or is shown as a QR code for another device.
 */
export function connectExternalWallet() {
  return connectAndVerifyWithWalletConnectEvm(dynamicClient);
}

export function findEvmAccount(accounts: WalletAccount[] | undefined) {
  return accounts?.find(isEvmWalletAccount);
}

/** Does the current access token list an EVM wallet? The SideQuest API reads the wallet from it. */
export function tokenHasEvmWallet(token = dynamicClient.token): boolean {
  if (!token) return false;
  try {
    const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const claims = JSON.parse(globalThis.atob(part.padEnd(part.length + ((4 - (part.length % 4)) % 4), '='))) as {
      verified_credentials?: { format?: string; address?: string; chain?: string }[];
    };
    return (claims.verified_credentials ?? []).some(
      (c) => c.format === 'blockchain' && /^0x[0-9a-fA-F]{40}$/.test(c.address ?? '') && (!c.chain || ['eip155', 'evm', 'ethereum'].includes(c.chain.toLowerCase())),
    );
  } catch {
    return false;
  }
}

let walletSetup: Promise<void> | undefined;

/**
 * LIVE: makes sure the signed-in user has an embedded EVM wallet AND that the access token lists it.
 * The token is issued at sign-in, before the wallet exists, so after creating the wallet we refresh
 * the session (refreshAuth) to get a token the API can read the wallet from. Concurrent calls share one run.
 */
export function ensureEmbeddedWallet(): Promise<void> {
  walletSetup ??= (async () => {
    try {
      const missing = getChainsMissingWaasWalletAccounts(dynamicClient);
      if (missing.length > 0) await createWaasWalletAccounts({ chains: missing }, dynamicClient);
      // A new wallet: refresh so a full (non-minified) token lists it. Minified tokens never do; the API
      // then links the wallet when the player signs the username claim.
      if (missing.length > 0 && findEvmAccount(getWalletAccounts(dynamicClient)) && !tokenHasEvmWallet()) await refreshAuth(dynamicClient);
    } finally {
      walletSetup = undefined;
    }
  })();
  return walletSetup;
}

/**
 * LIVE: sends native USDC on Arc Testnet from the user's embedded wallet.
 * Only call this after the user confirms in PaymentConfirmDialog.
 */
export async function sendArcUsdc(walletAccount: WalletAccount, to: Address, amount: number): Promise<Hash> {
  if (!isEvmWalletAccount(walletAccount)) throw new Error('No EVM wallet found for this account.');
  try {
    await switchActiveNetwork({ walletAccount, networkId: ARC_NETWORK_ID }, dynamicClient);
  } catch (err) {
    if (err instanceof NetworkNotAddedError) {
      throw new Error('Arc Testnet is not enabled for this Dynamic environment. Enable it in the dashboard under Chains & Networks.');
    }
    throw err;
  }
  const wallet = await createWalletClientForWalletAccount({ walletAccount }, dynamicClient);
  return wallet.sendTransaction({
    to,
    value: parseUnits(amount.toString(), arcTestnet.nativeCurrency.decimals),
    chain: arcTestnet,
  });
}
