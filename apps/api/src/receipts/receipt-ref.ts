import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

/**
 * The encrypted transaction id stored in a receipt NFT.
 *
 * A receipt shows the merchant "@username paid for order X", never the payer's wallet, and shows the
 * player the merchant's name, never its payout wallet. The payment transaction itself is kept in the
 * receipt only in encrypted form, so neither side can look the other up on a block explorer from
 * the receipt. Only SideQuest (for support and disputes) and, through the API, the receipt's owner
 * can open it.
 *
 * AES-256-GCM with a random 96-bit IV: the same hash encrypts differently every time, so the
 * ciphertext cannot be matched against the public list of Arc transactions. The receipt's chain,
 * contract and token id are bound in as associated data, so a ref cannot be copied to another
 * receipt. The key comes from RECEIPT_REF_KEY and never leaves the API.
 *
 * Format: "v1." + base64url(iv ‖ ciphertext ‖ tag).
 */
const VERSION = 'v1';
const IV_BYTES = 12;
const TAG_BYTES = 16;

export interface ReceiptBinding {
  chainId: number;
  /** CompletionReceipt / PaymentReceipt contract address. */
  contract: string;
  tokenId: bigint | string;
}

function aad(b: ReceiptBinding): Buffer {
  return Buffer.from(`${b.chainId}:${b.contract.toLowerCase()}:${b.tokenId.toString()}`, 'utf8');
}

export function encryptReceiptRef(txHash: string, binding: ReceiptBinding, key: Buffer): string {
  if (key.length !== 32) throw new Error('receipt key must be 32 bytes');
  if (!/^0x[0-9a-fA-F]{64}$/.test(txHash)) throw new Error('not a transaction hash');
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(aad(binding));
  const body = Buffer.concat([cipher.update(Buffer.from(txHash.slice(2).toLowerCase(), 'hex')), cipher.final()]);
  return `${VERSION}.${Buffer.concat([iv, body, cipher.getAuthTag()]).toString('base64url')}`;
}

/** Throws if the ref was altered, belongs to another receipt, or was made with another key. */
export function decryptReceiptRef(ref: string, binding: ReceiptBinding, key: Buffer): string {
  const [version, payload] = ref.split('.');
  if (version !== VERSION || !payload) throw new Error('unknown receipt ref format');
  const raw = Buffer.from(payload, 'base64url');
  if (raw.length !== IV_BYTES + 32 + TAG_BYTES) throw new Error('receipt ref has the wrong length');
  const decipher = createDecipheriv('aes-256-gcm', key, raw.subarray(0, IV_BYTES));
  decipher.setAAD(aad(binding));
  decipher.setAuthTag(raw.subarray(raw.length - TAG_BYTES));
  const plain = Buffer.concat([decipher.update(raw.subarray(IV_BYTES, raw.length - TAG_BYTES)), decipher.final()]);
  return `0x${plain.toString('hex')}`;
}

/**
 * Compact form for PaymentVault.releaseWithAttestation's `encryptedRef` (at most 64 bytes on chain):
 * iv ‖ ciphertext ‖ tag = 60 bytes, bound to the chain and payment id (the receipt's token id is not known
 * before it is minted). Opaque to the contract; only the API can open it, for the receipt's owner.
 */
export function encryptPaymentRef(txHash: string, binding: { chainId: number; paymentId: string }, key: Buffer): `0x${string}` {
  if (key.length !== 32) throw new Error('receipt key must be 32 bytes');
  if (!/^0x[0-9a-fA-F]{64}$/.test(txHash)) throw new Error('not a transaction hash');
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(`${binding.chainId}:payment:${binding.paymentId.toLowerCase()}`, 'utf8'));
  const body = Buffer.concat([cipher.update(Buffer.from(txHash.slice(2).toLowerCase(), 'hex')), cipher.final()]);
  return `0x${Buffer.concat([iv, body, cipher.getAuthTag()]).toString('hex')}`;
}

export function decryptPaymentRef(ref: string, binding: { chainId: number; paymentId: string }, key: Buffer): string {
  const raw = Buffer.from(ref.replace(/^0x/, ''), 'hex');
  if (raw.length !== IV_BYTES + 32 + TAG_BYTES) throw new Error('payment ref has the wrong length');
  const decipher = createDecipheriv('aes-256-gcm', key, raw.subarray(0, IV_BYTES));
  decipher.setAAD(Buffer.from(`${binding.chainId}:payment:${binding.paymentId.toLowerCase()}`, 'utf8'));
  decipher.setAuthTag(raw.subarray(raw.length - TAG_BYTES));
  return `0x${Buffer.concat([decipher.update(raw.subarray(IV_BYTES, raw.length - TAG_BYTES)), decipher.final()]).toString('hex')}`;
}
