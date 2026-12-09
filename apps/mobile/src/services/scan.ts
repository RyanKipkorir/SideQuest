import { router } from 'expo-router';
import { isAddress, type Address } from 'viem';

/**
 * Bridge between a screen that wants a QR result and the full-screen /scan route.
 * requestScan() opens the camera and resolves with the raw text, or null if the user backs out.
 */
let pending: ((value: string | null) => void) | null = null;

export function requestScan(): Promise<string | null> {
  pending?.(null);
  return new Promise((resolve) => {
    pending = resolve;
    router.push('/scan');
  });
}

/** Called by the scan route. Safe to call more than once; only the first result is delivered. */
export function deliverScan(value: string | null) {
  const resolve = pending;
  pending = null;
  resolve?.(value);
}

export type ScannedPayment = { address: Address; amount?: string };

/**
 * Accepts the common payment QR shapes and never trusts them blindly — the result only pre-fills
 * the Send form, which still needs review and explicit confirmation:
 *  - a raw 0x address
 *  - EIP-681 `ethereum:0xabc…@5042002?value=…`
 *  - a payment link with `recipient=` and optional `amount=` query params
 */
export function parsePaymentQr(raw: string): ScannedPayment | null {
  const text = raw.trim();
  if (isAddress(text)) return { address: text };

  const eip681 = /^ethereum:(?:pay-)?(0x[0-9a-fA-F]{40})/.exec(text);
  if (eip681 && isAddress(eip681[1])) return { address: eip681[1] as Address };

  const query = text.includes('?') ? text.slice(text.indexOf('?') + 1) : '';
  if (query) {
    const params = new URLSearchParams(query);
    const recipient = params.get('recipient') ?? params.get('address');
    const amount = params.get('amount') ?? undefined;
    if (recipient && isAddress(recipient)) {
      const valid = amount && /^\d+(\.\d{1,6})?$/.test(amount) && Number(amount) > 0 && Number(amount) <= 10_000;
      return { address: recipient, amount: valid ? amount : undefined };
    }
  }
  return null;
}
