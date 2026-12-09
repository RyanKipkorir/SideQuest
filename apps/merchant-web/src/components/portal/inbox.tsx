'use client';
import { CheckmarkCircle02Icon, InboxIcon } from '@hugeicons/core-free-icons';
import { MERCHANT_ORDER_ACTIONS, canMerchantAct, formatUsdc, fromMinorUnits, type MerchantOrderAction } from '@sidequest/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as React from 'react';
import { Icon, SimulatedTag, cn } from '@/components/ui';
import { claimable, escrow, vault, withdraw } from '@/lib/chain-actions';
import { dynamicClient } from '@/lib/dynamic-client';
import { Button, Card, ErrorNote, Input, api, unwrap, useAuthToken, type MyMerchant, type Schemas } from './kit';

type Order = Schemas['OrderView'];

const STATUS: Record<Order['status'], { label: string; tone: string }> = {
  awaiting_payment: { label: 'Awaiting payment', tone: 'bg-muted' },
  paid: { label: 'New · paid', tone: 'bg-primary text-primary-foreground' },
  accepted: { label: 'Accepted', tone: 'bg-secondary text-secondary-foreground' },
  ready: { label: 'Ready', tone: 'bg-secondary text-secondary-foreground' },
  active: { label: 'Checked in', tone: 'bg-secondary text-secondary-foreground' },
  completed: { label: 'Completed', tone: 'bg-success/15 text-success' },
  declined: { label: 'Declined', tone: 'bg-destructive/10 text-destructive' },
  cancelled: { label: 'Cancelled', tone: 'bg-muted' },
  expired: { label: 'Expired', tone: 'bg-muted' },
  needs_review: { label: 'Needs review', tone: 'bg-warning/15 text-warning' },
};

const ACTION_LABEL: Record<MerchantOrderAction, (o: Order) => string> = {
  accept: (o) => (o.kind === 'booking' ? 'Confirm booking' : 'Accept'),
  ready: () => 'Mark ready',
  check_in: (o) => (o.title ? 'Checked in / picked up' : 'Checked in'),
  complete: (o) => (o.kind === 'booking' ? 'Checked out / returned' : 'Handed over'),
  decline: () => 'Decline and refund',
  accept_late: () => 'Accept late payment',
};

/**
 * Near-real-time inbox: an authenticated server-sent-events stream (fetch + reader, since EventSource
 * cannot send the Authorization header), with 15-second polling as the fallback.
 */
function useInboxStream(onChange: () => void) {
  const token = useAuthToken();
  const [live, setLive] = React.useState(false);
  React.useEffect(() => {
    if (!token) return;
    const ctrl = new AbortController();
    (async () => {
      try {
        const res = await fetch(`${process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3000'}/v1/merchant/orders/stream`, {
          headers: { authorization: `Bearer ${dynamicClient.token}`, accept: 'text/event-stream' },
          signal: ctrl.signal,
        });
        if (!res.ok || !res.body) return;
        setLive(true);
        const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
        let buf = '';
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += value;
          const events = buf.split('\n\n');
          buf = events.pop() ?? '';
          if (events.some((e) => e.includes('event: orders'))) onChange();
        }
      } catch {
        /* aborted or offline: polling keeps the inbox fresh */
      } finally {
        setLive(false);
      }
    })();
    return () => ctrl.abort();
  }, [token, onChange]);
  return live;
}

export function InboxSection({ m }: { m: MyMerchant }) {
  const token = useAuthToken();
  const qc = useQueryClient();
  const [scope, setScope] = React.useState<'open' | 'all'>('open');
  const orders = useQuery({
    queryKey: ['merchant-orders', token, scope],
    enabled: !!token,
    refetchInterval: 15_000,
    queryFn: () => unwrap(api.GET('/v1/merchant/orders', { params: { query: { scope } } })),
  });
  const refresh = React.useCallback(() => void qc.invalidateQueries({ queryKey: ['merchant-orders'] }), [qc]);
  const live = useInboxStream(refresh);

  const list = orders.data ?? [];
  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-3 font-heading text-4xl font-black tracking-tight">
            <Icon icon={InboxIcon} size={30} /> Inbox
          </h1>
          <p className="mt-2 text-muted-foreground">Orders, reservations and rentals for {m.merchant.name}.</p>
        </div>
        <div className="flex items-center gap-2 text-sm">
          <span className={cn('size-2 rounded-full', live ? 'bg-success' : 'bg-muted-foreground')} />
          {live ? 'Live' : 'Refreshing every 15 s'}
          <select className="ml-3 h-9 rounded-full border border-border bg-card px-3" value={scope} onChange={(e) => setScope(e.target.value as 'open' | 'all')}>
            <option value="open">Open</option>
            <option value="all">All</option>
          </select>
        </div>
      </div>

      {m.role !== 'staff' && m.merchant.payoutWallet ? <WithdrawCard payout={m.merchant.payoutWallet ?? null} /> : null}
      {orders.error ? <ErrorNote error={orders.error} /> : null}
      {orders.isLoading ? <p className="text-muted-foreground">Loading orders…</p> : null}
      {!orders.isLoading && !list.length ? (
        <Card className="grid place-items-center py-12 text-center">
          <Icon icon={CheckmarkCircle02Icon} size={28} />
          <p className="mt-3 font-semibold">{scope === 'open' ? 'Nothing waiting' : 'No orders yet'}</p>
          <p className="mt-1 max-w-sm text-sm text-muted-foreground">New paid orders and bookings appear here within seconds.</p>
        </Card>
      ) : null}
      <div className="grid gap-3">
        {list.map((o) => (
          <OrderCard key={o.id} o={o} canDecline={m.role !== 'staff'} payout={m.merchant.payoutWallet ?? null} />
        ))}
      </div>
    </div>
  );
}

/**
 * LIVE, Arc Testnet: payouts wait in the PaymentVault / DepositEscrow until the business withdraws them to
 * its payout wallet. Owners and managers only; confirm first.
 */
function WithdrawCard({ payout }: { payout: string }) {
  const qc = useQueryClient();
  const cfg = useQuery({ queryKey: ['chain-config'], queryFn: () => unwrap(api.GET('/v1/chain/config')), staleTime: 15_000 });
  const c = cfg.data?.contracts;
  const bal = useQuery({
    queryKey: ['claimable', payout, c?.paymentVault, c?.depositEscrow],
    enabled: !!c && (!!c.paymentVault || !!c.depositEscrow),
    refetchInterval: 30_000,
    queryFn: () => claimable(payout, { vault: c?.paymentVault, escrow: c?.depositEscrow }),
  });
  const run = useMutation({
    mutationFn: ({ contract, which }: { contract: string; which: 'vault' | 'escrow' }) => withdraw(payout, contract, which),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['claimable'] }),
  });
  const rows = [
    { which: 'vault' as const, label: 'Order payouts', contract: c?.paymentVault, amount: bal.data?.vault ?? 0n },
    { which: 'escrow' as const, label: 'Booking payouts and damage claims', contract: c?.depositEscrow, amount: bal.data?.escrow ?? 0n },
  ].filter((r) => r.contract && r.amount > 0n);
  return (
    <>
      {cfg.data?.paused ? (
        <p className="rounded-input bg-warning/10 p-3 text-sm">SideQuest payments are paused: customers cannot pay right now. Releases, refunds and withdrawals still work.</p>
      ) : null}
      {rows.length ? (
        <Card className="grid gap-2">
          <p className="font-semibold">Ready to withdraw to {payout.slice(0, 6)}…{payout.slice(-4)}</p>
          {rows.map((r) => (
            <div key={r.which} className="flex flex-wrap items-center justify-between gap-3">
              <span>
                <span className="font-heading text-lg font-black">{formatUsdc(r.amount)} USDC</span> <span className="text-sm text-muted-foreground">{r.label}</span>
              </span>
              <Button
                loading={run.isPending && run.variables?.which === r.which}
                onClick={() => window.confirm(`Withdraw ${formatUsdc(r.amount)} USDC from the SideQuest contract to your payout wallet? A small USDC network fee applies.`) && run.mutate({ contract: r.contract!, which: r.which })}
              >
                Withdraw
              </Button>
            </div>
          ))}
          {run.error ? <ErrorNote error={run.error} /> : null}
        </Card>
      ) : null}
    </>
  );
}

function OrderCard({ o, canDecline, payout }: { o: Order; canDecline: boolean; payout: string | null }) {
  const qc = useQueryClient();
  const [damage, setDamage] = React.useState('');
  const [reason, setReason] = React.useState('');
  const onChain = o.payment.mode === 'chain';
  const damageMinor = () => BigInt(Math.round(Number(damage || '0') * 1_000_000));
  // On-chain bookings: accept / decline / complete are DepositEscrow calls from the payout wallet; the
  // inbox follows the chain (indexer) a few seconds later. Purchases settle with a verifier attestation.
  const chainStep = useMutation({
    mutationFn: async (step: 'accept' | 'decline' | 'complete' | 'release' | 'refund') => {
      if (!payout) throw new Error('Set up your payout wallet first.');
      if (step === 'accept') return escrow.accept(payout, o.payment.contract!, o.payment.orderRef);
      if (step === 'decline') return escrow.decline(payout, o.payment.contract!, o.payment.orderRef);
      if (step === 'complete') return escrow.complete(payout, o.payment.contract!, o.payment.orderRef, damageMinor());
      const path = step === 'release' ? '/v1/merchant/orders/{id}/release-attestation' : '/v1/merchant/orders/{id}/refund-attestation';
      const att = await unwrap(api.POST(path, { params: { path: { id: o.id } } }));
      return step === 'release' ? vault.release(payout, att) : vault.refund(payout, att);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['merchant-orders'] });
      qc.invalidateQueries({ queryKey: ['claimable'] });
    },
  });
  const CHAIN_CONFIRM: Record<string, string> = {
    accept: 'Confirm this booking on chain from your payout wallet?',
    decline: `Decline and refund the customer ${o.amountUsdc} USDC on chain? This cannot be undone.`,
    complete: `Complete the booking${damage ? ` with a ${damage} USDC damage claim` : ''}? The escrow pays you and returns the rest of the deposit.`,
    release: 'Release this payment to your payout wallet balance?',
    refund: `Refund ${o.amountUsdc} USDC to the customer now?`,
  };
  const runChain = (step: 'accept' | 'decline' | 'complete' | 'release' | 'refund') => window.confirm(CHAIN_CONFIRM[step]) && chainStep.mutate(step);
  const act = useMutation({
    mutationFn: (action: MerchantOrderAction) =>
      onChain && o.kind === 'booking' && (action === 'accept' || action === 'decline' || action === 'complete')
        ? (runChain(action), Promise.resolve(null))
        : unwrap(
        api.POST('/v1/merchant/orders/{id}/actions', {
          params: { path: { id: o.id } },
          body: {
            action,
            ...(action === 'complete' && o.kind === 'booking' && damage ? { damageClaimMinor: String(Math.round(Number(damage) * 1_000_000)) } : {}),
            ...(action === 'decline' && reason ? { reason } : {}),
          },
        }),
      ),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['merchant-orders'] }),
  });
  const actions = (Object.keys(MERCHANT_ORDER_ACTIONS) as MerchantOrderAction[]).filter(
    (a) => canMerchantAct(a, o.status, o.kind) && (a !== 'decline' || canDecline),
  );
  const s = STATUS[o.status];
  const capUsdc = o.damageCapPct != null ? (Number(o.depositMinor) * o.damageCapPct) / 100 / 1_000_000 : 0;

  return (
    <Card className="grid gap-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-semibold">{o.title} {o.quantity > 1 ? `× ${o.quantity}` : ''}</p>
          <p className="text-sm text-muted-foreground">
            @{o.customerUsername ?? 'player'} · {o.locationName} · {new Date(o.createdAt).toLocaleString()}
          </p>
          {o.startsAt ? (
            <p className="text-sm">
              {new Date(o.startsAt).toLocaleString()} → {o.endsAt ? new Date(o.endsAt).toLocaleString() : ''}
            </p>
          ) : null}
          {o.note ? <p className="mt-1 text-sm italic">“{o.note}”</p> : null}
        </div>
        <div className="flex flex-col items-end gap-1">
          <span className={cn('rounded-full px-3 py-1 text-xs font-semibold', s.tone)}>{s.label}</span>
          <span className="font-heading text-lg font-black">{o.amountUsdc} USDC</span>
          {o.currency === 'KES' ? <span className="text-xs text-muted-foreground">{fromMinorUnits(o.subtotalMinor, 'KES')} KES at {o.rate}</span> : null}
          {o.depositMinor !== '0' ? <span className="text-xs text-muted-foreground">incl. {formatUsdc(o.depositMinor)} deposit</span> : null}
          {o.payment.mode === 'simulated' ? <SimulatedTag>Simulated payment</SimulatedTag> : null}
        </div>
      </div>
      {o.reviewReason ? <p className="rounded-input bg-warning/10 p-3 text-sm">{o.reviewReason}</p> : null}
      {o.refundMinor !== '0' ? <p className="text-sm text-muted-foreground">Refund to customer: {formatUsdc(o.refundMinor)} USDC</p> : null}
      {actions.length ? (
        <div className="flex flex-wrap items-center gap-2">
          {actions.includes('complete') && o.kind === 'booking' ? (
            <Input
              className="h-11 w-48"
              placeholder={`Damage claim, max ${capUsdc} USDC`}
              inputMode="decimal"
              value={damage}
              onChange={(e) => setDamage(e.target.value.replace(/[^\d.]/g, ''))}
            />
          ) : null}
          {actions.includes('decline') ? (
            <Input className="h-11 w-48" placeholder="Reason (optional)" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={280} />
          ) : null}
          {actions.map((a) => (
            <Button key={a} variant={a === 'decline' ? 'danger' : a === actions[0] ? 'primary' : 'outline'} loading={act.isPending && act.variables === a} onClick={() => act.mutate(a)}>
              {ACTION_LABEL[a](o)}
            </Button>
          ))}
        </div>
      ) : null}
      {onChain && o.kind === 'purchase' && o.chainState === 'held' && (o.status === 'completed' || o.status === 'declined') && canDecline ? (
        <div className="flex flex-wrap items-center gap-2">
          {o.status === 'completed' ? (
            <Button loading={chainStep.isPending} onClick={() => runChain('release')}>Release payment</Button>
          ) : (
            <Button variant="danger" loading={chainStep.isPending} onClick={() => runChain('refund')}>Send refund now</Button>
          )}
          <span className="text-xs text-muted-foreground">Held in the SideQuest vault until released. Anyone can release it after the auto-release time.</span>
        </div>
      ) : null}
      {onChain && o.chainState ? <p className="text-xs text-muted-foreground">On chain: {o.chainState}</p> : null}
      {act.error ? <ErrorNote error={act.error} /> : null}
      {chainStep.error ? <ErrorNote error={chainStep.error} /> : null}
    </Card>
  );
}
