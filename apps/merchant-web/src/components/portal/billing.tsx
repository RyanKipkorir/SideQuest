'use client';
import { Alert02Icon, CheckmarkCircle02Icon, Invoice01Icon, Wallet01Icon } from '@hugeicons/core-free-icons';
import { formatUsdc } from '@sidequest/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as React from 'react';
import type { Address } from 'viem';
import { Icon, cn } from '@/components/ui';
import { billing as billingContract } from '@/lib/chain-actions';
import { sendUsdcFee, walletAccountFor } from '@/lib/dynamic-client';
import { Button, Card, ErrorNote, Field, Input, api, shortAddress, unwrap, useAuthToken, type MyMerchant, type Schemas } from './kit';

type Billing = Schemas['Billing'];
type Invoice = Schemas['InvoiceView'];

const EXPLORER = 'https://testnet.arcscan.app/tx/';

export function useBilling() {
  const token = useAuthToken();
  return useQuery({ queryKey: ['billing', token], enabled: !!token, queryFn: () => unwrap(api.GET('/v1/merchant/billing')) });
}

type FeeRequest = { purpose: 'registration' | 'subscription'; invoiceId?: string; amountMinor: string; label: string };

/**
 * Two steps on purpose: the first click only shows what will happen (amount, from, to, network); the
 * transfer is sent only after "Confirm and send". If sending worked but recording failed, the hash
 * stays on screen and can be submitted again.
 */
function PayFee({ m, billing, fee }: { m: MyMerchant; billing: Billing; fee: FeeRequest }) {
  const qc = useQueryClient();
  const [confirming, setConfirming] = React.useState(false);
  const [sentHash, setSentHash] = React.useState<string>();
  const [manualHash, setManualHash] = React.useState('');
  const from = m.merchant.payoutWallet;
  const canSend = !!from && !!walletAccountFor(from);

  const record = useMutation({
    mutationFn: (txHash: string) => unwrap(api.POST('/v1/merchant/billing/payments', { body: { purpose: fee.purpose, invoiceId: fee.invoiceId, txHash } })),
    onSuccess: () => {
      setConfirming(false);
      qc.invalidateQueries({ queryKey: ['merchant'] });
      qc.invalidateQueries({ queryKey: ['billing'] });
    },
  });
  const send = useMutation({
    mutationFn: async () => {
      if (!from) throw new Error('Missing payout wallet.');
      let hash: string;
      if (billing.billingContract) {
        // MerchantBilling: approve exactly the fee, then payRegistration / payInvoice (verifier-signed permit).
        if (fee.purpose === 'registration') {
          hash = await billingContract.payRegistration(from, billing.billingContract, billing.merchantRef, BigInt(fee.amountMinor));
        } else {
          const permit = await unwrap(api.POST('/v1/merchant/billing/invoices/{id}/permit', { params: { path: { id: fee.invoiceId! } } }));
          if (BigInt(permit.permit.amount) !== BigInt(fee.amountMinor)) throw new Error('The invoice amount changed. Reload billing.');
          hash = await billingContract.payInvoice(from, permit);
        }
      } else {
        if (!billing.treasuryAddress) throw new Error('Missing treasury.');
        hash = await sendUsdcFee(from, billing.treasuryAddress as Address, BigInt(fee.amountMinor));
      }
      setSentHash(hash);
      return hash;
    },
    onSuccess: (hash) => record.mutate(hash),
  });

  if (!billing.treasuryAddress && !billing.billingContract) {
    return <p className="text-sm text-muted-foreground">Fees cannot be paid yet: the SideQuest treasury is not configured on the server.</p>;
  }
  if (!from) return <p className="text-sm text-muted-foreground">Set up your business wallet first (Business &amp; wallet).</p>;

  return (
    <div className="grid gap-3">
      {!confirming ? (
        <div className="flex flex-wrap items-center gap-3">
          <Button icon={Wallet01Icon} onClick={() => setConfirming(true)} disabled={!canSend}>
            Pay {formatUsdc(fee.amountMinor)} USDC
          </Button>
          {!canSend ? <span className="text-xs text-muted-foreground">Only the person who controls {shortAddress(from)} can send from it.</span> : null}
        </div>
      ) : (
        <div className="grid gap-3 rounded-input border border-warning/50 bg-warning/5 p-4">
          <p className="flex items-center gap-2 font-semibold">
            <Icon icon={Alert02Icon} size={18} /> Confirm this payment
          </p>
          <dl className="grid gap-1 text-sm">
            <div className="flex justify-between gap-4"><dt className="text-muted-foreground">For</dt><dd>{fee.label}</dd></div>
            <div className="flex justify-between gap-4"><dt className="text-muted-foreground">Amount</dt><dd className="font-semibold">{formatUsdc(fee.amountMinor)} USDC</dd></div>
            <div className="flex justify-between gap-4"><dt className="text-muted-foreground">From</dt><dd className="font-mono">{shortAddress(from)}</dd></div>
            <div className="flex justify-between gap-4">
              <dt className="text-muted-foreground">{billing.billingContract ? 'To (SideQuest billing contract)' : 'To (SideQuest treasury)'}</dt>
              <dd className="font-mono">{shortAddress(billing.billingContract ?? billing.treasuryAddress ?? "")}</dd>
            </div>
            <div className="flex justify-between gap-4"><dt className="text-muted-foreground">Network</dt><dd>Arc Testnet (test USDC, no real value)</dd></div>
          </dl>
          <p className="text-xs text-muted-foreground">
            {billing.billingContract ? 'Two wallet steps: approve exactly this amount, then pay. ' : ''}A small network fee in USDC is also paid. On-chain payments cannot be reversed.
          </p>
          <div className="flex gap-2">
            <Button loading={send.isPending || record.isPending} onClick={() => send.mutate()}>Confirm and send</Button>
            <Button variant="outline" onClick={() => setConfirming(false)} disabled={send.isPending}>Cancel</Button>
          </div>
        </div>
      )}
      {sentHash ? (
        <p className="text-xs text-muted-foreground">
          Sent: <a className="font-mono text-ring hover:underline" href={EXPLORER + sentHash} target="_blank" rel="noreferrer">{shortAddress(sentHash)}</a>
          {record.isError ? (
            <Button variant="outline" className="ml-2" onClick={() => record.mutate(sentHash)} loading={record.isPending}>Check again</Button>
          ) : null}
        </p>
      ) : null}
      <ErrorNote error={send.error ?? record.error} />
      <details className="text-sm">
        <summary className="cursor-pointer text-muted-foreground">Already sent it another way? Enter the transaction hash</summary>
        <form
          className="mt-2 flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            record.mutate(manualHash.trim());
          }}
        >
          <Field label="Transaction hash">
            <Input value={manualHash} onChange={(e) => setManualHash(e.target.value)} placeholder="0x…" pattern="^0x[0-9a-fA-F]{64}$" required className="w-[min(32rem,80vw)] font-mono" />
          </Field>
          <Button type="submit" variant="outline" loading={record.isPending}>Check on Arc</Button>
        </form>
        <p className="mt-1 text-xs text-muted-foreground">
          {billing.billingContract ? 'It must be a payRegistration / payInvoice call to the SideQuest billing contract for this business.' : 'It must be a USDC transfer on Arc Testnet from your payout wallet to the treasury.'}
        </p>
      </details>
    </div>
  );
}

export function BillingSection({ m }: { m: MyMerchant }) {
  const billing = useBilling();
  if (billing.isLoading) return <p className="text-muted-foreground">Loading billing…</p>;
  if (billing.error || !billing.data) return <ErrorNote error={billing.error} />;
  const b = billing.data;
  const isOwner = m.role === 'owner';
  const unpaid = b.invoices.filter((i) => !i.paidAt);

  return (
    <div className="grid gap-6">
      <Card>
        <h2 className="font-heading text-xl font-black">Registration fee</h2>
        <p className="mt-1 text-sm text-muted-foreground">A one-time {formatUsdc(b.registrationFeeMinor)} USDC. Staff review your business after it is paid.</p>
        <div className="mt-4">
          {b.registrationPaidAt ? (
            <p className="flex items-center gap-2 text-sm font-semibold text-success">
              <Icon icon={CheckmarkCircle02Icon} size={18} /> Paid {new Date(b.registrationPaidAt).toLocaleDateString()}
            </p>
          ) : isOwner ? (
            <PayFee m={m} billing={b} fee={{ purpose: 'registration', amountMinor: b.registrationFeeMinor, label: 'Registration (one time)' }} />
          ) : (
            <p className="text-sm text-muted-foreground">Not paid yet. Only the owner can pay it.</p>
          )}
        </div>
      </Card>

      <Card>
        <h2 className="font-heading text-xl font-black">Your plan</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Plans follow how many customer payments you had last month. You are on <strong className="capitalize">{b.tier}</strong> this month;
          {' '}{b.monthTxCount} payment{b.monthTxCount === 1 ? '' : 's'} so far in {b.month}, which would make next month <strong className="capitalize">{b.projectedTier}</strong>.
        </p>
        <div className="mt-4 grid gap-2 sm:grid-cols-4">
          {b.tiers.map((t, i) => {
            const prevMax = i === 0 ? -1 : b.tiers[i - 1].maxTx ?? 0;
            return (
              <div key={t.tier} className={cn('rounded-input border p-3', t.tier === b.tier ? 'border-primary bg-primary/10' : 'border-border')}>
                <p className="font-heading font-black">{t.label}</p>
                <p className="text-sm">{t.feeMinor === '0' ? 'Free' : `${formatUsdc(t.feeMinor)} USDC / month`}</p>
                <p className="mt-1 text-xs text-muted-foreground">{t.maxTx == null ? `Over ${prevMax.toLocaleString()} payments` : `${(prevMax + 1).toLocaleString()}–${t.maxTx.toLocaleString()} payments`}</p>
              </div>
            );
          })}
        </div>
        <p className="mt-3 text-xs text-muted-foreground">
          Separately, SideQuest keeps 0.3% of each customer payment. Payments are counted from Arc once ordering opens (Phase 3), so until then every business stays on Starter.
        </p>
      </Card>

      <Card>
        <h2 className="flex items-center gap-2 font-heading text-xl font-black"><Icon icon={Invoice01Icon} size={20} /> Invoices</h2>
        {b.invoices.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">No finished months yet.</p> : null}
        {unpaid.some((i) => i.overdue) ? (
          <p className="mt-2 text-sm font-semibold text-destructive">An invoice is overdue, so your business is hidden from the map until it is paid.</p>
        ) : null}
        <ul className="mt-3 grid gap-3">
          {b.invoices.map((inv: Invoice) => (
            <li key={inv.id} className="grid gap-3 rounded-input border border-border p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span className="font-semibold">{inv.month} · <span className="capitalize">{inv.tier}</span> · {inv.txCount} payments</span>
                <span>
                  {inv.amountMinor === '0' ? 'Free' : `${formatUsdc(inv.amountMinor)} USDC`} ·{' '}
                  {inv.paidAt ? <span className="text-success">Paid</span> : <span className={inv.overdue ? 'text-destructive' : ''}>Due {new Date(inv.dueAt).toLocaleDateString()}</span>}
                </span>
              </div>
              {!inv.paidAt && isOwner ? (
                <PayFee m={m} billing={b} fee={{ purpose: 'subscription', invoiceId: inv.id, amountMinor: inv.amountMinor, label: `${inv.month} plan (${inv.tier})` }} />
              ) : null}
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
