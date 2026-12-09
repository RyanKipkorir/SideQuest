'use client';
import { CheckmarkCircle02Icon, Cancel01Icon } from '@hugeicons/core-free-icons';
import { useUser } from '@dynamic-labs-sdk/react-hooks';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as React from 'react';
import { Eyebrow, cn } from '@/components/ui';
import { ApiError, Button, Card, ErrorNote, Input, PortalProviders, StatusBadge, api, shortAddress, unwrap, useAuthToken, type Schemas } from './kit';
import { SignInCard } from './sign-in-card';

type Status = 'pending' | 'approved' | 'suspended';
const FILTERS: { value: Status | ''; label: string }[] = [
  { value: 'pending', label: 'Pending' },
  { value: 'approved', label: 'Approved' },
  { value: 'suspended', label: 'Suspended' },
  { value: '', label: 'All' },
];

export default function AdminApp() {
  return (
    <PortalProviders>
      <main className="mx-auto max-w-5xl px-5 py-10 sm:px-10">
        <Eyebrow>SideQuest staff</Eyebrow>
        <h1 className="mt-2 font-heading text-3xl font-black tracking-tight sm:text-4xl">Merchant approvals</h1>
        <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
          Approved merchants appear on the player map at the next refresh; suspended ones disappear. Every decision and its reason goes to the audit log.
          What to check before approving is still an open decision.
        </p>
        <div className="mt-8">
          <AdminGate />
        </div>
      </main>
    </PortalProviders>
  );
}

function AdminGate() {
  const { data: user, isLoading } = useUser();
  const token = useAuthToken();
  const staff = useQuery({
    queryKey: ['staff', token],
    enabled: !!token,
    queryFn: async () => {
      try {
        return await unwrap(api.GET('/v1/admin/me'));
      } catch (err) {
        if (err instanceof ApiError && err.status === 403) return null;
        throw err;
      }
    },
  });
  if (isLoading) return <p className="text-muted-foreground">Loading…</p>;
  if (!user) return <SignInCard title="Staff sign in" />;
  if (staff.isLoading) return <p className="text-muted-foreground">Checking your access…</p>;
  if (staff.error) return <ErrorNote error={staff.error} />;
  if (!staff.data) return <Card><p className="font-semibold">Staff only</p><p className="mt-1 text-sm text-muted-foreground">This account is not on the SideQuest staff list.</p></Card>;
  return <MerchantQueue />;
}

function MerchantQueue() {
  const token = useAuthToken();
  const [status, setStatus] = React.useState<Status | ''>('pending');
  const merchants = useQuery({
    queryKey: ['admin-merchants', status, token],
    queryFn: () => unwrap(api.GET('/v1/admin/merchants', { params: { query: status ? { status } : {} } })),
  });
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <button
            key={f.label}
            type="button"
            onClick={() => setStatus(f.value)}
            className={cn('h-9 rounded-full border px-4 text-sm font-semibold', status === f.value ? 'border-secondary bg-secondary text-secondary-foreground' : 'border-border bg-card')}
          >
            {f.label}
          </button>
        ))}
      </div>
      <ErrorNote error={merchants.error} />
      {merchants.data?.length === 0 ? <p className="text-sm text-muted-foreground">Nothing here.</p> : null}
      {(merchants.data ?? []).map((m) => <MerchantRow key={m.id} m={m} />)}
    </div>
  );
}

function MerchantRow({ m }: { m: Schemas['AdminMerchant'] }) {
  const qc = useQueryClient();
  const [reason, setReason] = React.useState('');
  const decide = useMutation({
    mutationFn: (status: 'approved' | 'suspended') => unwrap(api.POST('/v1/admin/merchants/{id}/status', { params: { path: { id: m.id } }, body: { status, reason } })),
    onSuccess: () => {
      setReason('');
      qc.invalidateQueries({ queryKey: ['admin-merchants'] });
    },
  });
  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-heading text-lg font-black">{m.name}</p>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <StatusBadge status={m.status} />
            <span>Owner {m.ownerUsername ? `@${m.ownerUsername}` : '(no username)'}</span>
            <span>· {m.phone}</span>
          </div>
          {m.description ? <p className="mt-2 text-sm">{m.description}</p> : null}
          <p className="mt-2 text-xs text-muted-foreground">
            {m.locations} location(s) · {m.activeListings} active listing(s) · payout wallet {m.payoutWallet ? shortAddress(m.payoutWallet) : 'not verified'} · {m.registrationPaidAt ? 'fee paid' : <strong className="text-destructive">fee not paid</strong>} · {m.businessAccountId ? 'business account' : 'no business account'} · registered{' '}
            {new Date(m.createdAt).toLocaleDateString()}
          </p>
          {m.statusReason ? <p className="mt-1 text-xs text-muted-foreground">Last decision: {m.statusReason}</p> : null}
        </div>
      </div>
      <div className="mt-4 flex flex-col gap-2 sm:flex-row">
        <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason, e.g. called the owner and visited the shop" />
        {m.status !== 'approved' ? (
          <Button icon={CheckmarkCircle02Icon} disabled={reason.trim().length < 3 || !m.registrationPaidAt} loading={decide.isPending} onClick={() => decide.mutate('approved')}>Approve</Button>
        ) : null}
        {m.status !== 'suspended' ? (
          <Button variant="danger" icon={Cancel01Icon} disabled={reason.trim().length < 3} loading={decide.isPending} onClick={() => decide.mutate('suspended')}>Suspend</Button>
        ) : null}
      </div>
      <div className="mt-2"><ErrorNote error={decide.error} /></div>
    </Card>
  );
}
