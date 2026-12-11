import * as React from 'react';
import { Linking, Pressable, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { isAddress, type Address } from 'viem';
import { parseFriendLink } from '@sidequest/shared';
import { CheckmarkCircle02Icon, ScanIcon, UserIcon } from '@hugeicons/core-free-icons';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Icon } from '@/components/ui/icon';
import { Input } from '@/components/ui/input';
import { Text } from '@/components/ui/text';
import { Page } from '@/components/shared/page';
import { SimulatedTag } from '@/components/shared/section';
import { PaymentConfirmDialog } from '@/components/wallet/wallet';
import { explorerTx } from '@/constants/arc';
import { useAppStore } from '@/hooks/use-app-store';
import { useArcWallet } from '@/hooks/use-arc-wallet';
import { apiErrorMessage, unwrap, useFriends } from '@/hooks/use-social';
import { formatUsdc, shortAddress } from '@/lib/utils';
import { api } from '@/services/api';
import { sendArcUsdc } from '@/services/dynamic-client';
import { parsePaymentQr, requestScan } from '@/services/scan';
import { arcClient, simulateTransfer, validateTransfer } from '@/services/wallet';

type Recipient = { address: string; username?: string };

/**
 * Send USDC three ways: type a @username or 0x address, scan a QR (wallet address, payment link or a
 * SideQuest friend code), or pick a friend. Nothing is sent until the confirmation dialog is accepted.
 * LIVE on Arc Testnet when signed in; otherwise a SIMULATED transfer from the demo balance.
 */
export function SendScreen({ title = 'Send' }: { title?: string } = {}) {
  const params = useLocalSearchParams<{ to?: string; amount?: string }>();
  const { state, dispatch } = useAppStore();
  const wallet = useArcWallet();
  const live = wallet.status === 'ready';
  const friends = useFriends();
  const available = live ? (wallet.balance ?? 0) : state.me.balanceUsdc;

  const [to, setTo] = React.useState(params.to ?? '');
  const [amount, setAmount] = React.useState(params.amount ?? '');
  const [recipient, setRecipient] = React.useState<Recipient | null>(null);
  const [looking, setLooking] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [done, setDone] = React.useState<{ hash: string; live: boolean } | null>(null);
  const value = Number(amount.replace(',', '.'));

  const pick = (input: string) => {
    setTo(input);
    setRecipient(null);
    setError(null);
  };

  const scan = async () => {
    const raw = await requestScan();
    if (!raw) return;
    const friend = parseFriendLink(raw);
    if (friend) return pick(`@${friend}`);
    const parsed = parsePaymentQr(raw);
    if (!parsed) return setError('That QR code is not a wallet address, payment link or SideQuest friend code.');
    pick(parsed.address);
    if (parsed.amount) setAmount(parsed.amount);
  };

  /** Turns what was typed into an address: 0x as is, @username via the API. */
  const resolve = async (): Promise<Recipient> => {
    const raw = to.trim();
    if (isAddress(raw)) return { address: raw };
    const name = raw.replace(/^@/, '').toLowerCase();
    if (!/^[a-z0-9_]{3,20}$/.test(name)) throw new Error('Enter a @username or a 0x address.');
    if (!live) return { address: `@${name}`, username: name }; // demo: the simulated transfer only records the name
    const r = await unwrap(api.GET('/v1/users/{username}/wallet', { params: { path: { username: name } } }));
    return { address: r.address, username: r.username };
  };

  const review = async () => {
    setError(null);
    setLooking(true);
    try {
      const r = await resolve();
      let err = validateTransfer({ to: r.address, amountUsdc: value }, available);
      if (!err && live && wallet.address && r.address.toLowerCase() === wallet.address.toLowerCase()) err = 'That is your own wallet.';
      if (err) return setError(err);
      setRecipient(r);
    } catch (e) {
      setError(apiErrorMessage(e, e instanceof Error ? e.message : 'Could not find that player.'));
    } finally {
      setLooking(false);
    }
  };

  const submit = async () => {
    if (!recipient) return;
    try {
      if (live && wallet.account) {
        const hash = await sendArcUsdc(wallet.account, recipient.address as Address, value);
        await arcClient.waitForTransactionReceipt({ hash }).catch(() => {});
        wallet.refreshBalance();
        setDone({ hash, live: true });
      } else {
        const res = await simulateTransfer({ to: recipient.address, amountUsdc: value });
        dispatch({ type: 'wallet/debit', amount: value, tx: { id: res.hash, kind: 'sent', counterparty: recipient.address, amountUsdc: -value, at: new Date().toISOString(), status: 'confirmed', hash: res.hash } });
        setDone({ hash: res.hash, live: false });
      }
      setRecipient(null);
    } catch (e) {
      setRecipient(null);
      setError(e instanceof Error ? e.message.split('\n')[0] : 'Transfer failed');
    }
  };

  const label = (r: Recipient) => (r.username ? `@${r.username}${live ? ` · ${shortAddress(r.address)}` : ''}` : shortAddress(r.address));

  if (done) {
    return (
      <Page title={title}>
        <Card className="items-center gap-2 p-8">
          <View className="h-16 w-16 items-center justify-center rounded-full bg-primary">
            <Icon icon={CheckmarkCircle02Icon} size={32} color="primaryForeground" />
          </View>
          <Text variant="h2" className="mt-2">Sent {formatUsdc(value)} USDC</Text>
          <Text variant="caption" tone="muted">to {to.trim()} · {shortAddress(done.hash)}</Text>
          {done.live ? (
            <Button label="View on ArcScan" variant="ghost" size="sm" onPress={() => Linking.openURL(explorerTx(done.hash))} />
          ) : (
            <SimulatedTag className="mt-2" />
          )}
          <Button label="Done" className="mt-4 w-full rounded-full" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
        </Card>
      </Page>
    );
  }

  const list = friends.data?.friends ?? [];
  return (
    <Page title={title}>
      <View className="flex-row flex-wrap gap-2">
        {live ? <Badge label="LIVE · Arc Testnet" variant="outline" /> : <SimulatedTag />}
      </View>
      <Input
        label="To"
        placeholder="@username or 0x address"
        autoCapitalize="none"
        autoCorrect={false}
        value={to}
        onChangeText={pick}
        leftIcon={UserIcon}
        right={
          <Pressable onPress={scan} accessibilityRole="button" accessibilityLabel="Scan a QR code" hitSlop={10} className="h-9 w-9 items-center justify-center rounded-control bg-muted active:opacity-70">
            <Icon icon={ScanIcon} size="standard" color="foreground" />
          </Pressable>
        }
      />
      <Button label="Scan a QR code" leftIcon={ScanIcon} variant="outline" className="rounded-full" onPress={scan} />

      {list.length ? (
        <View className="gap-2">
          <Text variant="label" tone="muted">FRIENDS</Text>
          <View className="flex-row flex-wrap gap-2">
            {list.map((f) => {
              const on = to.trim().toLowerCase() === `@${f.username}`;
              return (
                <Pressable
                  key={f.id}
                  onPress={() => pick(`@${f.username}`)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={`Send to ${f.displayName ?? f.username}`}
                  className={`min-h-11 justify-center rounded-full border px-4 ${on ? 'border-primary bg-primary' : 'border-border bg-card'} active:opacity-80`}
                >
                  <Text variant="bodyStrong" style={on ? { color: '#161411' } : undefined}>@{f.username}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      ) : live && friends.isSuccess ? (
        <Text variant="caption" tone="muted">Add friends to send to them in one tap.</Text>
      ) : null}

      <Input
        label="Amount"
        placeholder="0.00"
        keyboardType="decimal-pad"
        value={amount}
        onChangeText={(t) => {
          setAmount(t);
          setError(null);
        }}
        right={<Text variant="label" tone="muted">USDC</Text>}
        hint={`Available: ${formatUsdc(available)} USDC${live ? ' · Arc Testnet' : ' · demo balance'}`}
        error={error ?? undefined}
      />
      <Button label="Review" size="lg" className="rounded-full" loading={looking} disabled={!to.trim() || !value} onPress={review} />

      <PaymentConfirmDialog
        open={!!recipient}
        onOpenChange={(o) => !o && setRecipient(null)}
        title="Send USDC"
        recipient={recipient ? label(recipient) : ''}
        amount={value || 0}
        balance={available}
        live={live}
        onConfirm={submit}
      />
    </Page>
  );
}
