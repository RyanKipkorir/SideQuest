import { createRemoteJWKSet, jwtVerify, type JWTPayload } from 'jose';
import { config } from '../config';

/** Claims we rely on from a Dynamic access token (never the ID token). */
export interface DynamicClaims extends JWTPayload {
  sub: string;
  scope?: string;
  environment_id?: string;
  verified_credentials?: Array<{
    format?: string;
    address?: string;
    chain?: string;
    wallet_name?: string;
    wallet_provider?: string;
  }>;
}

let jwks: ReturnType<typeof createRemoteJWKSet> | undefined;

/**
 * Verifies a Dynamic access token per https://www.dynamic.xyz/docs/auth/tokens:
 * RS256 signature against the environment's published JWKS (cached, refreshed on unknown `kid`),
 * issuer = app.dynamicauth.com/<environment id>, not expired, and scope includes `user:basic`
 * (tokens without it have not finished authentication, e.g. MFA pending).
 */
export async function verifyDynamicToken(token: string): Promise<DynamicClaims> {
  const envId = config.dynamicEnvironmentId();
  // Integration tests sign their own tokens; the override is ignored unless NODE_ENV is exactly 'test'.
  const jwksUrl =
    process.env.NODE_ENV === 'test' && process.env.TEST_JWKS_URL
      ? process.env.TEST_JWKS_URL
      : `https://app.dynamicauth.com/api/v0/sdk/${envId}/.well-known/jwks`;
  jwks ??= createRemoteJWKSet(new URL(jwksUrl), {
    cooldownDuration: 30_000,
    cacheMaxAge: 600_000,
  });
  const { payload } = await jwtVerify<DynamicClaims>(token, jwks, {
    algorithms: ['RS256'],
    issuer: `app.dynamicauth.com/${envId}`,
  });
  if (!payload.sub) throw new Error('token has no subject');
  if (payload.environment_id && payload.environment_id !== envId) throw new Error('wrong Dynamic environment');
  const scopes = (payload.scope ?? '').split(' ');
  if (!scopes.includes('user:basic')) throw new Error('authentication incomplete (scope lacks user:basic)');
  return payload;
}

/** Dynamic labels EVM credentials differently across SDKs ('eip155' in tokens from some, 'EVM' in others). */
const EVM_CHAIN_LABELS = new Set(['eip155', 'evm', 'ethereum']);

/** What kinds of credentials a token carries, without any address or email. For diagnosing sign-in. */
export function credentialShapes(claims: DynamicClaims): string {
  const list = (claims.verified_credentials ?? []).map((c) => `${c.format ?? '?'}/${c.chain ?? '-'}/${c.wallet_name ?? '-'}`);
  const keys = Object.keys(claims).sort().join(',');
  return `${list.length ? list.join(', ') : 'none'} (claims: ${keys})`;
}

/** The embedded EVM wallet from the token's verified credentials, lowercase, if any. */
export function evmWalletFrom(claims: DynamicClaims): `0x${string}` | undefined {
  const evm = (claims.verified_credentials ?? []).filter(
    (c) => c.format === 'blockchain' && /^0x[0-9a-fA-F]{40}$/.test(c.address ?? '') && (!c.chain || EVM_CHAIN_LABELS.has(c.chain.toLowerCase())),
  );
  const preferred = evm.find((c) => /dynamic|waas|embedded/i.test(`${c.wallet_name} ${c.wallet_provider}`)) ?? evm[0];
  return preferred?.address?.toLowerCase() as `0x${string}` | undefined;
}
