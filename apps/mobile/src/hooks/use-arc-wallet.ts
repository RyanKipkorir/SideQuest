import { useQuery } from '@tanstack/react-query';
import { useGetWalletAccounts, useInitStatus, useLogout, useUser } from '@dynamic-labs-sdk/react-hooks';
import { isDeviceRegistrationRequired } from '@dynamic-labs-sdk/client';

import { findEvmAccount } from '@/services/dynamic-client';
import { readArcBalance } from '@/services/wallet';

export type ArcWalletStatus = 'loading' | 'signed-out' | 'verify-device' | 'creating' | 'ready' | 'error';

/**
 * LIVE wallet state: Dynamic session + embedded EVM account + native USDC balance on Arc Testnet.
 * `creating` covers the moment between sign-in and the WaaS wallet existing.
 */
export function useArcWallet() {
  const init = useInitStatus();
  const user = useUser();
  const accounts = useGetWalletAccounts();
  const logout = useLogout();

  const account = findEvmAccount(accounts.data);
  const address = account?.address;

  const balance = useQuery({
    queryKey: ['arc-balance', address],
    queryFn: () => readArcBalance(address!),
    enabled: !!address,
    refetchInterval: 20_000,
  });

  let status: ArcWalletStatus;
  if (init.data === 'failed' || init.isError) status = 'error';
  else if (init.data !== 'finished') status = 'loading';
  else if (!user.data) status = 'signed-out';
  // New device: Dynamic emails a verification link and blocks the embedded wallet until it is opened.
  else if (isDeviceRegistrationRequired(user.data)) status = 'verify-device';
  else if (!account) status = 'creating';
  else status = 'ready';

  return {
    status,
    email: user.data?.email ?? undefined,
    account,
    address,
    balance: balance.data,
    balanceLoading: balance.isLoading,
    balanceError: balance.error,
    refreshBalance: balance.refetch,
    signOut: () => logout.mutateAsync(),
    signingOut: logout.isPending,
  };
}
