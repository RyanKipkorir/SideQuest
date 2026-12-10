import * as React from 'react';
import { Alert, Linking, Share, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import * as Location from 'expo-location';
import {
  Award01Icon,
  Clock01Icon,
  Coins01Icon,
  Flag01Icon,
  Location01Icon,
  Navigation03Icon,
  Share08Icon,
  Store01Icon,
  Tick02Icon,
  Ticket01Icon,
  UserGroupIcon,
} from '@hugeicons/core-free-icons';
import { PAYOUT_MODEL_LABELS, fromMinorUnits } from '@sidequest/shared';
import { Badge } from '@/components/ui/badge';
import { Button, IconButton } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Icon, type IconSvgElement } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { Page } from '@/components/shared/page';
import { useArcWallet } from '@/hooks/use-arc-wallet';
import {
  useCancelQuest,
  useChainQuest,
  useCheckIn,
  useFinishQuest,
  useJoinQuest,
  useQuestBalance,
  useQuestChainConfig,
  useQuestVaultAction,
  useSubmitQuest,
  useWithdrawQuestBalance,
} from '@/hooks/use-chain-quests';
import { apiErrorMessage } from '@/hooks/use-social';
import { explorerTx } from '@/constants/arc';

const STATUS: Record<string, { label: string; variant: 'default' | 'primary' | 'outline' | 'epic' }> = {
  review: { label: 'Waiting for staff review', variant: 'outline' },
  rejected: { label: 'Not approved', variant: 'default' },
  permit: { label: 'Draft · not on chain yet', variant: 'outline' },
  pending_review: { label: 'Waiting for review', variant: 'outline' },
  active: { label: 'Live on Arc', variant: 'primary' },
  cancelled: { label: 'Cancelled', variant: 'default' },
  frozen: { label: 'Frozen by moderators', variant: 'default' },
  finalized: { label: 'Settled', variant: 'epic' },
};

const fmt = (iso: string) => new Date(iso).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const usd = (n: number) => `${n.toLocaleString('en-US', { maximumFractionDigits: 2 })} USDC`;

function Fact({ icon, label, value }: { icon: IconSvgElement; label: string; value: string }) {
  return (
    <View className="flex-row items-center gap-3 py-2">
      <Icon icon={icon} color="mutedForeground" />
      <Text tone="muted" className="flex-1">
        {label}
      </Text>
      <Text variant="bodyStrong">{value}</Text>
    </View>
  );
}

/** Ask once, in plain words, before any transaction. */
function confirm(title: string, body: string, action: string, run: () => void) {
  Alert.alert(title, body, [{ text: 'Not now', style: 'cancel' }, { text: action, onPress: run }]);
}

/**
 * LIVE (Phase 4): one on-chain quest on Arc Testnet. Every money step is sent by the player's own wallet
 * after they confirm the amount; the API only signs permits. UNREVIEWED testnet contracts.
 */
export function ChainQuestScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useChainQuest(id);
  const cfg = useQuestChainConfig();
  const wallet = useArcWallet();
  const submit = useSubmitQuest();
  const join = useJoinQuest();
  const finish = useFinishQuest();
  const vaultAction = useQuestVaultAction();
  const cancel = useCancelQuest();
  const withdraw = useWithdrawQuestBalance();
  const checkIn = useCheckIn();
  const balance = useQuestBalance(cfg.data?.vault, wallet.address);
  const [busy, setBusy] = React.useState<string | null>(null);
  const now = q.dataUpdatedAt || 0;

  const fail = (e: unknown) => Alert.alert('Nothing was sent', apiErrorMessage(e));
  const done = (msg: string) => () => Alert.alert('Done', msg);
  const withWallet = (key: string, fn: (account: NonNullable<typeof wallet.account>) => Promise<unknown>, ok: string) => {
    if (!wallet.account) return fail(new Error('Sign in and wait for your wallet first.'));
    setBusy(key);
    fn(wallet.account)
      .then(done(ok))
      .catch(fail)
      .finally(() => setBusy(null));
  };

  if (!q.data) {
    return (
      <Page title="Quest">
        <Text tone="muted">{q.isError ? apiErrorMessage(q.error) : 'Loading…'}</Text>
      </Page>
    );
  }
  const r = q.data;
  const me = r.me;
  const vault = cfg.data?.vault ?? null;
  const running = now >= Date.parse(r.joinOpensAt) && now < Date.parse(r.endsAt);
  const canSettle = r.status === 'active' && now > Date.parse(r.settlesAt);
  const unlockIn = me?.unlockAt ? Date.parse(me.unlockAt) - now : null;
  const st = STATUS[r.status] ?? STATUS.active;

  const nextStop = r.checkpoints.find((c) => !c.checkedInAt) ?? null;
  const checkInHere = async (cpId: string, name: string) => {
    const perm = await Location.requestForegroundPermissionsAsync();
    if (!perm.granted) return fail(new Error('Location is needed to check you reached the checkpoint.'));
    setBusy(`cp:${cpId}`);
    try {
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      await checkIn.mutateAsync({ questId: r.id, checkpointId: cpId, pos: { lat: pos.coords.latitude, lng: pos.coords.longitude, accuracyM: pos.coords.accuracy ?? 100 } });
      Alert.alert('Checked in', `${name} done.`);
    } catch (e) {
      Alert.alert('Not checked in', apiErrorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const finishHere = async () => {
    const perm = await Location.requestForegroundPermissionsAsync();
    if (!perm.granted) return fail(new Error('Location is needed to check you reached the finish.'));
    const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
    withWallet(
      'finish',
      (account) => finish.mutateAsync({ walletAccount: account, questId: r.id, pos: { lat: pos.coords.latitude, lng: pos.coords.longitude, accuracyM: pos.coords.accuracy ?? 100 } }),
      'Your finish is recorded on Arc.',
    );
  };

  return (
    <Page
      title={r.title}
      right={<IconButton icon={Share08Icon} label="Share quest" onPress={() => Share.share({ message: `${r.title} on SideQuest (${usd(r.prizePoolUsdc)} prize): sidequest://quest/chain/${r.id}` }).catch(() => {})} />}
    >
      <View className="flex-row flex-wrap gap-2">
        <Badge label={st.label} variant={st.variant} />
        <Badge label={`${r.tier} tier`} variant="outline" />
        <Badge label="LIVE · Arc Testnet" variant="outline" />
        {r.sponsored ? <Badge label={`Sponsored · ${r.sponsorName ?? 'business'}`} variant="epic" /> : null}
      </View>
      {r.description ? <Text tone="muted">{r.description}</Text> : null}

      <Card className="items-center p-5">
        <Text variant="label" tone="muted">
          PRIZE POOL
        </Text>
        <Text variant="hero">{usd(r.prizePoolUsdc)}</Text>
        <Text variant="caption" tone="muted" className="text-center">
          {PAYOUT_MODEL_LABELS[r.payoutModel]} · up to {r.maxWinners} winner{r.maxWinners === 1 ? '' : 's'}
        </Text>
      </Card>

      <Card className="px-4 py-2">
        <Fact icon={Coins01Icon} label="Entry fee" value={r.entryFeeUsdc ? usd(r.entryFeeUsdc) : 'Free'} />
        <Fact icon={UserGroupIcon} label="Players" value={`${r.joinedCount} joined · ${r.finishedCount} finished`} />
        <Fact icon={Clock01Icon} label="Ends" value={fmt(r.endsAt)} />
        <Fact icon={Flag01Icon} label="Finish" value={`${r.area || 'Pinned spot'} · ${r.radiusM} m`} />
        <Fact icon={Award01Icon} label={r.sponsored ? 'Sponsored by' : 'Created by'} value={r.sponsored ? r.sponsorName ?? 'a business' : `@${r.creatorUsername}`} />
      </Card>

      {r.voucherOffer ? (
        <Card className="flex-row items-center gap-3 p-4">
          <View className="h-11 w-11 items-center justify-center rounded-full bg-primary/15">
            <Icon icon={Ticket01Icon} />
          </View>
          <View className="flex-1">
            <Text variant="bodyStrong">Finishers get: {r.voucherOffer.title}</Text>
            <Text variant="caption" tone="muted">
              From {r.sponsorName} · worth {fromMinorUnits(r.voucherOffer.valueMinor, r.voucherOffer.currency as 'KES' | 'USDC')} {r.voucherOffer.currency}
              {r.voucherOffer.maxVouchers ? ` · first ${r.voucherOffer.maxVouchers} finishers (${Math.max(0, r.voucherOffer.maxVouchers - r.voucherOffer.issued)} left)` : ''}
            </Text>
          </View>
        </Card>
      ) : null}

      {r.checkpoints.length ? (
        <Card className="gap-1 px-4 py-3">
          <Text variant="label" tone="muted">CHECKPOINTS · IN ORDER, THEN THE FINISH</Text>
          {r.checkpoints.map((c) => {
            const isNext = me?.joined && !c.checkedInAt && nextStop?.id === c.id && running && r.status === 'active';
            return (
              <View key={c.id} className="min-h-12 flex-row items-center gap-3 py-1">
                <View className={`h-8 w-8 items-center justify-center rounded-full ${c.checkedInAt ? 'bg-primary' : 'bg-muted'}`}>
                  {c.checkedInAt ? <Icon icon={Tick02Icon} size="small" color="primaryForeground" /> : <Text variant="label">{c.seq}</Text>}
                </View>
                <View className="flex-1">
                  <Text variant="bodyStrong">{c.name}</Text>
                  {c.atMerchant ? (
                    <View className="flex-row items-center gap-1">
                      <Icon icon={Store01Icon} size="small" color="mutedForeground" />
                      <Text variant="caption" tone="muted">{r.sponsorName ?? 'Business'} location</Text>
                    </View>
                  ) : null}
                </View>
                {isNext ? (
                  <Button label="Check in" size="sm" className="rounded-full" loading={busy === `cp:${c.id}`} onPress={() => checkInHere(c.id, c.name)} />
                ) : !c.checkedInAt ? (
                  <IconButton icon={Navigation03Icon} label={`Directions to ${c.name}`} variant="ghost" onPress={() => Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${c.lat},${c.lng}`)} />
                ) : null}
              </View>
            );
          })}
        </Card>
      ) : null}
      <Button
        label="Directions to the finish"
        variant="outline"
        leftIcon={Navigation03Icon}
        className="rounded-full"
        onPress={() => Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${r.lat},${r.lng}`)}
      />

      {/* Creator: publish the draft, or cancel while nobody has joined */}
      {r.isCreator && r.status === 'permit' ? (
        <Button
          label="Publish on Arc"
          size="lg"
          className="rounded-full"
          loading={busy === 'publish'}
          onPress={() =>
            confirm(
              'Publish this quest?',
              `Your wallet sends ${usd(r.prizePoolUsdc + r.depositUsdc + r.creationFeeUsdc)}: ${usd(r.prizePoolUsdc)} prize, ${usd(r.depositUsdc)} refundable deposit${r.creationFeeUsdc ? `, ${usd(r.creationFeeUsdc)} fee` : ''}. Testnet contracts, not audited.`,
              'Approve and publish',
              () => withWallet('publish', (a) => submit.mutateAsync({ walletAccount: a, questId: r.id }), 'Your quest is on Arc. It shows as live in a few seconds.'),
            )
          }
        />
      ) : null}
      {r.isCreator && r.status === 'active' && r.joinedCount === 0 && r.chainQuestId && cfg.data?.registry ? (
        <Button
          label="Cancel quest"
          variant="outline"
          className="rounded-full"
          loading={busy === 'cancel'}
          onPress={() =>
            confirm('Cancel this quest?', 'The prize and deposit go back to your quest balance. The creation fee is not refunded.', 'Cancel quest', () =>
              withWallet('cancel', (a) => cancel.mutateAsync({ walletAccount: a, registry: cfg.data!.registry!, chainQuestId: r.chainQuestId! }), 'Quest cancelled.'),
            )
          }
        />
      ) : null}

      {/* Player */}
      {!r.isCreator && r.status === 'active' && running && !me?.joined ? (
        <Button
          label={r.entryFeeUsdc ? `Join for ${usd(r.entryFeeUsdc)}` : 'Join quest'}
          size="lg"
          className="rounded-full"
          loading={busy === 'join'}
          onPress={() =>
            confirm(
              'Join this quest?',
              r.entryFeeUsdc ? `Your wallet pays the ${usd(r.entryFeeUsdc)} entry fee into the quest vault. Testnet contracts, not audited.` : 'No USDC moves; your wallet signs the join.',
              'Join',
              () => withWallet('join', (a) => join.mutateAsync({ walletAccount: a, questId: r.id }), 'You joined. Head to the finish before it ends.'),
            )
          }
        />
      ) : null}
      {me?.joined && !me.finished && running && r.status === 'active' && nextStop ? (
        <Text variant="caption" tone="muted" className="text-center">Check in at {nextStop.name} next. The finish opens after the last checkpoint.</Text>
      ) : null}
      {me?.joined && !me.finished && running && r.status === 'active' && !nextStop ? (
        <Button label="I’m at the finish" leftIcon={Location01Icon} size="lg" className="rounded-full" loading={busy === 'finish'} onPress={finishHere} />
      ) : null}
      {me?.finished ? (
        <Card className="p-4">
          <Text variant="bodyStrong">You finished{me.rank ? ` #${me.rank}` : ''}.</Text>
          <Text tone="muted">
            {me.winningsUsdc
              ? `You won ${usd(me.winningsUsdc)}.`
              : me.gotPrize === false
                ? 'All prize places were taken before you finished.'
                : r.payoutModel === 1
                  ? 'Your prize appears here once it is confirmed.'
                  : `Prizes are worked out when the quest settles (${fmt(r.settlesAt)}).`}
          </Text>
        </Card>
      ) : null}
      {me?.winningsUsdc && !me.winningsCredited && r.chainQuestId && vault ? (
        <Button
          label={unlockIn && unlockIn > 0 ? `Claim unlocks ${fmt(me.unlockAt!)}` : `Claim ${usd(me.winningsUsdc)}`}
          size="lg"
          className="rounded-full"
          disabled={!!unlockIn && unlockIn > 0}
          loading={busy === 'claim'}
          onPress={() => withWallet('claim', (a) => vaultAction.mutateAsync({ walletAccount: a, vault, fn: 'claimWinnings', chainQuestId: r.chainQuestId! }), 'Prize moved to your quest balance. Withdraw it below.')}
        />
      ) : null}
      {r.status === 'frozen' && me?.joined && r.chainQuestId && vault ? (
        <Button
          label="Get my entry fee back"
          className="rounded-full"
          loading={busy === 'refund'}
          onPress={() => withWallet('refund', (a) => vaultAction.mutateAsync({ walletAccount: a, vault, fn: 'claimEntryRefund', chainQuestId: r.chainQuestId! }), 'Entry fee moved to your quest balance.')}
        />
      ) : null}
      {canSettle && r.chainQuestId && vault ? (
        <Button
          label="Settle quest"
          variant="outline"
          className="rounded-full"
          loading={busy === 'settle'}
          onPress={() =>
            confirm('Settle this quest?', 'Works out the prizes and returns what is left to the creator. Anyone may do this; you only pay the network fee.', 'Settle', () =>
              withWallet('settle', (a) => vaultAction.mutateAsync({ walletAccount: a, vault, fn: 'finalize', chainQuestId: r.chainQuestId! }), 'Quest settled.'),
            )
          }
        />
      ) : null}

      {balance.data && balance.data > 0n && vault ? (
        <Card className="flex-row items-center gap-3 p-4">
          <View className="flex-1">
            <Text variant="label" tone="muted">
              YOUR QUEST BALANCE
            </Text>
            <Text variant="h3">{usd(Number(balance.data) / 1e6)}</Text>
          </View>
          <Button
            label="Withdraw"
            className="rounded-full"
            loading={busy === 'withdraw'}
            onPress={() =>
              confirm('Withdraw to your wallet?', `${usd(Number(balance.data) / 1e6)} moves from the quest vault to your wallet.`, 'Withdraw', () =>
                withWallet('withdraw', (a) => withdraw.mutateAsync({ walletAccount: a, vault }), 'Sent to your wallet.'),
              )
            }
          />
        </Card>
      ) : null}
      {me?.finished && r.voucherOffer ? (
        <Button label="My vouchers" variant="outline" leftIcon={Ticket01Icon} className="rounded-full" onPress={() => router.push('/vouchers')} />
      ) : null}
      {r.createTx ? (
        <Button label="View on Arc explorer" variant="ghost" onPress={() => Linking.openURL(explorerTx(r.createTx!))} />
      ) : null}
    </Page>
  );
}
