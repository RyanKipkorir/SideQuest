import type { components } from '@sidequest/shared/api';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuthToken } from '@/hooks/use-server-profile';
import { ApiError } from '@/hooks/use-social';
import type { WalletAccount } from '@dynamic-labs-sdk/client';
import type { Address } from 'viem';
import { api } from '@/services/api';
import { cancelBookingOnChain, readClaimable, refundOnChain, withdrawOnChain } from '@/services/order-payments';

export type Order = components['schemas']['OrderView'];

async function unwrap<T>(p: Promise<{ data?: T; error?: unknown; response: Response }>): Promise<T> {
  const { data, error, response } = await p;
  if (!response.ok) throw new ApiError(response.status, error);
  return data as T;
}

const newKey = () => `ord-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

/** LIVE: your orders and bookings. Polls while any is still moving. */
export function useOrders() {
  const token = useAuthToken();
  return useQuery({
    queryKey: ['orders', token],
    enabled: !!token,
    queryFn: () => unwrap(api.GET('/v1/orders')),
    refetchInterval: (q) =>
      q.state.data?.some((o) => ['awaiting_payment', 'paid', 'accepted', 'ready', 'active', 'needs_review'].includes(o.status)) ? 10_000 : false,
  });
}

/**
 * Locks a quote (10 minutes). Nothing is paid here. One idempotency key per checkout, so a retry after
 * a network error returns the same order instead of a second one.
 */
export function useCreateOrder() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ key, ...body }: { key: string; listingId: string; optionId?: string; quantity?: number; startsAt?: string; endsAt?: string; note?: string }) =>
      unwrap(api.POST('/v1/orders', { body: { ...body, quantity: body.quantity ?? 1 }, params: { header: { 'Idempotency-Key': key } } })),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['orders'] }),
  });
}
export { newKey as newOrderKey };

/** SIMULATED payment: only for orders the API created without a payment contract. No funds move. */
export function useSimulatePayment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => unwrap(api.POST('/v1/orders/{id}/simulate-payment', { params: { path: { id } } })),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['orders'] }),
  });
}

export function useCancelOrder() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => unwrap(api.POST('/v1/orders/{id}/cancel', { params: { path: { id } } })),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['orders'] }),
  });
}

export const ORDER_STATUS_LABEL: Record<Order['status'], string> = {
  awaiting_payment: 'Waiting for payment',
  paid: 'Paid · waiting for the business',
  accepted: 'Accepted',
  ready: 'Ready for pick-up',
  active: 'Checked in',
  completed: 'Completed',
  declined: 'Declined · refund due',
  cancelled: 'Cancelled',
  expired: 'Quote expired',
  needs_review: 'Payment under review',
};

export type ChainConfig = components['schemas']['ChainConfig'];

/** LIVE: contract addresses and whether SideQuest payments are paused (Authority.paused). Public. */
export function useChainConfig() {
  return useQuery({
    queryKey: ['chain-config'],
    queryFn: () => unwrap(api.GET('/v1/chain/config')),
    staleTime: 15_000,
    refetchInterval: 60_000,
  });
}

/** LIVE: USDC waiting for this wallet in the PaymentVault and DepositEscrow (refunds and returned deposits). */
export function useClaimable(owner: string | undefined) {
  const cfg = useChainConfig();
  const c = cfg.data?.contracts;
  return useQuery({
    queryKey: ['claimable', owner, c?.paymentVault, c?.depositEscrow],
    enabled: !!owner && !!c && (!!c.paymentVault || !!c.depositEscrow),
    queryFn: () => readClaimable(owner as Address, { vault: (c!.paymentVault ?? null) as Address | null, escrow: (c!.depositEscrow ?? null) as Address | null }),
    refetchInterval: 30_000,
  });
}

/** LIVE, MOVES FUNDS (to you): withdraw your balance from one contract. Called only from a confirm step. */
export function useWithdraw() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ walletAccount, contract, which }: { walletAccount: WalletAccount; contract: string; which: 'vault' | 'escrow' }) =>
      withdrawOnChain(walletAccount, contract as Address, which),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['claimable'] }),
  });
}

/** LIVE: a declined on-chain purchase. Gets a fresh RefundAttestation and submits it from your wallet. */
export function useClaimRefund() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ walletAccount, orderId }: { walletAccount: WalletAccount; orderId: string }) => {
      const att = await unwrap(api.POST('/v1/orders/{id}/refund-attestation', { params: { path: { id: orderId } } }));
      return refundOnChain(walletAccount, att);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['claimable'] });
      qc.invalidateQueries({ queryKey: ['orders'] });
    },
  });
}

/** LIVE, on-chain bookings: DepositEscrow.cancel from your wallet. */
export function useCancelBookingOnChain() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ walletAccount, order }: { walletAccount: WalletAccount; order: Order }) => cancelBookingOnChain(walletAccount, order),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['claimable'] });
      qc.invalidateQueries({ queryKey: ['orders'] });
    },
  });
}
