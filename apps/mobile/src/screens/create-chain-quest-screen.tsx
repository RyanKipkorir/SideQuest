import * as React from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, View } from 'react-native';
import { router } from 'expo-router';
import * as Location from 'expo-location';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  ArrowLeft01Icon,
  Bicycle01Icon,
  Cancel01Icon,
  Delete02Icon,
  FootballIcon,
  Flag01Icon,
  Location01Icon,
  RunningShoesIcon,
  TentIcon,
  Telescope01Icon,
  WalkingIcon,
  MountainIcon,
} from '@hugeicons/core-free-icons';
import {
  MAX_CHECKPOINTS,
  PAYOUT_MODEL_LABELS,
  QUEST_GENRES,
  QUEST_GENRE_LABELS,
  defaultRankSplit,
  difficultyForDistance,
  distanceMetres,
  type QuestGenre,
} from '@sidequest/shared';
import { Button, IconButton } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Icon, type IconSvgElement } from '@/components/ui/icon';
import { Input, Textarea } from '@/components/ui/input';
import { Text } from '@/components/ui/text';
import { Page } from '@/components/shared/page';
import { PickMap, type PickPoint } from '@/components/maps/pick-map';
import { useArcWallet } from '@/hooks/use-arc-wallet';
import { useCreateQuestPermit, useQuestChainConfig, useSubmitQuest } from '@/hooks/use-chain-quests';
import { apiErrorMessage } from '@/hooks/use-social';
import { cn } from '@/lib/utils';
import { NAIROBI } from '@/services/mock-data';
import { shadow } from '@/theme/tokens';

const GENRE_ICON: Record<QuestGenre, IconSvgElement> = {
  run: RunningShoesIcon,
  cycling: Bicycle01Icon,
  hiking: MountainIcon,
  walk: WalkingIcon,
  sport: FootballIcon,
  camping: TentIcon,
  discovery: Telescope01Icon,
};
/** Rough pace per activity, used for the time estimate on the route step. */
const GENRE_KMH: Record<QuestGenre, number> = { run: 9, cycling: 18, hiking: 4, walk: 5, sport: 6, camping: 4, discovery: 4 };
const DIFFICULTY_COPY = { easy: 'Easy · under 1 km', moderate: 'Moderate · 1–5 km', hard: 'Hard · over 5 km' } as const;

const STEPS = ['genre', 'basics', 'route', 'prize', 'review'] as const;
type StepId = (typeof STEPS)[number];
const STEP_TITLE: Record<StepId, [string, string]> = {
  genre: ['Pick the', 'Activity'],
  basics: ['Name your', 'Quest'],
  route: ['Pin the', 'Route'],
  prize: ['Set the', 'Prize'],
  review: ['Check and', 'Publish'],
};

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

const formatKm = (m: number) => (m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(1)} km`);

/**
 * LIVE (Phase 4): create a quest with a USDC prize on Arc Testnet, one step at a time like onboarding:
 * activity → name → route on the map (finish and optional checkpoints) → prize → review. Difficulty comes
 * from how far the finish is from where you stand. Nothing moves until you confirm the exact total.
 */
export function CreateChainQuestScreen() {
  const cfg = useQuestChainConfig();
  const wallet = useArcWallet();
  const permit = useCreateQuestPermit();
  const submit = useSubmitQuest();

  const [step, setStep] = React.useState<StepId>('genre');
  const [genre, setGenre] = React.useState<QuestGenre | null>(null);
  const [title, setTitle] = React.useState('');
  const [description, setDescription] = React.useState('');
  const [area, setArea] = React.useState('');
  const [here, setHere] = React.useState<PickPoint | null>(null);
  const [locating, setLocating] = React.useState(true);
  const [finish, setFinish] = React.useState<PickPoint | null>(null);
  const [checkpoints, setCheckpoints] = React.useState<(PickPoint & { name: string })[]>([]);
  const [pinMode, setPinMode] = React.useState<'finish' | 'checkpoint'>('finish');
  const [model, setModel] = React.useState<0 | 1 | 2>(1);
  const [winners, setWinners] = React.useState('3');
  const [prize, setPrize] = React.useState('5');
  const [fee, setFee] = React.useState('0');
  const [hours, setHours] = React.useState('48');
  const [busy, setBusy] = React.useState(false);

  // Where the creator stands: centres the map and decides the difficulty.
  React.useEffect(() => {
    let live = true;
    (async () => {
      try {
        const perm = await Location.requestForegroundPermissionsAsync();
        if (!perm.granted) return;
        const p = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
        if (live) setHere({ lat: p.coords.latitude, lng: p.coords.longitude });
      } catch {
        /* no location: the map opens on Nairobi and difficulty uses the route */
      } finally {
        if (live) setLocating(false);
      }
    })();
    return () => {
      live = false;
    };
  }, []);

  // Distance that decides difficulty: from you to the finish; without your location, along the pinned route.
  const route = [...checkpoints, ...(finish ? [finish] : [])];
  const distance = finish
    ? here
      ? distanceMetres(here, finish)
      : route.slice(1).reduce((sum, p, i) => sum + distanceMetres(route[i], p), 0)
    : null;
  const difficulty = distance != null ? difficultyForDistance(distance) : null;
  const minutes = distance != null && genre ? Math.max(5, Math.round((distance / 1000 / GENRE_KMH[genre]) * 60)) : null;

  if (cfg.data && !cfg.data.enabled) {
    return (
      <Page title="Quest with a prize">
        <Text tone="muted">On-chain quests are switched off on this server. Quests you create in the app stay SIMULATED.</Text>
      </Page>
    );
  }

  const index = STEPS.indexOf(step);
  const back = () => (index === 0 ? router.back() : setStep(STEPS[index - 1]));
  const next = () => setStep(STEPS[index + 1]);

  const pick = (p: PickPoint) => {
    if (pinMode === 'finish') return setFinish(p);
    if (checkpoints.length >= MAX_CHECKPOINTS) return Alert.alert('That’s plenty', `Up to ${MAX_CHECKPOINTS} checkpoints.`);
    setCheckpoints((cs) => [...cs, { ...p, name: `Checkpoint ${cs.length + 1}` }]);
  };

  const publish = async () => {
    if (!wallet.account) return Alert.alert('Sign in first', 'Your wallet sends the prize, so you need to be signed in.');
    if (!finish || !genre || !difficulty) return;
    const maxWinners = Number(winners);
    setBusy(true);
    try {
      const p = await permit.mutateAsync({
        title: title.trim(),
        description: description.trim(),
        category: genre,
        difficulty,
        area: area.trim(),
        lat: finish.lat,
        lng: finish.lng,
        radiusM: 75,
        payoutModel: model,
        maxWinners,
        rankSplitBps: model === 2 ? defaultRankSplit(maxWinners) : undefined,
        entryFeeUsdc: Number(fee) || 0,
        prizePoolUsdc: Number(prize),
        durationHours: Number(hours),
        checkpoints: checkpoints.map((c) => ({ name: c.name.trim() || 'Checkpoint', lat: c.lat, lng: c.lng })),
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

  const prizeOk = Number(prize) > 0 && Number(winners) >= 1 && Number(hours) >= 1;
  const primary: { label: string; onPress: () => void; disabled?: boolean } = {
    genre: { label: 'Next', onPress: next, disabled: !genre },
    basics: { label: 'Next', onPress: next, disabled: title.trim().length < 3 },
    route: { label: 'Next', onPress: next, disabled: !finish },
    prize: { label: 'Review', onPress: next, disabled: !prizeOk },
    review: { label: 'Publish on Arc', onPress: publish, disabled: !finish || !genre },
  }[step];

  return (
    <SafeAreaView edges={['top', 'bottom']} className="flex-1 bg-background">
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} className="flex-1">
        <View className="flex-row items-center justify-between px-4 pt-2">
          <IconButton icon={index === 0 ? Cancel01Icon : ArrowLeft01Icon} label={index === 0 ? 'Close' : 'Back'} onPress={back} />
          <Text variant="label" tone="muted">LIVE · ARC TESTNET</Text>
        </View>

        <View className="px-5 pt-3">
          <Text variant="label" className="text-ring">
            STEP {index + 1} OF {STEPS.length} · {step.toUpperCase()}
          </Text>
          <Text variant="hero" className="mt-1 leading-tight">
            {STEP_TITLE[step][0]}
            {'\n'}
            {STEP_TITLE[step][1]}
          </Text>
        </View>

        {step === 'route' ? (
          <View className="flex-1 gap-3 px-5 pt-3">
            <View className="flex-row gap-2">
              <Choice
                value={pinMode}
                onChange={setPinMode}
                options={[
                  { value: 'finish', label: finish ? 'Move finish' : 'Pin finish' },
                  { value: 'checkpoint', label: `Add checkpoint (${checkpoints.length})` },
                ]}
              />
            </View>
            <View className="min-h-64 flex-1" style={shadow.sm}>
              <PickMap center={here ?? finish ?? { lat: NAIROBI.latitude, lng: NAIROBI.longitude }} finish={finish} checkpoints={checkpoints} onPick={pick} />
            </View>
            <Card className="gap-2 p-4">
              {finish ? (
                <View className="flex-row items-center gap-2">
                  <Icon icon={Flag01Icon} size="small" />
                  <Text variant="bodyStrong" className="flex-1">
                    Finish {distance != null ? `· ${formatKm(distance)}${here ? ' from you' : ' route'}` : ''}
                  </Text>
                  {difficulty ? (
                    <View className={cn('rounded-full px-3 py-1', difficulty === 'easy' ? 'bg-success' : difficulty === 'moderate' ? 'bg-warning' : 'bg-destructive')}>
                      <Text variant="meta" className="font-sans-bold text-white">{DIFFICULTY_COPY[difficulty]}</Text>
                    </View>
                  ) : null}
                </View>
              ) : (
                <Text variant="caption" tone="muted">
                  {pinMode === 'finish' ? 'Tap the map where players finish.' : 'Tap the map to drop checkpoints, in the order players visit them.'}
                  {locating ? ' Finding you…' : ''}
                </Text>
              )}
              {minutes && genre ? (
                <Text variant="meta" tone="muted">
                  About {minutes} min of {QUEST_GENRE_LABELS[genre].toLowerCase()}. Players must reach within 75 m.
                </Text>
              ) : null}
              {here ? (
                <Button label="Finish where I stand" variant="ghost" size="sm" leftIcon={Location01Icon} onPress={() => setFinish(here)} />
              ) : null}
            </Card>
            {checkpoints.length ? (
              <ScrollView style={{ maxHeight: 132 }} contentContainerStyle={{ gap: 6 }} keyboardShouldPersistTaps="handled">
                {checkpoints.map((c, i) => (
                  <View key={i} className="flex-row items-center gap-2 rounded-input bg-card px-3 py-1">
                    <View className="h-7 w-7 items-center justify-center rounded-full bg-secondary">
                      <Text variant="label" className="text-primary">{i + 1}</Text>
                    </View>
                    <View className="flex-1">
                      <Input
                        value={c.name}
                        onChangeText={(t) => setCheckpoints((cs) => cs.map((x, j) => (j === i ? { ...x, name: t } : x)))}
                        className="h-10 border-0 bg-muted"
                        accessibilityLabel={`Checkpoint ${i + 1} name`}
                        maxLength={80}
                      />
                    </View>
                    <Pressable onPress={() => setCheckpoints((cs) => cs.filter((_, j) => j !== i))} accessibilityLabel={`Remove checkpoint ${i + 1}`} hitSlop={8}>
                      <Icon icon={Delete02Icon} color="mutedForeground" size="small" />
                    </Pressable>
                  </View>
                ))}
              </ScrollView>
            ) : null}
          </View>
        ) : (
          <ScrollView contentContainerStyle={{ padding: 20, gap: 12 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            {step === 'genre' ? (
              <View className="flex-row flex-wrap gap-3">
                {QUEST_GENRES.map((g) => {
                  const on = genre === g;
                  return (
                    <Pressable
                      key={g}
                      onPress={() => setGenre(g)}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: on }}
                      className={cn('w-[30.5%] items-center gap-2 rounded-card border-2 p-4', on ? 'border-primary bg-primary' : 'border-transparent bg-card')}
                      style={shadow.sm}
                    >
                      <Icon icon={GENRE_ICON[g]} color={on ? 'primaryForeground' : 'foreground'} />
                      <Text variant="label" className={on ? 'text-primary-foreground' : undefined}>
                        {QUEST_GENRE_LABELS[g]}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            ) : null}

            {step === 'basics' ? (
              <>
                <Input label="Title" value={title} onChangeText={setTitle} placeholder={genre === 'cycling' ? 'Ngong Road ride' : 'Karura waterfall run'} maxLength={80} />
                <Textarea label="What to do" value={description} onChangeText={setDescription} placeholder="Reach the waterfall viewpoint before Sunday." maxLength={1000} />
                <Input label="Area" value={area} onChangeText={setArea} placeholder="Karura Forest" maxLength={80} />
              </>
            ) : null}

            {step === 'prize' ? (
              <>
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
              </>
            ) : null}

            {step === 'review' && genre && finish ? (
              <Card className="gap-3 p-5">
                <View className="flex-row items-center gap-3">
                  <View className="h-12 w-12 items-center justify-center rounded-full bg-primary">
                    <Icon icon={GENRE_ICON[genre]} color="primaryForeground" />
                  </View>
                  <View className="flex-1">
                    <Text variant="h3" numberOfLines={2}>{title.trim()}</Text>
                    <Text variant="caption" tone="muted">
                      {QUEST_GENRE_LABELS[genre]}
                      {area.trim() ? ` · ${area.trim()}` : ''}
                    </Text>
                  </View>
                </View>
                {[
                  ['Difficulty', difficulty ? DIFFICULTY_COPY[difficulty] : '—'],
                  ['Distance', distance != null ? `${formatKm(distance)}${here ? ' from you' : ''}` : '—'],
                  ['Checkpoints', checkpoints.length ? `${checkpoints.length}, in order` : 'None: straight to the finish'],
                  ['Prize', `${prize} USDC · ${winners} winner${winners === '1' ? '' : 's'}`],
                  ['Entry fee', Number(fee) ? `${fee} USDC` : 'Free'],
                  ['Runs for', `${hours} hours`],
                ].map(([k, v]) => (
                  <View key={k} className="flex-row justify-between gap-4">
                    <Text variant="caption" tone="muted">{k}</Text>
                    <Text variant="caption" className="flex-1 text-right">{v}</Text>
                  </View>
                ))}
                <Text variant="meta" tone="muted">
                  Next you’ll see the exact USDC total before your wallet approves anything.
                </Text>
              </Card>
            ) : null}
          </ScrollView>
        )}

        <View className="gap-3 px-5 pb-3 pt-3">
          <View className="flex-row justify-center gap-1.5">
            {STEPS.map((s, i) => (
              <View key={s} className={cn('h-1.5 rounded-full', i === index ? 'w-8 bg-primary' : i < index ? 'w-4 bg-secondary' : 'w-4 bg-border')} />
            ))}
          </View>
          <Button label={primary.label} size="lg" className="rounded-full" loading={busy} disabled={primary.disabled} onPress={primary.onPress} />
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
