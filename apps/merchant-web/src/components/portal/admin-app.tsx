'use client';
import { CheckmarkCircle02Icon, Cancel01Icon } from '@hugeicons/core-free-icons';
import { useUser } from '@dynamic-labs-sdk/react-hooks';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as React from 'react';
import { Eyebrow, cn } from '@/components/ui';
import { ApiError, Button, Card, ErrorNote, Input, PortalProviders, StatusBadge, api, shortAddress, unwrap, useAuthToken, type Schemas } from './kit';
import { SignInCard } from './sign-in-card';
import { AuditTab, HealthTab, PlayersTab, StaffTab } from './admin-ops';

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
        <h1 className="mt-2 font-heading text-3xl font-black tracking-tight sm:text-4xl">Staff tools</h1>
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
  return <Reviews isAdmin={staff.data.role === 'admin'} />;
}

const TABS = [
  ['merchants', 'Merchants'],
  ['quests', 'Sponsored quests'],
  ['players', 'Players'],
  ['staff', 'Staff'],
  ['audit', 'Audit log'],
  ['health', 'Health'],
] as const;
type Tab = (typeof TABS)[number][0];

function Reviews({ isAdmin }: { isAdmin: boolean }) {
  const [tab, setTab] = React.useState<Tab>('merchants');
  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap gap-2">
        {TABS.map(([t, label]) => (
          <button key={t} type="button" onClick={() => setTab(t)} className={cn('h-10 rounded-full border px-5 text-sm font-semibold', tab === t ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card')}>
            {label}
          </button>
        ))}
      </div>
      {tab === 'merchants' ? <MerchantQueue /> : null}
      {tab === 'quests' ? <QuestQueue /> : null}
      {tab === 'players' ? <PlayersTab isAdmin={isAdmin} /> : null}
      {tab === 'staff' ? <StaffTab isAdmin={isAdmin} /> : null}
      {tab === 'audit' ? <AuditTab /> : null}
      {tab === 'health' ? <HealthTab /> : null}
    </div>
  );
}

/** Phase 5: sponsored quests wait here before a permit can be signed (brief default: staff review). */
function QuestQueue() {
  const token = useAuthToken();
  const [all, setAll] = React.useState(false);
  const quests = useQuery({
    queryKey: ['admin-quests', all, token],
    queryFn: () => unwrap(api.GET('/v1/admin/quests', { params: { query: { status: all ? 'all' : 'review' } } })),
  });
  return (
    <div className="grid gap-4">
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> Show decided ones too</label>
      <ErrorNote error={quests.error} />
      {quests.data?.length === 0 ? <p className="text-sm text-muted-foreground">Nothing waiting.</p> : null}
      {(quests.data ?? []).map((q) => <QuestRow key={q.id} q={q} />)}
    </div>
  );
}

function QuestRow({ q }: { q: Schemas['AdminQuestView'] }) {
  const qc = useQueryClient();
  const [reason, setReason] = React.useState('');
  const decide = useMutation({
    mutationFn: (decision: 'approved' | 'rejected') => unwrap(api.POST('/v1/admin/quests/{id}/review', { params: { path: { id: q.id } }, body: { decision, reason } })),
    onSuccess: () => {
      setReason('');
      qc.invalidateQueries({ queryKey: ['admin-quests'] });
    },
  });
  return (
    <Card>
      <p className="font-heading text-lg font-black">{q.title}</p>
      <p className="mt-1 text-sm text-muted-foreground">
        Sponsored by {q.sponsorName} · {q.status} · {q.prizePoolUsdc} USDC prize, {q.maxWinners} winner(s), entry {q.entryFeeUsdc} USDC · {q.difficulty} · ends {new Date(q.endsAt).toLocaleString()}
      </p>
      {q.description ? <p className="mt-2 text-sm">{q.description}</p> : null}
      <p className="mt-2 text-xs text-muted-foreground">
        Finish {q.lat.toFixed(5)}, {q.lng.toFixed(5)} ({q.radiusM} m){q.checkpoints.length ? ` · checkpoints: ${q.checkpoints.map((c) => c.name).join(' → ')}` : ''}
        {q.voucherOffer ? ` · voucher: ${q.voucherOffer.title}` : ''}
        {' · '}<a className="text-ring hover:underline" href={`https://www.google.com/maps?q=${q.lat},${q.lng}`} target="_blank" rel="noreferrer">map</a>
      </p>
      {q.reviewReason ? <p className="mt-1 text-xs text-muted-foreground">Decision: {q.reviewReason}</p> : null}
      {q.status === 'review' ? (
        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
          <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason, e.g. checkpoints are public places, prize is sensible" />
          <Button icon={CheckmarkCircle02Icon} disabled={reason.trim().length < 3} loading={decide.isPending} onClick={() => decide.mutate('approved')}>Approve</Button>
          <Button variant="danger" icon={Cancel01Icon} disabled={reason.trim().length < 3} loading={decide.isPending} onClick={() => decide.mutate('rejected')}>Reject</Button>
        </div>
      ) : null}
      <div className="mt-2"><ErrorNote error={decide.error} /></div>
    </Card>
  );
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
