'use client';
import { CheckmarkCircle02Icon, QrCodeIcon } from '@hugeicons/core-free-icons';
import { VOUCHER_CODE_RE, fromMinorUnits } from '@sidequest/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as React from 'react';
import { Icon, cn } from '@/components/ui';
import { Button, Card, ErrorNote, Field, Input, api, unwrap, useAuthToken, type MyMerchant, type Schemas } from './kit';

type Voucher = Schemas['VoucherCheckView'];

const pickCode = (raw: string) => raw.toUpperCase().match(/[A-HJ-NP-Z2-9]{10}/)?.[0] ?? raw.trim().toUpperCase();
const worth = (v: Voucher) => `${fromMinorUnits(v.valueMinor, v.currency as 'KES' | 'USDC')} ${v.currency}`;

type Detector = { detect: (src: HTMLVideoElement) => Promise<{ rawValue: string }[]> };

/** Camera scanning where the browser has BarcodeDetector (Chrome on Android); typing the code always works. */
function Scanner({ onCode }: { onCode: (code: string) => void }) {
  const video = React.useRef<HTMLVideoElement>(null);
  const [on, setOn] = React.useState(false);
  const [err, setErr] = React.useState<string>();
  const supported = typeof window !== 'undefined' && 'BarcodeDetector' in window;

  React.useEffect(() => {
    if (!on) return;
    let stream: MediaStream | undefined;
    let stop = false;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        if (!video.current) return;
        video.current.srcObject = stream;
        await video.current.play();
        const Ctor = (window as unknown as { BarcodeDetector: new (o: { formats: string[] }) => Detector }).BarcodeDetector;
        const detector = new Ctor({ formats: ['qr_code'] });
        while (!stop) {
          const found = await detector.detect(video.current).catch(() => []);
          const code = found.map((f) => pickCode(f.rawValue)).find((c) => VOUCHER_CODE_RE.test(c));
          if (code) {
            onCode(code);
            setOn(false);
            return;
          }
          await new Promise((r) => setTimeout(r, 250));
        }
      } catch {
        setErr('Could not open the camera. Type the code instead.');
        setOn(false);
      }
    })();
    return () => {
      stop = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [on, onCode]);

  if (!supported) return <p className="text-xs text-muted-foreground">This browser cannot scan QR codes; type the 10-character code from the player’s phone.</p>;
  return (
    <div className="grid gap-2">
      {on ? <video ref={video} className="aspect-square w-full max-w-xs rounded-card bg-black object-cover" muted playsInline /> : null}
      <div>
        <Button variant="outline" icon={QrCodeIcon} onClick={() => setOn(!on)}>{on ? 'Stop camera' : 'Scan QR'}</Button>
      </div>
      {err ? <p className="text-xs text-destructive">{err}</p> : null}
    </div>
  );
}

/**
 * LIVE (Phase 5): vouchers players earned by finishing your sponsored quests. Look a code up first (what it
 * is worth, whether it is still good), then redeem: each code works exactly once. No USDC moves here.
 */
export function VouchersSection({ m }: { m: MyMerchant }) {
  const token = useAuthToken();
  const qc = useQueryClient();
  const [code, setCode] = React.useState('');
  const stats = useQuery({ queryKey: ['vouchers', token], enabled: !!token, queryFn: () => unwrap(api.GET('/v1/merchant/vouchers')) });
  const check = useMutation({ mutationFn: (c: string) => unwrap(api.GET('/v1/merchant/vouchers/check', { params: { query: { code: c } } })) });
  const redeem = useMutation({
    mutationFn: (c: string) => unwrap(api.POST('/v1/merchant/vouchers/redeem', { body: { code: c } })),
    onSuccess: (v) => {
      check.reset();
      setCode('');
      qc.invalidateQueries({ queryKey: ['vouchers'] });
      setDone(v);
    },
  });
  const [done, setDone] = React.useState<Voucher>();
  const lookUp = React.useCallback(
    (raw: string) => {
      const c = pickCode(raw);
      setCode(c);
      setDone(undefined);
      redeem.reset();
      if (VOUCHER_CODE_RE.test(c)) check.mutate(c);
    },
    [check, redeem],
  );
  const v = check.data;

  return (
    <div className="grid gap-6">
      <div>
        <h2 className="flex items-center gap-2 font-heading text-2xl font-black"><Icon icon={QrCodeIcon} size={22} /> Vouchers</h2>
        <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
          Players earn vouchers by finishing quests {m.merchant.name} sponsors. Check the code, hand over the reward, then redeem it so it cannot be used again.
        </p>
      </div>

      <Card className="grid gap-4">
        <Scanner onCode={lookUp} />
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            lookUp(code);
          }}
        >
          <Field label="Voucher code">
            <Input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} maxLength={12} placeholder="K7P2QX9M4T" className="font-mono tracking-widest" autoCapitalize="characters" />
          </Field>
          <Button type="submit" variant="dark" loading={check.isPending}>Check</Button>
        </form>
        <ErrorNote error={check.error} />
        {v ? (
          <div className={cn('grid gap-2 rounded-input border p-4', v.state === 'ready' ? 'border-success/50 bg-success/5' : 'border-destructive/40 bg-destructive/5')}>
            <p className="font-heading text-xl font-black">{v.title}</p>
            <dl className="grid gap-1 text-sm">
              <div className="flex justify-between gap-4"><dt className="text-muted-foreground">Worth</dt><dd className="font-semibold">{worth(v)}</dd></div>
              <div className="flex justify-between gap-4"><dt className="text-muted-foreground">Player</dt><dd>@{v.playerUsername}</dd></div>
              <div className="flex justify-between gap-4"><dt className="text-muted-foreground">Quest</dt><dd>{v.questTitle}</dd></div>
              <div className="flex justify-between gap-4"><dt className="text-muted-foreground">Good until</dt><dd>{new Date(v.expiresAt).toLocaleDateString()}</dd></div>
            </dl>
            {v.state === 'ready' ? (
              <div><Button icon={CheckmarkCircle02Icon} loading={redeem.isPending} onClick={() => redeem.mutate(v.code)}>Redeem now</Button></div>
            ) : (
              <p className="text-sm font-semibold text-destructive">{v.state === 'redeemed' ? `Already used ${new Date(v.redeemedAt!).toLocaleString()}` : 'Expired'}: do not hand anything over.</p>
            )}
            <ErrorNote error={redeem.error} />
          </div>
        ) : null}
        {done ? <p className="rounded-input bg-success/10 px-3 py-2 text-sm font-semibold text-success">Redeemed: {done.title} for @{done.playerUsername}.</p> : null}
      </Card>

      <Card className="grid gap-3">
        <div className="flex flex-wrap gap-6">
          <div><p className="text-xs text-muted-foreground">Issued</p><p className="font-heading text-2xl font-black">{stats.data?.issued ?? '–'}</p></div>
          <div><p className="text-xs text-muted-foreground">Redeemed</p><p className="font-heading text-2xl font-black">{stats.data?.redeemed ?? '–'}</p></div>
        </div>
        <ErrorNote error={stats.error} />
        {stats.data?.recent.length ? (
          <ul className="divide-y divide-border text-sm">
            {stats.data.recent.map((r) => (
              <li key={r.code} className="flex flex-wrap justify-between gap-2 py-2">
                <span>{r.title} · @{r.playerUsername}</span>
                <span className="text-muted-foreground">{worth(r)} · {new Date(r.redeemedAt!).toLocaleString()}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </Card>
    </div>
  );
}
