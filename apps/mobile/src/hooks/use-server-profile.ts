import { useOnEvent } from '@dynamic-labs-sdk/react-hooks';
import type { Me } from '@sidequest/shared/api';
import { useQuery } from '@tanstack/react-query';
import * as React from 'react';
import { api } from '@/services/api';
import { dynamicClient } from '@/services/dynamic-client';

/** The current Dynamic access token, kept in step with sign-in, refresh and sign-out. */
export function useAuthToken() {
  const [token, setToken] = React.useState(() => dynamicClient.token ?? null);
  useOnEvent({ event: 'tokenChanged', listener: () => setToken(dynamicClient.token ?? null) });
  return token;
}

/**
 * The signed-in player's server profile. GET /v1/me creates the player row on first call.
 * `status` is 'signed-out' when there is no Dynamic session (demo mode keeps using local data).
 */
export function useServerProfile() {
  const token = useAuthToken();
  const query = useQuery({
    queryKey: ['me', token],
    enabled: !!token,
    staleTime: 60_000,
    retry: 2,
    queryFn: async (): Promise<Me> => {
      const { data, error, response } = await api.GET('/v1/me');
      if (!data) throw new Error(`GET /v1/me failed (${response.status}): ${JSON.stringify(error)}`);
      return data;
    },
  });
  const status: 'signed-out' | 'loading' | 'synced' | 'error' = !token
    ? 'signed-out'
    : query.isPending
      ? 'loading'
      : query.isError
        ? 'error'
        : 'synced';
  return { ...query, status };
}
