/**
 * EIP-712 typed data for the deployed SideQuest contracts (integration guide, section 9). Every domain is
 * { name, version: '1', chainId: 5042002, verifyingContract: <that contract> }, and a signature is only
 * valid for the contract it was made for. All timestamps are unix seconds.
 */
export const EIP712_VERSION = '1';

export const EIP712_DOMAIN_NAMES = {
  PaymentVault: 'SideQuest PaymentVault',
  DepositEscrow: 'SideQuest DepositEscrow',
  MerchantBilling: 'SideQuest MerchantBilling',
  QuestRegistry: 'SideQuest QuestRegistry',
  QuestVault: 'SideQuest QuestVault',
  CompletionAttestor: 'SideQuest CompletionAttestor',
} as const;
export type SignableContract = keyof typeof EIP712_DOMAIN_NAMES;

export const EIP712_TYPES = {
  PayQuote: [
    { name: 'orderRef', type: 'bytes32' }, { name: 'payer', type: 'address' }, { name: 'amount', type: 'uint256' },
    { name: 'merchantCommitment', type: 'bytes32' }, { name: 'feeBps', type: 'uint16' }, { name: 'autoReleaseAt', type: 'uint64' },
    { name: 'expiresAt', type: 'uint64' }, { name: 'nonce', type: 'uint256' },
  ],
  ReleaseAttestation: [
    { name: 'paymentId', type: 'bytes32' }, { name: 'merchant', type: 'address' }, { name: 'salt', type: 'bytes32' },
    { name: 'merchantRef', type: 'bytes32' }, { name: 'payerUsername', type: 'string' }, { name: 'encryptedRef', type: 'bytes' },
    { name: 'deadline', type: 'uint64' }, { name: 'nonce', type: 'uint256' },
  ],
  RefundAttestation: [
    { name: 'paymentId', type: 'bytes32' }, { name: 'reason', type: 'bytes32' }, { name: 'deadline', type: 'uint64' }, { name: 'nonce', type: 'uint256' },
  ],
  InvoicePermit: [
    { name: 'merchantRef', type: 'bytes32' }, { name: 'invoiceRef', type: 'bytes32' }, { name: 'month', type: 'uint32' }, { name: 'tier', type: 'uint8' },
    { name: 'amount', type: 'uint256' }, { name: 'payer', type: 'address' }, { name: 'deadline', type: 'uint64' },
  ],
  BookingTerms: [
    { name: 'bookingRef', type: 'bytes32' }, { name: 'customer', type: 'address' }, { name: 'merchant', type: 'address' },
    { name: 'payment', type: 'uint128' }, { name: 'deposit', type: 'uint128' }, { name: 'startsAt', type: 'uint64' }, { name: 'endsAt', type: 'uint64' },
    { name: 'freeCancelUntil', type: 'uint64' }, { name: 'lateCancelRefundBps', type: 'uint16' }, { name: 'damageCapBps', type: 'uint16' },
    { name: 'merchantDeadline', type: 'uint64' }, { name: 'feeBps', type: 'uint16' }, { name: 'expiresAt', type: 'uint64' },
  ],
  CreatePermit: [
    { name: 'creator', type: 'address' }, { name: 'tier', type: 'uint8' }, { name: 'detailsHash', type: 'bytes32' }, { name: 'payoutModel', type: 'uint8' },
    { name: 'maxWinners', type: 'uint32' }, { name: 'rankSplitHash', type: 'bytes32' }, { name: 'modelParamsHash', type: 'bytes32' },
    { name: 'entryFee', type: 'uint128' }, { name: 'prizePool', type: 'uint128' }, { name: 'deposit', type: 'uint128' }, { name: 'creationFee', type: 'uint128' },
    { name: 'joinOpensAt', type: 'uint64' }, { name: 'endsAt', type: 'uint64' }, { name: 'settleWindow', type: 'uint64' },
    { name: 'sponsor', type: 'address' }, { name: 'nonce', type: 'uint256' }, { name: 'deadline', type: 'uint64' },
  ],
  JoinPermit: [
    { name: 'player', type: 'address' }, { name: 'questId', type: 'uint256' }, { name: 'nonce', type: 'uint256' }, { name: 'deadline', type: 'uint64' },
  ],
  CompletionAttestation: [
    { name: 'questId', type: 'uint256' }, { name: 'player', type: 'address' }, { name: 'finishedAt', type: 'uint64' },
    { name: 'rank', type: 'uint32' }, { name: 'nonce', type: 'uint256' }, { name: 'deadline', type: 'uint64' },
  ],
} as const;
export type Eip712PrimaryType = keyof typeof EIP712_TYPES;

/** Which contract's domain each message type is signed for. The signer refuses any other pairing. */
export const EIP712_TYPE_DOMAIN: Record<Eip712PrimaryType, SignableContract> = {
  PayQuote: 'PaymentVault',
  ReleaseAttestation: 'PaymentVault',
  RefundAttestation: 'PaymentVault',
  InvoicePermit: 'MerchantBilling',
  BookingTerms: 'DepositEscrow',
  CreatePermit: 'QuestRegistry',
  JoinPermit: 'QuestVault',
  CompletionAttestation: 'CompletionAttestor',
};

/** Longest validity the signer accepts for any signed message (expiresAt / deadline), in seconds. */
export const MAX_SIGNATURE_LIFETIME_S = 30 * 60;

/** PaymentVault.payments(id).status and DepositEscrow.bookings(ref).status enums. */
export const VAULT_PAYMENT_STATUS = ['None', 'Held', 'Released', 'Refunded'] as const;
export const ESCROW_BOOKING_STATUS = ['None', 'Funded', 'Accepted', 'Declined', 'Cancelled', 'Completed', 'Reclaimed'] as const;

/** Plain-language messages for the contracts' custom errors (viem decodes them by name). */
export const CONTRACT_ERROR_MESSAGES: Record<string, string> = {
  Expired: 'This quote has expired. Start the order again for a fresh price.',
  InvalidFeeBps: 'The platform fee changed since this quote. Start the order again.',
  InvalidNonce: 'This quote was already used.',
  InvalidStatus: 'This order is no longer in a state that allows that.',
  CommitmentMismatch: 'The payout details do not match this order.',
  ReleaseNotReady: 'This payment cannot be released yet.',
  NothingToClaim: 'There is nothing to withdraw.',
  ProtocolPaused: 'SideQuest payments are paused right now. Nothing was charged. Try again later.',
  InvalidVerifierSignature: 'SideQuest could not authorise this payment yet. Nothing was charged.',
  NotRole: 'This wallet is not allowed to do that.',
  Soulbound: 'Receipts cannot be transferred.',
  InsolventQuest: 'This quest cannot cover the refunds. Contact support.',
};

export function contractErrorMessage(err: unknown): string {
  const text = err instanceof Error ? `${err.message} ${(err as { shortMessage?: string }).shortMessage ?? ''}` : String(err);
  for (const [name, msg] of Object.entries(CONTRACT_ERROR_MESSAGES)) if (new RegExp(`\\b${name}\\b`).test(text)) return msg;
  if (/user rejected|denied/i.test(text)) return 'You cancelled in your wallet. Nothing was sent.';
  if (/insufficient funds|exceeds balance/i.test(text)) return 'Not enough USDC in your wallet for this and the network fee.';
  return (err as { shortMessage?: string }).shortMessage ?? (err instanceof Error ? err.message : 'The transaction failed.');
}
