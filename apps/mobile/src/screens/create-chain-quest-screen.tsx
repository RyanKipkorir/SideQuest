import * as React from 'react';
import { Alert, Pressable, View } from 'react-native';
import { router } from 'expo-router';
import * as Location from 'expo-location';
import { Location01Icon } from '@hugeicons/core-free-icons';
import { PAYOUT_MODEL_LABELS, defaultRankSplit } from '@sidequest/shared';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input, Textarea } from '@/components/ui/input';
import { Text } from '@/components/ui/text';
import { Page } from '@/components/shared/page';
import { useArcWallet } from '@/hooks/use-arc-wallet';
import { useCreateQuestPermit, useQuestChainConfig, useSubmitQuest } from '@/hooks/use-chain-quests';
import { apiErrorMessage } from '@/hooks/use-social';
import { cn } from '@/lib/utils';

function Choice<T extends string | number>({ value, options, onChange }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <View className="flex-row flex-wrap gap-2">
      {options.map((o) => (
        <Pressable
          key={String(o.value)}
          onPress={() => onChange(o.value)}
          accessibilityRole="radio"
          accessibilityState={{ checked: o.value === value }}
          className={cn('rounded-full border px-4 py-2', o.value === value ? 'border-primary bg-primary' : 'border-border bg-card')}
        >
          <Text variant="label" className={o.value === value ? 'text-primary-foreground' : undefined}>
            {o.label}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

/**
 * LIVE (Phase 4): create a quest with a USDC prize on Arc Testnet. The finish point is where you stand
 * (or anywhere you pin later). Step 1 saves it and gets a signed permit; step 2 asks you to confirm the
 * exact total before your wallet approves and publishes. Nothing moves before that confirmation.
 */
export function CreateChainQuestScreen() {
  const cfg = useQuestChainConfig();
  const wallet = useArcWallet();
  const permit = useCreateQuestPermit();
  const submit = useSubmitQuest();
  const [title, setTitle] = React.useState('');
  const [description, setDescription] = React.useState('');
  const [area, setArea] = React.useState('');
  const [difficulty, setDifficulty] = React.useState<'easy' | 'moderate' | 'hard'>('moderate');
  const [model, setModel] = React.useState<0 | 1 | 2>(1);
  const [winners, setWinners] = React.useState('3');
  const [prize, setPrize] = React.useState('5');
  const [fee, setFee] = React.useState('0');
  const [hours, setHours] = React.useState('48');
  const [spot, setSpot] = React.useState<{ lat: number; lng: number } | null>(null);
  const [busy, setBusy] = React.useState(false);

  const pin = async () => {
    const perm = await Location.requestForegroundPermissionsAsync();
    if (!perm.granted) return Alert.alert('Location needed', 'The finish point is set from where you stand.');
    const p = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
    setSpot({ lat: p.coords.latitude, lng: p.coords.longitude });
  };

  if (cfg.data && !cfg.data.enabled) {
    return (
      <Page title="Quest with a prize">
        <Text tone="muted">On-chain quests are switched off on this server. Quests you create in the app stay SIMULATED.</Text>
      </Page>
    );
  }

  const go = async () => {
    if (!wallet.account) return Alert.alert('Sign in first', 'Your wallet sends the prize, so you need to be signed in.');
    if (!spot) return Alert.alert('Pin the finish', 'Stand at the finish and tap “Use my location”.');
    const maxWinners = Number(winners);
    setBusy(true);
    try {
      const p = await permit.mutateAsync({
        title: title.trim(), description: description.trim(), category: 'adventure', difficulty, area: area.trim(), lat: spot.lat, lng: spot.lng, radiusM: 75,
        payoutModel: model, maxWinners, rankSplitBps: model === 2 ? defaultRankSplit(maxWinners) : undefined,
        entryFeeUsdc: Number(fee) || 0, prizePoolUsdc: Number(prize), durationHours: Number(hours),
      });
      setBusy(false);
      Alert.alert(
        'Publish on Arc?',
        `Your wallet sends ${p.approve.amountUsdc} USDC (prize ${prize}, refundable deposit and any fee). Testnet contracts, not audited.`,
        [
          { text: 'Keep as draft', style: 'cancel', onPress: () => router.replace({ pathname: '/quest/chain/[id]', params: { id: p.questId } }) },
          {
            text: 'Approve and publish',
            onPress: () => {
              setBusy(true);
              submit
                .mutateAsync({ walletAccount: wallet.account!, questId: p.questId })
                .then(() => router.replace({ pathname: '/quest/chain/[id]', params: { id: p.questId } }))
                .catch((e) => Alert.alert('Not published', `${apiErrorMessage(e)} Your draft is saved; publish it from the quest page.`))
                .finally(() => setBusy(false));
            },
          },
        ],
      );
    } catch (e) {
      setBusy(false);
      Alert.alert('Could not create', apiErrorMessage(e));
    }
  };

  return (
    <Page title="Quest with a prize">
      <Text tone="muted">LIVE on Arc Testnet: the prize is held by the quest vault and paid to winners by the contract.</Text>
      <Input label="Title" value={title} onChangeText={setTitle} placeholder="Karura waterfall run" maxLength={80} />
      <Textarea label="What to do" value={description} onChangeText={setDescription} placeholder="Reach the waterfall viewpoint before Sunday." maxLength={1000} />
      <Input label="Area" value={area} onChangeText={setArea} placeholder="Karura Forest" maxLength={80} />

      <Card className="gap-2 p-4">
        <Text variant="bodyStrong">Finish point</Text>
        <Text tone="muted">{spot ? `${spot.lat.toFixed(5)}, ${spot.lng.toFixed(5)} · players must reach within 75 m` : 'Not set'}</Text>
        <Button label="Use my location" variant="outline" leftIcon={Location01Icon} className="rounded-full" onPress={pin} />
      </Card>

      <Text variant="label" tone="muted">DIFFICULTY</Text>
      <Choice value={difficulty} onChange={setDifficulty} options={[{ value: 'easy', label: 'Easy' }, { value: 'moderate', label: 'Moderate' }, { value: 'hard', label: 'Hard' }]} />
      <Text variant="label" tone="muted">HOW THE PRIZE IS PAID</Text>
      <Choice value={model} onChange={setModel} options={[{ value: 1, label: 'First to finish' }, { value: 0, label: 'Split equally' }, { value: 2, label: 'By place' }]} />
      <Text variant="caption" tone="muted">{PAYOUT_MODEL_LABELS[model]}</Text>

      <View className="flex-row gap-3">
        <View className="flex-1">
          <Input label="Prize (USDC)" value={prize} onChangeText={setPrize} keyboardType="decimal-pad" />
        </View>
        <View className="flex-1">
          <Input label="Winners" value={winners} onChangeText={setWinners} keyboardType="number-pad" />
        </View>
      </View>
      <View className="flex-row gap-3">
        <View className="flex-1">
          <Input label="Entry fee (USDC)" value={fee} onChangeText={setFee} keyboardType="decimal-pad" />
        </View>
        <View className="flex-1">
          <Input label="Runs for (hours)" value={hours} onChangeText={setHours} keyboardType="number-pad" />
        </View>
      </View>
      <Text variant="caption" tone="muted">
        You also lock a refundable deposit ({(cfg.data?.depositBps ?? 1000) / 100}% of the prize), returned when the quest settles. For 18+ only.
      </Text>
      <Button label="Continue" size="lg" className="mt-2 rounded-full" loading={busy} disabled={title.trim().length < 3 || !Number(prize)} onPress={go} />
    </Page>
  );
}
