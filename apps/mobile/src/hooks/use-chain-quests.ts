/** LIVE (Phase 4): on-chain quests from the SideQuest API and the player's quest-contract actions. */
import type { WalletAccount } from '@dynamic-labs-sdk/client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CreateChainQuestInput } from '@sidequest/shared';
import type { components } from '@sidequest/shared/api';
import type { Address } from 'viem';
import { api } from '@/services/api';
import {
  cancelQuestOnChain,
  createQuestOnChain,
  finishQuestOnChain,
  joinQuestOnChain,
  questVaultBalance,
  questVaultCall,
  withdrawQuestBalance,
} from '@/services/quest-chain';
import { useAuthToken } from './use-server-profile';
import { unwrap } from './use-social';

export type ChainQuest = components['schemas']['ChainQuestView'];

export function useQuestChainConfig() {
  return useQuery({ queryKey: ['quests-chain-config'], staleTime: 60_000, queryFn: () => unwrap(api.GET('/v1/quests/chain/config')) });
}

export function useChainQuests(filter: 'open' | 'mine' = 'open') {
  const token = useAuthToken();
  const cfg = useQuestChainConfig();
  return useQuery({
    queryKey: ['quests-chain', filter, token],
    enabled: !!token && !!cfg.data?.enabled,
    refetchInterval: 20_000,
    queryFn: () => unwrap(api.GET('/v1/quests/chain', { params: { query: { filter } } })),
  });
}

export function useChainQuest(id: string | undefined) {
  const token = useAuthToken();
  return useQuery({
    queryKey: ['quest-chain', id, token],
    enabled: !!token && !!id,
    refetchInterval: 8_000, // chain events arrive through the API's indexer
    queryFn: () => unwrap(api.GET('/v1/quests/chain/{id}', { params: { path: { id: id! } } })),
  });
}

export function useQuestBalance(vault: string | null | undefined, owner: string | null | undefined) {
  return useQuery({
    queryKey: ['quest-balance', vault, owner],
    enabled: !!vault && !!owner,
    refetchInterval: 20_000,
    queryFn: () => questVaultBalance(vault as Address, owner as Address),
  });
}

function useRefresh() {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ queryKey: ['quests-chain'] });
    qc.invalidateQueries({ queryKey: ['quest-chain'] });
    qc.invalidateQueries({ queryKey: ['quest-balance'] });
  };
}

/** Step 1 of creating: the API writes the quest and signs a CreatePermit (nothing moves yet). */
export function useCreateQuestPermit() {
  return useMutation({ mutationFn: (body: CreateChainQuestInput) => unwrap(api.POST('/v1/quests/chain', { body })) });
}

/** Step 2: after the player confirms the total, the wallet approves and calls createQuest. */
export function useSubmitQuest() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async ({ walletAccount, questId }: { walletAccount: WalletAccount; questId: string }) => {
      const permit = await unwrap(api.POST('/v1/quests/chain/{id}/create-permit', { params: { path: { id: questId } } }));
      return createQuestOnChain(walletAccount, permit);
    },
    onSettled: refresh,
  });
}

export function useJoinQuest() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async ({ walletAccount, questId }: { walletAccount: WalletAccount; questId: string }) =>
      joinQuestOnChain(walletAccount, await unwrap(api.POST('/v1/quests/chain/{id}/join-permit', { params: { path: { id: questId } } }))),
    onSettled: refresh,
  });
}

export function useFinishQuest() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async ({ walletAccount, questId, pos }: { walletAccount: WalletAccount; questId: string; pos: { lat: number; lng: number; accuracyM: number } }) =>
      finishQuestOnChain(walletAccount, await unwrap(api.POST('/v1/quests/chain/{id}/complete', { params: { path: { id: questId } }, body: pos }))),
    onSettled: refresh,
  });
}

export function useQuestVaultAction() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: ({ walletAccount, vault, fn, chainQuestId }: { walletAccount: WalletAccount; vault: string; fn: 'claimWinnings' | 'claimEntryRefund' | 'finalize'; chainQuestId: string }) =>
      questVaultCall(walletAccount, vault as Address, fn, chainQuestId),
    onSettled: refresh,
  });
}

export function useCancelQuest() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: ({ walletAccount, registry, chainQuestId }: { walletAccount: WalletAccount; registry: string; chainQuestId: string }) =>
      cancelQuestOnChain(walletAccount, registry as Address, chainQuestId),
    onSettled: refresh,
  });
}

export function useWithdrawQuestBalance() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: ({ walletAccount, vault }: { walletAccount: WalletAccount; vault: string }) => withdrawQuestBalance(walletAccount, vault as Address),
    onSettled: refresh,
  });
}

/** Phase 5: check in at a checkpoint (in order) on the way to the finish. Off-chain; nothing moves. */
export function useCheckIn() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: ({ questId, checkpointId, pos }: { questId: string; checkpointId: string; pos: { lat: number; lng: number; accuracyM: number } }) =>
      unwrap(api.POST('/v1/quests/chain/{id}/checkpoints/{checkpointId}/check-in', { params: { path: { id: questId, checkpointId } }, body: pos })),
    onSuccess: refresh,
  });
}

/** Phase 5: vouchers earned by finishing sponsored quests. */
export function useMyVouchers() {
  return useQuery({ queryKey: ['my-vouchers'], queryFn: () => unwrap(api.GET('/v1/me/vouchers')), refetchInterval: 30_000 });
}
