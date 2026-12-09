/**
 * SideQuest API client (typed from the API's OpenAPI document via @sidequest/shared).
 * Every request carries the Dynamic access token; the API verifies it against Dynamic's JWKS.
 * The app never talks to the database.
 */
import { createApiClient } from '@sidequest/shared/api';
import { dynamicClient } from './dynamic-client';

export const API_URL = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3000';

export const api = createApiClient({
  baseUrl: API_URL,
  getToken: () => dynamicClient.token,
});
