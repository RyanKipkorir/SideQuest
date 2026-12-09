/**
 * Typed SideQuest API client. `paths` is generated from the API's OpenAPI document
 * (`npm run openapi` at the repo root); CI fails when the generated file is out of date.
 */
import createClient, { type Middleware } from 'openapi-fetch';
import type { components, paths } from './schema.js';

export type { components, paths };
export type Me = components['schemas']['MeResponse'];
export type Health = components['schemas']['HealthResponse'];

export interface ApiClientOptions {
  baseUrl: string;
  /** Returns the current Dynamic access token, or undefined when signed out. */
  getToken?: () => string | undefined | null | Promise<string | undefined | null>;
  fetch?: typeof fetch;
}

export function createApiClient({ baseUrl, getToken, fetch: fetchImpl }: ApiClientOptions) {
  const client = createClient<paths>({ baseUrl, fetch: fetchImpl });
  if (getToken) {
    const auth: Middleware = {
      async onRequest({ request }) {
        const token = await getToken();
        if (token) request.headers.set('Authorization', `Bearer ${token}`);
        return request;
      },
    };
    client.use(auth);
  }
  return client;
}

export type ApiClient = ReturnType<typeof createApiClient>;

/** A random key for create-order, pay, join and check-in calls, so retries never duplicate anything. */
export function newIdempotencyKey(): string {
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}
