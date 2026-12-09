// Polyfills required by the Dynamic JS SDK on React Native (Dynamic's React Native quickstart).
// WalletConnect's React Native shims must be the very first import.
import '@walletconnect/react-native-compat';
import { Buffer } from 'buffer';
import { getRandomValues, randomUUID } from 'expo-crypto';

/**
 * Base polyfill for crypto.
 */
if (!global.crypto) {
  // @ts-expect-error — partial Crypto implementation
  global.crypto = {};
}
if (!global.crypto.getRandomValues) {
  global.crypto.getRandomValues = getRandomValues as typeof global.crypto.getRandomValues;
}
if (!global.crypto.randomUUID) {
  global.crypto.randomUUID = randomUUID as typeof global.crypto.randomUUID;
}

/**
 * Buffer polyfill for various cryptographic operations.
 */
global.Buffer = Buffer;

/**
 * The embedded wallet client reads window.location.origin. On native it must equal
 * metadata.universalLink (see src/services/dynamic-client.ts), which must also be in
 * Dynamic's Allowed Origins.
 */
type MinimalLocation = { origin: string };
const globalWithLocation = globalThis as typeof globalThis & { location?: MinimalLocation };
if (!globalWithLocation.location) {
  // @ts-expect-error — partial Location implementation
  globalWithLocation.location = { origin: process.env.EXPO_PUBLIC_APP_URL ?? 'http://localhost:8081' };
}
