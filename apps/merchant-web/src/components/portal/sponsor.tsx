'use client';
import { Alert02Icon, Target01Icon, Wallet01Icon } from '@hugeicons/core-free-icons';
import { PAYOUT_MODEL_LABELS, defaultRankSplit, fromMinorUnits } from '@sidequest/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as React from 'react';
import { Icon, cn } from '@/components/ui';
import { sponsorQuest } from '@/lib/chain-actions';
import { walletAccountFor } from '@/lib/dynamic-client';
import { Button, Card, ErrorNote, Field, Input, Select, api, shortAddress, unwrap, useAuthToken, type MyMerchant, type Schemas } from './kit';

type Quest = Schemas['ChainQuestView'];

const STATUS: Record<string, { label: string; tone: string }> = {
  review: { label: 'Waiting for staff review', tone: 'bg-warning/15 text-warning' },
  rejected: { label: 'Not approved', tone: 'bg-destructive/10 text-destructive' },
  permit: { label: 'Approved · ready to publish', tone: 'bg-primary text-primary-foreground' },
  pending_review: { label: 'Waiting for moderator', tone: 'bg-warning/15 text-warning' },
  active: { label: 'Live on Arc', tone: 'bg-success/15 text-success' },
  cancelled: { label: 'Cancelled', tone: 'bg-muted' },
  frozen: { label: 'Frozen', tone: 'bg-muted' },
  finalized: { label: 'Settled', tone: 'bg-secondary text-secondary-foreground' },
};
const EXPLORER = 'https://testnet.arcscan.app/tx/';

/**
 * LIVE (Phase 5): sponsored quests. The brief's default applies until decided otherwise: an approved
 * business creates the quest, staff review it, and it is labelled Sponsored in the app. The prize comes
 * from the business's payout wallet only after the owner confirms the exact amount here.
 */
export function SponsorSection({ m }: { m: MyMerchant }) {
  const token = useAuthToken();
  const quests = useQuery({ queryKey: ['sponsored', token], enabled: !!token, refetchInterval: 20_000, queryFn: () => unwrap(api.GET('/v1/merchant/quests')) });
  const isOwner = m.role === 'owner';
  const approved = m.merchant.status === 'approved';

  return (
    <div className="grid gap-6">
      <div>
        <h2 className="flex items-center gap-2 font-heading text-2xl font-black"><Icon icon={Target01Icon} size={22} /> Sponsor quests</h2>
        <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
          Fund a USDC prize, make your shops checkpoints and give finishers a voucher. Sponsored quests are labelled Sponsored and checked by
          SideQuest staff before they go live. LIVE on Arc Testnet (test USDC); the contracts are unaudited.
        </p>
      </div>
      {!approved ? <Card><p className="text-sm text-muted-foreground">Your business needs to be approved before it can sponsor quests.</p></Card> : null}
      {approved && isOwner ? <NewSponsoredQuest m={m} /> : null}
      {approved && !isOwner ? <Card><p className="text-sm text-muted-foreground">Only the owner can sponsor quests, since it spends the business’s USDC.</p></Card> : null}
      <div className="grid gap-3">
        <h3 className="font-heading text-lg font-black">Your sponsored quests</h3>
        {quests.error ? <ErrorNote error={quests.error} /> : null}
        {quests.data?.length === 0 ? <p className="text-sm text-muted-foreground">None yet.</p> : null}
        {quests.data?.map((q) => <SponsoredQuestCard key={q.id} q={q} m={m} />)}
      </div>
    </div>
  );
}

function NewSponsoredQuest({ m }: { m: MyMerchant }) {
  const token = useAuthToken();
  const qc = useQueryClient();
  const locations = useQuery({ queryKey: ['locations', token], enabled: !!token, queryFn: () => unwrap(api.GET('/v1/merchant/locations')) });
  const [f, setF] = React.useState({
    title: '', description: '', area: '', difficulty: 'easy', payoutModel: '1', maxWinners: '3', prize: '5', fee: '0', hours: '72',
    finish: '', lat: '', lng: '', radius: '75',
    voucherTitle: '', voucherValue: '', voucherCurrency: 'KES', voucherMax: '', voucherDays: '30',
  });
  const [stops, setStops] = React.useState<string[]>([]);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  const locs = locations.data ?? [];
  const finishLoc = locs.find((l) => l.id === f.finish);

  const create = useMutation({
    mutationFn: () => {
      const winners = Number(f.maxWinners);
      const model = Number(f.payoutModel) as 0 | 1 | 2;
      return unwrap(api.POST('/v1/merchant/quests', {
        body: {
          quest: {
            title: f.title.trim(), description: f.description.trim(), area: f.area.trim(), difficulty: f.difficulty as 'easy' | 'moderate' | 'hard',
            lat: finishLoc ? finishLoc.latitude : Number(f.lat), lng: finishLoc ? finishLoc.longitude : Number(f.lng), radiusM: Number(f.radius),
            payoutModel: model, maxWinners: winners, rankSplitBps: model === 2 ? defaultRankSplit(winners) : undefined,
            entryFeeUsdc: Number(f.fee) || 0, prizePoolUsdc: Number(f.prize), durationHours: Number(f.hours),
          },
          checkpointLocationIds: stops,
          voucher: f.voucherTitle.trim()
            ? {
                title: f.voucherTitle.trim(),
                valueMinor: Math.round(Number(f.voucherValue || 0) * (f.voucherCurrency === 'USDC' ? 1e6 : 100)),
                currency: f.voucherCurrency as 'KES' | 'USDC',
                maxVouchers: f.voucherMax ? Number(f.voucherMax) : undefined,
                validDays: Number(f.voucherDays),
              }
            : undefined,
        },
      }));
    },
    onSuccess: () => {
      setStops([]);
      setF((x) => ({ ...x, title: '', description: '' }));
      qc.invalidateQueries({ queryKey: ['sponsored'] });
    },
  });

  return (
    <Card className="grid gap-4">
      <h3 className="font-heading text-lg font-black">New sponsored quest</h3>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Title"><Input value={f.title} onChange={set('title')} maxLength={80} placeholder="Westlands coffee crawl" /></Field>
        <Field label="Area"><Input value={f.area} onChange={set('area')} maxLength={80} placeholder="Westlands" /></Field>
      </div>
      <Field label="What players do">
        <textarea value={f.description} onChange={set('description')} maxLength={1000} rows={3} className="w-full rounded-input border border-border bg-background p-3 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/30" />
      </Field>

      <Field label="Checkpoints (your locations, in visiting order)" hint="Players check in at each, in order, before the finish. Optional.">
        <div className="flex flex-wrap gap-2">
          {locs.map((l) => {
            const i = stops.indexOf(l.id);
            return (
              <button
                key={l.id}
                type="button"
                onClick={() => setStops(i >= 0 ? stops.filter((x) => x !== l.id) : [...stops, l.id])}
                className={cn('rounded-full border px-3 py-1.5 text-sm', i >= 0 ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card hover:bg-muted')}
              >
                {i >= 0 ? `${i + 1}. ` : ''}{l.name}
              </button>
            );
          })}
          {locs.length === 0 ? <span className="text-sm text-muted-foreground">Add a location first.</span> : null}
        </div>
      </Field>

      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Finish">
          <Select value={f.finish} onChange={set('finish')}>
            <option value="">A point on the map…</option>
            {locs.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </Select>
        </Field>
        {!finishLoc ? (
          <>
            <Field label="Finish latitude"><Input value={f.lat} onChange={set('lat')} inputMode="decimal" placeholder="-1.2650" /></Field>
            <Field label="Finish longitude"><Input value={f.lng} onChange={set('lng')} inputMode="decimal" placeholder="36.8040" /></Field>
          </>
        ) : null}
        <Field label="Finish radius (m)"><Input value={f.radius} onChange={set('radius')} inputMode="numeric" /></Field>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="How the prize is paid">
          <Select value={f.payoutModel} onChange={set('payoutModel')}>
            <option value="1">First to finish</option>
            <option value="0">Split equally</option>
            <option value="2">By place</option>
          </Select>
        </Field>
        <Field label="Winners"><Input value={f.maxWinners} onChange={set('maxWinners')} inputMode="numeric" /></Field>
        <Field label="Difficulty">
          <Select value={f.difficulty} onChange={set('difficulty')}>
            <option value="easy">Easy</option>
            <option value="moderate">Moderate</option>
            <option value="hard">Hard</option>
          </Select>
        </Field>
        <Field label="Prize (USDC)" hint={PAYOUT_MODEL_LABELS[Number(f.payoutModel)]}><Input value={f.prize} onChange={set('prize')} inputMode="decimal" /></Field>
        <Field label="Entry fee (USDC)" hint="0 for a free quest"><Input value={f.fee} onChange={set('fee')} inputMode="decimal" /></Field>
        <Field label="Runs for (hours)"><Input value={f.hours} onChange={set('hours')} inputMode="numeric" /></Field>
      </div>

      <div className="grid gap-4 rounded-input border border-border p-4 sm:grid-cols-2">
        <p className="text-sm font-semibold sm:col-span-2">Voucher for finishers (optional)</p>
        <Field label="Voucher"><Input value={f.voucherTitle} onChange={set('voucherTitle')} maxLength={80} placeholder="Free flat white" /></Field>
        <div className="grid grid-cols-[1fr_auto] gap-2">
          <Field label="Worth to you"><Input value={f.voucherValue} onChange={set('voucherValue')} inputMode="decimal" placeholder="350" /></Field>
          <Field label="In">
            <Select value={f.voucherCurrency} onChange={set('voucherCurrency')}><option>KES</option><option>USDC</option></Select>
          </Field>
        </div>
        <Field label="Only the first N finishers" hint="Empty: every finisher"><Input value={f.voucherMax} onChange={set('voucherMax')} inputMode="numeric" /></Field>
        <Field label="Valid for (days)"><Input value={f.voucherDays} onChange={set('voucherDays')} inputMode="numeric" /></Field>
      </div>

      <ErrorNote error={create.error} />
      <div>
        <Button icon={Target01Icon} loading={create.isPending} disabled={f.title.trim().length < 3 || !Number(f.prize)} onClick={() => create.mutate()}>
          Send for review
        </Button>
        <p className="mt-2 text-xs text-muted-foreground">Nothing is paid now. After staff approve it, you publish it here and confirm the exact amount.</p>
      </div>
    </Card>
  );
}

function SponsoredQuestCard({ q, m }: { q: Quest; m: MyMerchant }) {
  const qc = useQueryClient();
  const [confirming, setConfirming] = React.useState(false);
  const [hash, setHash] = React.useState<string>();
  const from = m.merchant.payoutWallet;
  const canSend = !!from && !!walletAccountFor(from);
  const st = STATUS[q.status] ?? STATUS.active;
  const total = q.prizePoolUsdc + q.depositUsdc + q.creationFeeUsdc;

  const publish = useMutation({
    mutationFn: async () => {
      if (!from) throw new Error('Set up your payout wallet first.');
      const p = await unwrap(api.POST('/v1/merchant/quests/{id}/create-permit', { params: { path: { id: q.id } } }));
      const permit = p as unknown as { permit: Record<string, string>; rankSplitBps: number[]; modelParams: string; signature: string; registry: string; approve: { amountMinor: string } };
      if (Number(permit.approve.amountMinor) / 1e6 !== total) throw new Error('The amount changed. Reload the page.');
      const h = await sponsorQuest.publish(from, permit);
      setHash(h);
      return h;
    },
    onSuccess: () => {
      setConfirming(false);
      qc.invalidateQueries({ queryKey: ['sponsored'] });
    },
  });

  return (
    <Card className="grid gap-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-heading text-lg font-black">{q.title}</p>
          <p className="text-sm text-muted-foreground">
            {q.prizePoolUsdc} USDC prize · {q.joinedCount} joined · {q.finishedCount} finished · ends {new Date(q.endsAt).toLocaleString()}
          </p>
        </div>
        <span className={cn('rounded-full px-3 py-1 text-xs font-semibold', st.tone)}>{st.label}</span>
      </div>
      {q.checkpoints.length ? (
        <p className="text-sm"><span className="text-muted-foreground">Checkpoints:</span> {q.checkpoints.map((c) => c.name).join(' → ')} → finish</p>
      ) : null}
      {q.voucherOffer ? (
        <p className="text-sm">
          <span className="text-muted-foreground">Voucher:</span> {q.voucherOffer.title} (worth {fromMinorUnits(q.voucherOffer.valueMinor, q.voucherOffer.currency as 'KES' | 'USDC')} {q.voucherOffer.currency})
          {' · '}{q.voucherOffer.issued} issued{q.voucherOffer.maxVouchers ? ` of ${q.voucherOffer.maxVouchers}` : ''}
        </p>
      ) : null}
      {q.status === 'rejected' && q.reviewReason ? <p className="text-sm text-destructive">Staff: {q.reviewReason}</p> : null}

      {q.status === 'permit' ? (
        !confirming ? (
          <div className="flex flex-wrap items-center gap-3">
            <Button icon={Wallet01Icon} onClick={() => setConfirming(true)} disabled={!canSend}>Publish on Arc</Button>
            {!canSend && from ? <span className="text-xs text-muted-foreground">Only the person who controls {shortAddress(from)} can send from it.</span> : null}
          </div>
        ) : (
          <div className="grid gap-3 rounded-input border border-warning/50 bg-warning/5 p-4">
            <p className="flex items-center gap-2 font-semibold"><Icon icon={Alert02Icon} size={18} /> Confirm the prize payment</p>
            <dl className="grid gap-1 text-sm">
              <div className="flex justify-between gap-4"><dt className="text-muted-foreground">Prize</dt><dd>{q.prizePoolUsdc} USDC</dd></div>
              <div className="flex justify-between gap-4"><dt className="text-muted-foreground">Refundable deposit</dt><dd>{q.depositUsdc} USDC</dd></div>
              {q.creationFeeUsdc ? <div className="flex justify-between gap-4"><dt className="text-muted-foreground">Creation fee</dt><dd>{q.creationFeeUsdc} USDC</dd></div> : null}
              <div className="flex justify-between gap-4"><dt className="text-muted-foreground">Total</dt><dd className="font-semibold">{total} USDC</dd></div>
              <div className="flex justify-between gap-4"><dt className="text-muted-foreground">From</dt><dd className="font-mono">{from ? shortAddress(from) : ''}</dd></div>
              <div className="flex justify-between gap-4"><dt className="text-muted-foreground">Network</dt><dd>Arc Testnet (test USDC, no real value)</dd></div>
            </dl>
            <p className="text-xs text-muted-foreground">
              Two wallet steps: approve exactly this amount, then publish. The quest vault holds the prize and pays winners; what is not won and the
              deposit come back to this wallet when the quest settles. Unaudited testnet contracts.
            </p>
            <ErrorNote error={publish.error} />
            <div className="flex gap-2">
              <Button loading={publish.isPending} onClick={() => publish.mutate()}>Confirm and publish</Button>
              <Button variant="outline" onClick={() => setConfirming(false)} disabled={publish.isPending}>Cancel</Button>
            </div>
          </div>
        )
      ) : null}
      {hash || q.createTx ? (
        <p className="text-xs text-muted-foreground">
          On chain: <a className="font-mono text-ring hover:underline" href={EXPLORER + (hash ?? q.createTx)} target="_blank" rel="noreferrer">{shortAddress((hash ?? q.createTx)!)}</a>
        </p>
      ) : null}
    </Card>
  );
}
