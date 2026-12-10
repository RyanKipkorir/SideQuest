'use client';
import { Cancel01Icon, CheckmarkCircle02Icon, Search01Icon, UserAdd01Icon } from '@hugeicons/core-free-icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as React from 'react';
import { cn } from '@/components/ui';
import { Button, Card, ErrorNote, Input, Select, api, shortAddress, unwrap, useAuthToken, type Schemas } from './kit';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3000';
type AdminUser = Schemas['AdminUser'];

/** Phase 6: find players by username or wallet; admins suspend or reinstate them with a reason. */
export function PlayersTab({ isAdmin }: { isAdmin: boolean }) {
  const token = useAuthToken();
  const [q, setQ] = React.useState('');
  const [term, setTerm] = React.useState('');
  const users = useQuery({
    queryKey: ['admin-users', term, token],
    enabled: term.length >= 2,
    queryFn: () => unwrap(api.GET('/v1/admin/users', { params: { query: { q: term } } })),
  });
  return (
    <div className="grid gap-4">
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); setTerm(q.trim().toLowerCase()); }}>
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Username prefix or full 0x wallet" />
        <Button type="submit" variant="dark" icon={Search01Icon}>Find</Button>
      </form>
      <ErrorNote error={users.error} />
      {users.data?.length === 0 ? <p className="text-sm text-muted-foreground">No players match.</p> : null}
      {(users.data ?? []).map((u) => <PlayerRow key={u.id} u={u} isAdmin={isAdmin} />)}
    </div>
  );
}

function PlayerRow({ u, isAdmin }: { u: AdminUser; isAdmin: boolean }) {
  const qc = useQueryClient();
  const [reason, setReason] = React.useState('');
  const change = useMutation({
    mutationFn: (status: 'active' | 'suspended') => unwrap(api.POST('/v1/admin/users/{id}/status', { params: { path: { id: u.id } }, body: { status, reason } })),
    onSuccess: () => {
      setReason('');
      qc.invalidateQueries({ queryKey: ['admin-users'] });
    },
  });
  const suspended = u.status === 'suspended';
  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="font-heading text-lg font-black">{u.username ? `@${u.username}` : '(no username yet)'}</p>
          <p className="text-xs text-muted-foreground">
            {u.walletAddress ? shortAddress(u.walletAddress) : 'no wallet'} · joined {new Date(u.createdAt).toLocaleDateString()}
            {u.staffRole ? ` · staff (${u.staffRole})` : ''}
          </p>
        </div>
        <span className={cn('rounded-full px-3 py-1 text-xs font-semibold', suspended ? 'bg-destructive/10 text-destructive' : 'bg-success/15 text-success')}>
          {suspended ? 'Suspended' : 'Active'}
        </span>
      </div>
      {isAdmin && !u.staffRole ? (
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason (kept in the audit log)" />
          {suspended ? (
            <Button icon={CheckmarkCircle02Icon} disabled={reason.trim().length < 3} loading={change.isPending} onClick={() => change.mutate('active')}>Reinstate</Button>
          ) : (
            <Button variant="danger" icon={Cancel01Icon} disabled={reason.trim().length < 3} loading={change.isPending} onClick={() => change.mutate('suspended')}>Suspend</Button>
          )}
        </div>
      ) : null}
      <div className="mt-2"><ErrorNote error={change.error} /></div>
    </Card>
  );
}

/** Phase 6: who is staff. Admins grant by username and remove; nobody changes their own role. */
export function StaffTab({ isAdmin }: { isAdmin: boolean }) {
  const token = useAuthToken();
  const qc = useQueryClient();
  const staff = useQuery({ queryKey: ['admin-staff', token], queryFn: () => unwrap(api.GET('/v1/admin/staff')) });
  const [username, setUsername] = React.useState('');
  const [role, setRole] = React.useState<'moderator' | 'admin'>('moderator');
  const refresh = () => qc.invalidateQueries({ queryKey: ['admin-staff'] });
  const grant = useMutation({
    mutationFn: () => unwrap(api.POST('/v1/admin/staff', { body: { username: username.trim().replace(/^@/, '').toLowerCase(), role } })),
    onSuccess: () => {
      setUsername('');
      refresh();
    },
  });
  const remove = useMutation({
    mutationFn: (userId: string) => unwrap(api.DELETE('/v1/admin/staff/{userId}', { params: { path: { userId } } })),
    onSuccess: refresh,
  });
  return (
    <div className="grid gap-4">
      {isAdmin ? (
        <Card className="grid gap-3">
          <p className="font-semibold">Add staff</p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="@username" />
            <Select value={role} onChange={(e) => setRole(e.target.value as 'moderator' | 'admin')} className="sm:w-44">
              <option value="moderator">Moderator</option>
              <option value="admin">Admin</option>
            </Select>
            <Button icon={UserAdd01Icon} disabled={username.trim().length < 3} loading={grant.isPending} onClick={() => grant.mutate()}>Add</Button>
          </div>
          <p className="text-xs text-muted-foreground">Moderators review merchants and quests and read the audit log. Admins also suspend players and manage staff.</p>
          <ErrorNote error={grant.error} />
        </Card>
      ) : null}
      <ErrorNote error={staff.error ?? remove.error} />
      {(staff.data ?? []).map((s) => (
        <Card key={s.id} className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-semibold">@{s.username}</p>
            <p className="text-xs text-muted-foreground">{s.staffRole} since {new Date(s.createdAt).toLocaleDateString()}</p>
          </div>
          {isAdmin ? <Button variant="outline" loading={remove.isPending && remove.variables === s.id} onClick={() => remove.mutate(s.id)}>Remove</Button> : null}
        </Card>
      ))}
    </div>
  );
}

/** Phase 6: the audit log, newest first, filterable by action prefix; "Older" pages back. */
export function AuditTab() {
  const token = useAuthToken();
  const [action, setAction] = React.useState('');
  const [filter, setFilter] = React.useState('');
  const [before, setBefore] = React.useState<string>();
  const log = useQuery({
    queryKey: ['admin-audit', filter, before, token],
    queryFn: () => unwrap(api.GET('/v1/admin/audit', { params: { query: { ...(filter ? { action: filter } : {}), ...(before ? { before } : {}) } } })),
  });
  const rows = log.data ?? [];
  return (
    <div className="grid gap-4">
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); setBefore(undefined); setFilter(action.trim()); }}>
        <Input value={action} onChange={(e) => setAction(e.target.value)} placeholder="Action starts with… e.g. merchant. user. quest. staff. voucher." />
        <Button type="submit" variant="dark">Filter</Button>
      </form>
      <ErrorNote error={log.error} />
      <Card className="overflow-x-auto p-0 sm:p-0">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-border text-xs text-muted-foreground">
            <tr><th className="p-3">When</th><th className="p-3">Who</th><th className="p-3">Action</th><th className="p-3">Target</th><th className="p-3">Details</th></tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map((a) => (
              <tr key={a.id} className="align-top">
                <td className="whitespace-nowrap p-3">{new Date(a.createdAt).toLocaleString()}</td>
                <td className="p-3">{a.actorUsername ? `@${a.actorUsername}` : a.actorType}</td>
                <td className="p-3 font-mono text-xs">{a.action}</td>
                <td className="p-3 text-xs">{a.targetType ?? ''}{a.targetId ? ` ${a.targetId.slice(0, 8)}` : ''}</td>
                <td className="max-w-xs break-words p-3 text-xs text-muted-foreground">{Object.keys(a.details ?? {}).length ? JSON.stringify(a.details) : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && !log.isLoading ? <p className="p-4 text-sm text-muted-foreground">Nothing logged.</p> : null}
      </Card>
      <div className="flex gap-2">
        {before ? <Button variant="outline" onClick={() => setBefore(undefined)}>Newest</Button> : null}
        {rows.length === 100 ? <Button variant="outline" onClick={() => setBefore(rows[rows.length - 1].createdAt)}>Older</Button> : null}
      </div>
    </div>
  );
}

type Ready = {
  status: 'ok' | 'degraded';
  db: { ok: boolean; latencyMs: number; error?: string };
  arc: { ok: boolean; latencyMs: number; block?: string; error?: string };
  signer: { ok: boolean | null; latencyMs?: number; error?: string; configured?: boolean };
};

/** Phase 6: live health (database, Arc, signer) and the API's own request metrics since it started. */
export function HealthTab() {
  const token = useAuthToken();
  const ready = useQuery({
    queryKey: ['ready'],
    refetchInterval: 15_000,
    queryFn: async (): Promise<Ready> => {
      const res = await fetch(`${API_URL}/health/ready`);
      return (await res.json()) as Ready;
    },
  });
  const m = useQuery({ queryKey: ['admin-metrics', token], refetchInterval: 15_000, queryFn: () => unwrap(api.GET('/v1/admin/metrics')) });
  const dot = (ok: boolean | null | undefined) => <span className={cn('inline-block h-2.5 w-2.5 rounded-full', ok ? 'bg-success' : ok === null ? 'bg-muted-foreground' : 'bg-destructive')} />;
  const r = ready.data;
  return (
    <div className="grid gap-4">
      <Card className="grid gap-2 text-sm">
        <p className="font-semibold">Dependencies {r ? `· ${r.status}` : ''}</p>
        {r ? (
          <>
            <p className="flex items-center gap-2">{dot(r.db.ok)} Database · {r.db.latencyMs} ms {r.db.error ?? ''}</p>
            <p className="flex items-center gap-2">{dot(r.arc.ok)} Arc RPC · {r.arc.latencyMs} ms {r.arc.block ? `· block ${r.arc.block}` : r.arc.error ?? ''}</p>
            <p className="flex items-center gap-2">{dot(r.signer.ok)} Verifier signer · {r.signer.configured === false ? 'not configured' : `${r.signer.latencyMs} ms ${r.signer.error ?? ''}`}</p>
          </>
        ) : (
          <ErrorNote error={ready.error} />
        )}
      </Card>
      {m.data ? (
        <Card className="grid gap-3 text-sm">
          <p className="font-semibold">Requests since start ({Math.round(m.data.upSeconds / 60)} min ago)</p>
          <div className="flex flex-wrap gap-6">
            <div><p className="text-xs text-muted-foreground">Total</p><p className="font-heading text-2xl font-black">{m.data.requests}</p></div>
            {Object.entries(m.data.byStatus).map(([k, v]) => (
              <div key={k}><p className="text-xs text-muted-foreground">{k}</p><p className="font-heading text-2xl font-black">{v}</p></div>
            ))}
            <div><p className="text-xs text-muted-foreground">p50 / p95 / p99</p><p className="font-heading text-2xl font-black">{m.data.latencyMs.p50} / {m.data.latencyMs.p95} / {m.data.latencyMs.p99} ms</p></div>
          </div>
          {Object.keys(m.data.rateLimited).length ? (
            <p className="text-xs text-muted-foreground">Rate limited: {Object.entries(m.data.rateLimited).map(([k, v]) => `${k} ${v}`).join(' · ')}</p>
          ) : null}
          <table className="w-full text-left text-xs">
            <thead className="text-muted-foreground"><tr><th className="py-1">Slowest routes</th><th>Count</th><th>5xx</th><th>Avg</th><th>Max</th></tr></thead>
            <tbody>
              {m.data.slowestRoutes.map((s) => (
                <tr key={s.route}><td className="py-1 font-mono">{s.route}</td><td>{s.count}</td><td>{s.errors}</td><td>{s.avgMs} ms</td><td>{s.maxMs} ms</td></tr>
              ))}
            </tbody>
          </table>
        </Card>
      ) : (
        <ErrorNote error={m.error} />
      )}
    </div>
  );
}
