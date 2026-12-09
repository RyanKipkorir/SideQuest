/**
 * LIVE identity and social data from the SideQuest API: username claims, player lookup, friends.
 * The server re-validates everything; these hooks only call it and keep the cache fresh.
 */
import { getWalletAccounts, refreshAuth, signMessage } from '@dynamic-labs-sdk/client';
import type { components } from '@sidequest/shared/api';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as React from 'react';
import { api } from '@/services/api';
import { dynamicClient, ensureEmbeddedWallet, findEvmAccount } from '@/services/dynamic-client';
import { useAuthToken } from './use-server-profile';

export type PublicUser = components['schemas']['PublicUser'];
export type FriendsOverview = components['schemas']['FriendsOverview'];

/** Turns an API error body into one readable sentence. */
export function apiErrorMessage(error: unknown, fallback = 'Something went wrong. Try again.'): string {
  const body = error as { message?: unknown; issues?: { message: string }[] } | undefined;
  if (body?.issues?.[0]?.message) return body.issues[0].message;
  if (typeof body?.message === 'string') return body.message;
  if (Array.isArray(body?.message) && typeof body.message[0] === 'string') return body.message[0];
  if (error instanceof Error) return error.message;
  return fallback;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    body: unknown,
  ) {
    super(apiErrorMessage(body));
  }
}

/** Unwraps an openapi-fetch result, throwing a readable ApiError on failure. */
export async function unwrap<T>(p: Promise<{ data?: T; error?: unknown; response: Response }>): Promise<T> {
  const { data, error, response } = await p;
  if (!response.ok) throw new ApiError(response.status, error);
  return data as T;
}

function useInvalidateSocial() {
  const qc = useQueryClient();
  return React.useCallback(() => {
    qc.invalidateQueries({ queryKey: ['friends'] });
    qc.invalidateQueries({ queryKey: ['user'] });
    qc.invalidateQueries({ queryKey: ['user-search'] });
  }, [qc]);
}

function useDebounced<T>(value: T, ms = 350): T {
  const [v, setV] = React.useState(value);
  React.useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/** Is this username free? Debounced while the player types. */
export function useUsernameAvailability(username: string) {
  const token = useAuthToken();
  const name = useDebounced(username.trim().toLowerCase());
  return useQuery({
    queryKey: ['username-available', name],
    enabled: !!token && /^[a-z0-9_]{3,20}$/.test(name),
    staleTime: 10_000,
    queryFn: () => unwrap(api.GET('/v1/usernames/{username}', { params: { path: { username: name } } })),
  });
}

/**
 * Claims a username for good: the server issues a message naming the username and the wallet,
 * the embedded wallet signs it (no funds move), and the server verifies the signature.
 */
export function useClaimUsername() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (username: string) => {
      // Creates the wallet if sign-in did not, and refreshes the token so the API can see it.
      let setupError: unknown;
      await ensureEmbeddedWallet().catch((err) => {
        setupError = err;
      });
      const walletAccount = findEvmAccount(getWalletAccounts(dynamicClient));
      if (!walletAccount) {
        const why = setupError instanceof Error && setupError.message ? ` (${setupError.message})` : '';
        throw new Error(`We could not create your wallet${why}. Check your connection and try again.`);
      }
      // The address is sent because some Dynamic tokens do not list wallets; the signature below proves it.
      const askChallenge = () => unwrap(api.POST('/v1/me/username/challenge', { body: { username, address: walletAccount.address } }));
      const challenge = await askChallenge().catch(async (err) => {
        // 422 = the token predates the wallet. Rotate it once and retry.
        if (!(err instanceof ApiError && err.status === 422)) throw err;
        await refreshAuth(dynamicClient);
        return askChallenge();
      });
      const { signature } = await signMessage({ walletAccount, message: challenge.message }, dynamicClient);
      return unwrap(api.POST('/v1/me/username', { body: { challengeId: challenge.challengeId, signature } }));
    },
    onSuccess: (me) => {
      qc.setQueriesData({ queryKey: ['me'] }, me);
      qc.invalidateQueries({ queryKey: ['me'] });
    },
  });
}

/** Saves display choices (country, display name) with optimistic concurrency on the profile version. */
export function useUpdateProfile() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ version, ...body }: { version: number; country?: string; displayName?: string }) =>
      unwrap(api.PATCH('/v1/me', { params: { header: { 'If-Match': String(version) } }, body })),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['me'] }),
  });
}

export function useFriends() {
  const token = useAuthToken();
  return useQuery({
    queryKey: ['friends', token],
    enabled: !!token,
    staleTime: 15_000,
    refetchInterval: 30_000, // incoming requests show up without a manual refresh
    queryFn: () => unwrap(api.GET('/v1/friends')),
  });
}

export function useUserSearch(q: string) {
  const token = useAuthToken();
  const query = useDebounced(q.trim().toLowerCase().replace(/^@/, ''));
  return useQuery({
    queryKey: ['user-search', query],
    enabled: !!token && /^[a-z0-9_]{2,20}$/.test(query),
    staleTime: 10_000,
    queryFn: () => unwrap(api.GET('/v1/users/search', { params: { query: { q: query } } })),
  });
}

export function usePublicProfile(username: string | undefined) {
  const token = useAuthToken();
  return useQuery({
    queryKey: ['user', username, token],
    enabled: !!token && !!username,
    retry: (count, err) => !(err instanceof ApiError && err.status === 404) && count < 2,
    queryFn: () => unwrap(api.GET('/v1/users/{username}', { params: { path: { username: username! } } })),
  });
}

/** All friend actions. Each refreshes the friends list and any open profile when it settles. */
export function useFriendActions() {
  const invalidate = useInvalidateSocial();
  const opts = { onSettled: invalidate };
  return {
    request: useMutation({ mutationFn: (username: string) => unwrap(api.POST('/v1/friends/requests', { body: { username } })), ...opts }),
    accept: useMutation({
      mutationFn: (id: string) => unwrap(api.POST('/v1/friends/requests/{id}/accept', { params: { path: { id } } })),
      ...opts,
    }),
    decline: useMutation({
      mutationFn: (id: string) => unwrap(api.POST('/v1/friends/requests/{id}/decline', { params: { path: { id } } })),
      ...opts,
    }),
    /** Unfriend, or cancel a request you sent. */
    remove: useMutation({
      mutationFn: (userId: string) => unwrap(api.DELETE('/v1/friends/{userId}', { params: { path: { userId } } })),
      ...opts,
    }),
  };
}
