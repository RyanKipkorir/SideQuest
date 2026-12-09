import { ServiceUnavailableException } from '@nestjs/common';
import type { Hex } from 'viem';
import { paymentsConfig } from './payments.config';

/**
 * Signs EIP-712 quotes and attestations with the verifier key, which lives in a remote signer
 * (KMS, HSM or a separate signing service), never in this API. The verifier can only attest; the
 * contracts do not let it move funds anywhere except to the parties the payer already committed to.
 *
 * Protocol (kept small so any signer can implement it): POST VERIFIER_SIGNER_URL with
 * `{ typedData }` (viem's signTypedData parameters) and an `Authorization: Bearer VERIFIER_SIGNER_TOKEN`
 * header; the signer answers `{ signature }`.
 */
export async function signTypedDataRemote(typedData: Record<string, unknown>): Promise<Hex> {
  const url = paymentsConfig.signerUrl();
  if (!url) throw new ServiceUnavailableException('No verifier signer is configured.');
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(process.env.VERIFIER_SIGNER_TOKEN ? { authorization: `Bearer ${process.env.VERIFIER_SIGNER_TOKEN}` } : {}),
    },
    body: JSON.stringify({ typedData }, (_k, v) => (typeof v === 'bigint' ? v.toString() : v)),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new ServiceUnavailableException('The verifier signer did not answer. Try again shortly.');
  const { signature } = (await res.json()) as { signature?: string };
  if (!signature || !/^0x[0-9a-fA-F]{130}$/.test(signature)) throw new ServiceUnavailableException('The verifier signer returned a bad signature.');
  return signature as Hex;
}
