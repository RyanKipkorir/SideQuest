import { getAddress, isAddress } from 'viem';

/** All configuration comes from the environment. Nothing secret is hard-coded. */
function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

export const config = {
  port: Number(process.env.PORT ?? 3000),
  /** Pooled Neon connection string (runtime). Migrations use DATABASE_URL_UNPOOLED instead. */
  databaseUrl: () => required('DATABASE_URL').replace(/([?&])sslmode=(require|prefer|verify-ca)(?=&|$)/, '$1sslmode=verify-full'),
  /** Public Dynamic environment id; the JWKS endpoint and issuer derive from it. */
  dynamicEnvironmentId: () =>
    process.env.DYNAMIC_ENVIRONMENT_ID ?? process.env.EXPO_PUBLIC_DYNAMIC_ENVIRONMENT_ID ?? required('DYNAMIC_ENVIRONMENT_ID'),
  corsOrigins: (process.env.CORS_ORIGINS ?? 'http://localhost:3001,http://localhost:8081')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  /**
   * SIDEQUEST_TREASURY_ADDRESS: where merchant fees (and, from Phase 3, customer payments) are sent.
   * It must be the Treasury contract or a multisig. The API never holds its key. Null when unset.
   */
  treasuryAddress: (): string | null => {
    const raw = process.env.SIDEQUEST_TREASURY_ADDRESS;
    return raw && isAddress(raw, { strict: false }) ? getAddress(raw) : null;
  },
  /** RECEIPT_REF_KEY: 32-byte hex key that encrypts transaction ids stored in receipt NFTs. */
  receiptRefKey: (): Buffer => {
    const raw = required('RECEIPT_REF_KEY');
    if (!/^[0-9a-fA-F]{64}$/.test(raw)) throw new Error('RECEIPT_REF_KEY must be 64 hex characters (32 bytes)');
    return Buffer.from(raw, 'hex');
  },
};
