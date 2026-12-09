import * as React from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, View } from 'react-native';
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Add01Icon, Cancel01Icon, Delete02Icon, Location01Icon } from '@hugeicons/core-free-icons';
import { Button, IconButton } from '@/components/ui/button';
import { Checkbox, RadioGroup, Switch } from '@/components/ui/controls';
import { Icon } from '@/components/ui/icon';
import { Input, Textarea } from '@/components/ui/input';
import { Separator } from '@/components/ui/misc';
import { Select } from '@/components/ui/select';
import { Text } from '@/components/ui/text';
import { RoutePreview } from '@/components/maps/route-preview';
import { difficultyMeta, questCategories } from '@/constants/categories';
import { useAppStore } from '@/hooks/use-app-store';
import { NAIROBI, photos } from '@/services/mock-data';
import type { Checkpoint, Difficulty, QuestCategory, VerificationMethod } from '@/services/types';

const verifyOptions: { value: VerificationMethod; label: string; description: string }[] = [
  { value: 'gps', label: 'GPS check-in', description: 'Be within the checkpoint radius' },
  { value: 'qr', label: 'QR code', description: 'Scan a code placed on site' },
  { value: 'photo', label: 'Photo proof', description: 'Reviewed by you or the community' },
  { value: 'ar', label: 'AR find', description: 'Discover a virtual item through the camera' },
  { value: 'organizer', label: 'Organizer confirms', description: 'You approve each finisher' },
];

const Step = ({ n, title, children }: { n: number; title: string; children: React.ReactNode }) => (
  <View className="mt-8">
    <View className="mb-4 flex-row items-center gap-2.5">
      <View className="h-7 w-7 items-center justify-center rounded-full bg-secondary">
        <Text variant="label" className="text-primary">
          {n}
        </Text>
      </View>
      <Text variant="h2">{title}</Text>
    </View>
    <View className="gap-4">{children}</View>
  </View>
);

export function CreateQuestScreen() {
  const { dispatch, state } = useAppStore();
  const [title, setTitle] = React.useState('');
  const [description, setDescription] = React.useState('');
  const [category, setCategory] = React.useState<QuestCategory>();
  const [difficulty, setDifficulty] = React.useState<Difficulty>('easy');
  const [visibility, setVisibility] = React.useState<'personal' | 'private' | 'public'>('public');
  const [checkpoints, setCheckpoints] = React.useState<Checkpoint[]>([
    { id: 'n1', name: 'Start', location: { latitude: -1.279, longitude: 36.812 }, radiusM: 60, verification: 'gps', reached: false },
  ]);
  const [objectives, setObjectives] = React.useState<string[]>(['']);
  const [limit, setLimit] = React.useState('');
  const [fee, setFee] = React.useState('');
  const [reward, setReward] = React.useState('');
  const [nft, setNft] = React.useState(false);
  const [verification, setVerification] = React.useState<VerificationMethod>('gps');
  const [safetyChecked, setSafetyChecked] = React.useState(false);
  const [errors, setErrors] = React.useState<Record<string, string>>({});

  const addCheckpoint = () => {
    // Placeholder placement: offsets from the last point. A map picker replaces this on native.
    const last = checkpoints[checkpoints.length - 1].location;
    setCheckpoints((c) => [
      ...c,
      { id: `n${c.length + 1}`, name: `Checkpoint ${c.length + 1}`, location: { latitude: last.latitude + (Math.random() - 0.3) * 0.01, longitude: last.longitude + 0.008 }, radiusM: 60, verification, reached: false },
    ]);
  };

  const publish = () => {
    const e: Record<string, string> = {};
    if (title.trim().length < 4) e.title = 'Give your quest a title (4+ characters)';
    if (description.trim().length < 20) e.description = 'Describe it in at least 20 characters';
    if (!category) e.category = 'Pick a category';
    if (checkpoints.length < 2) e.checkpoints = 'Add at least 2 checkpoints';
    const feeN = fee ? Number(fee) : 0;
    const rewardN = reward ? Number(reward) : 0;
    if (Number.isNaN(feeN) || feeN < 0) e.fee = 'Enter a valid amount';
    if (Number.isNaN(rewardN) || rewardN < 0) e.reward = 'Enter a valid amount';
    if (rewardN > state.me.balanceUsdc) e.reward = 'Reward pool is more than your balance';
    if (!safetyChecked) e.safety = 'Confirm the route is safe to publish';
    if (limit && (!Number.isInteger(Number(limit)) || Number(limit) < 1)) e.limit = 'Whole number above 0';
    setErrors(e);
    if (Object.keys(e).length) return;

    dispatch({
      type: 'quest/create',
      quest: {
        id: `q-${Date.now()}`,
        title: title.trim(),
        summary: description.trim().slice(0, 80),
        description: description.trim(),
        cover: photos.goldenHour,
        category: category!,
        difficulty,
        status: 'published',
        visibility,
        location: checkpoints[0].location ?? NAIROBI,
        area: 'Nairobi',
        distanceKm: Math.max(1, checkpoints.length * 1.2),
        durationMin: checkpoints.length * 30,
        entryFeeUsdc: feeN,
        rewardPoolUsdc: rewardN,
        xp: 100 + checkpoints.length * 50,
        nftReward: nft ? `${title.trim()} Badge` : undefined,
        creator: state.me,
        participants: [],
        participantCount: 0,
        participantLimit: limit ? Number(limit) : undefined,
        checkpoints: checkpoints.map((c) => ({ ...c, verification })),
        objectives: objectives.filter(Boolean).map((t, i) => ({ id: `o${i}`, type: 'reach', title: t, done: false })),
        requirements: [],
      },
    });
    router.back();
  };

  return (
    <SafeAreaView edges={['top', 'bottom']} className="flex-1 bg-card">
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} className="flex-1 bg-background">
      <View className="flex-row items-center justify-between border-b border-border bg-card px-4 pb-3" style={{ paddingTop: 8 }}>
        <IconButton icon={Cancel01Icon} label="Close" variant="ghost" onPress={() => router.back()} />
        <Text variant="h3">New quest</Text>
        <Button label="Publish" size="sm" onPress={publish} />
      </View>

      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
        <Pressable
          onPress={() => router.replace('/quest/create-chain')}
          accessibilityRole="button"
          className="mt-4 flex-row items-center gap-3 rounded-card bg-secondary p-4 active:opacity-90"
        >
          <View className="flex-1">
            <Text variant="bodyStrong" tone="inverse">Add a real USDC prize</Text>
            <Text variant="caption" className="text-slate-foreground">LIVE on Arc: the contract holds the prize and pays the winners.</Text>
          </View>
          <Text variant="label" className="text-primary">Start</Text>
        </Pressable>
        <Text variant="caption" tone="muted" className="mt-3">Below: a practice quest. Rewards here are SIMULATED.</Text>
        <Step n={1} title="The basics">
          <Input label="Title" placeholder="e.g. Karura Sunrise Loop" value={title} onChangeText={setTitle} error={errors.title} maxLength={60} />
          <Textarea label="Description" placeholder="What will explorers see, do and discover?" value={description} onChangeText={setDescription} error={errors.description} maxLength={600} />
          <Select
            label="Category"
            value={category}
            onValueChange={setCategory}
            options={(Object.keys(questCategories) as QuestCategory[]).map((k) => ({ value: k, label: questCategories[k].label, icon: questCategories[k].icon }))}
          />
          {errors.category ? (
            <Text variant="caption" tone="destructive" className="-mt-2">
              {errors.category}
            </Text>
          ) : null}
          <Select
            label="Difficulty"
            value={difficulty}
            onValueChange={setDifficulty}
            options={(['easy', 'moderate', 'hard'] as Difficulty[]).map((d) => ({ value: d, label: difficultyMeta[d].label }))}
          />
        </Step>

        <Step n={2} title="Route & checkpoints">
          <RoutePreview checkpoints={checkpoints.length > 1 ? checkpoints : [...checkpoints, { ...checkpoints[0], id: 'ghost' }]} height={150} />
          {checkpoints.map((c, i) => (
            <View key={c.id} className="flex-row items-center gap-3 rounded-input bg-card p-3">
              <View className="h-8 w-8 items-center justify-center rounded-full bg-primary">
                <Text variant="label" className="text-primary-foreground">
                  {i + 1}
                </Text>
              </View>
              <View className="flex-1">
                <Input
                  value={c.name}
                  onChangeText={(t) => setCheckpoints((cs) => cs.map((x) => (x.id === c.id ? { ...x, name: t } : x)))}
                  className="h-10 border-0 bg-muted"
                  accessibilityLabel={`Checkpoint ${i + 1} name`}
                />
              </View>
              {i > 0 ? (
                <Pressable onPress={() => setCheckpoints((cs) => cs.filter((x) => x.id !== c.id))} accessibilityLabel="Remove checkpoint" hitSlop={8}>
                  <Icon icon={Delete02Icon} color="mutedForeground" />
                </Pressable>
              ) : null}
            </View>
          ))}
          <Button label="Add checkpoint on map" variant="outline" leftIcon={Location01Icon} onPress={addCheckpoint} />
          {errors.checkpoints ? (
            <Text variant="caption" tone="destructive">
              {errors.checkpoints}
            </Text>
          ) : null}
          <Text variant="label" className="mt-2">
            How are checkpoints verified?
          </Text>
          <RadioGroup value={verification} onValueChange={setVerification} options={verifyOptions} />
        </Step>

        <Step n={3} title="Objectives">
          {objectives.map((o, i) => (
            <Input
              key={i}
              placeholder={i === 0 ? 'e.g. Photograph the waterfall' : 'Another objective'}
              value={o}
              onChangeText={(t) => setObjectives((os) => os.map((x, j) => (j === i ? t : x)))}
            />
          ))}
          <Button label="Add objective" variant="soft" leftIcon={Add01Icon} onPress={() => setObjectives((o) => [...o, ''])} />
        </Step>

        <Step n={4} title="Who can join">
          <RadioGroup
            value={visibility}
            onValueChange={setVisibility}
            options={[
              { value: 'public', label: 'Public', description: 'Anyone can discover and join' },
              { value: 'private', label: 'Private', description: 'Only friends you invite' },
              { value: 'personal', label: 'Personal', description: 'Just you' },
            ]}
          />
          <Input label="Participant limit" placeholder="No limit" keyboardType="number-pad" value={limit} onChangeText={setLimit} error={errors.limit} />
        </Step>

        <Step n={5} title="Fees & rewards">
          <Input label="Entry fee" placeholder="0 (free)" keyboardType="decimal-pad" value={fee} onChangeText={setFee} error={errors.fee} right={<Text variant="label" tone="muted">USDC</Text>} hint="Held in the quest reward vault and refunded if you cancel." />
          <Input label="Reward pool" placeholder="0" keyboardType="decimal-pad" value={reward} onChangeText={setReward} error={errors.reward} right={<Text variant="label" tone="muted">USDC</Text>} hint="Funded from your wallet when you publish — you’ll confirm first." />
          <Separator />
          <View className="flex-row items-center justify-between">
            <View className="flex-1 pr-4">
              <Text variant="bodyStrong">Mint a completion collectible</Text>
              <Text variant="caption" tone="muted">
                Finishers receive an NFT badge on Arc
              </Text>
            </View>
            <Switch checked={nft} onCheckedChange={setNft} label="Mint a completion collectible" />
          </View>
          <Checkbox label="I’ve checked this route is safe and legal to visit" checked={safetyChecked} onCheckedChange={setSafetyChecked} />
          {errors.safety ? (
            <Text variant="caption" tone="destructive">
              {errors.safety}
            </Text>
          ) : null}
        </Step>

        <Button label="Publish quest" size="lg" fullWidth className="mt-10" onPress={publish} />
      </ScrollView>
    </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
