import 'server-only';
import { createApiClient } from '@sidequest/shared/api';

/** Server-side API client. Pages call the API, never the database. */
export const api = createApiClient({ baseUrl: process.env.API_URL ?? 'http://localhost:3000' });

export async function getApiHealth() {
  try {
    const { data, response } = await api.GET('/health', { cache: 'no-store', signal: AbortSignal.timeout(5000) });
    return response.ok && data ? { ok: true as const, data } : { ok: false as const, status: response.status };
  } catch (err) {
    return { ok: false as const, error: (err as Error).message };
  }
}
