import * as React from 'react';
import { ScrollView, View } from 'react-native';
import { Image } from 'expo-image';
import Animated, { Easing, FadeIn, useAnimatedStyle, useSharedValue, withRepeat, withSequence, withTiming } from 'react-native-reanimated';
import { CheckmarkCircle02Icon, Clock01Icon, Coins01Icon, DiceIcon, Location01Icon, Route01Icon, ShuffleIcon, SparklesIcon, ZapIcon } from '@hugeicons/core-free-icons';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { PressableScale } from '@/components/ui/pressable-scale';
import { Sheet } from '@/components/ui/sheet';
import { Text } from '@/components/ui/text';
import { ChipGroup, Switch } from '@/components/ui/controls';
import { RoutePreview } from '@/components/maps/route-preview';
import { difficultyMeta, questCategories } from '@/constants/categories';
import { useAppStore } from '@/hooks/use-app-store';
import { formatDistance, formatDuration } from '@/lib/utils';
import { DEMO_USER_LOCATION } from '@/services/mock-data';
import { pickRandomQuest, type RandomQuestPick } from '@/services/random-quest';
import { shadow } from '@/theme/tokens';

/** Home entry point — lime tile with a gently rocking die. */
export function RandomQuestCard({ onPress }: { onPress: () => void }) {
  const rot = useSharedValue(0);
  React.useEffect(() => {
    rot.value = withRepeat(withSequence(withTiming(-10, { duration: 900, easing: Easing.inOut(Easing.quad) }), withTiming(10, { duration: 900, easing: Easing.inOut(Easing.quad) })), -1, true);
  }, [rot]);
  const dieStyle = useAnimatedStyle(() => ({ transform: [{ rotate: `${rot.value}deg` }] }));

  return (
    <PressableScale onPress={onPress} accessibilityLabel="Generate a random quest" className="mx-5 flex-row items-center gap-4 overflow-hidden rounded-promo bg-primary p-5" style={shadow.sm}>
      {/* concentric rings: subtle "radar" texture, drawn from the palette */}
      <View pointerEvents="none" className="absolute -right-10 -top-10 h-44 w-44 rounded-full border-[18px] border-accent opacity-70" />
      <View pointerEvents="none" className="absolute -right-2 -top-2 h-28 w-28 rounded-full border-[10px] border-accent opacity-70" />
      <View className="flex-1">
        <Text variant="h2" className="text-primary-foreground">
          Random Quest
        </Text>
        <Text variant="caption" className="mt-1 text-primary-foreground/75">
          We’ll pick an adventure that fits where you are, your interests and what’s in your wallet.
        </Text>
        <View className="mt-3 flex-row items-center gap-1.5 self-start rounded-full bg-secondary px-3 py-1.5">
          <Icon icon={SparklesIcon} size="inline" color="primary" strokeWidth={2} />
          <Text variant="label" className="text-white">
            Roll the dice
          </Text>
        </View>
      </View>
      <Animated.View style={dieStyle}>
        <View className="h-16 w-16 items-center justify-center rounded-promo bg-secondary">
          <Icon icon={DiceIcon} size={34} color="primary" strokeWidth={1.8} />
        </View>
      </Animated.View>
    </PressableScale>
  );
}

const timeOptions = [
  { value: '60', label: '1 hour' },
  { value: '180', label: '3 hours' },
  { value: '360', label: 'Half day' },
  { value: '1440', label: 'All day' },
] as const;

/** Bottom sheet: preferences → rolled quest. Never joins or pays without a further explicit confirmation. */
export function RandomQuestSheet({ open, onOpenChange, onView }: { open: boolean; onOpenChange: (o: boolean) => void; onView: (id: string) => void }) {
  const { state } = useAppStore();
  const [time, setTime] = React.useState<(typeof timeOptions)[number]['value']>('360');
  const [includePaid, setIncludePaid] = React.useState(true);
  const [pick, setPick] = React.useState<RandomQuestPick | null | undefined>(undefined);
  const [rolling, setRolling] = React.useState(false);

  const roll = () => {
    setRolling(true);
    setTimeout(() => {
      setPick(
        pickRandomQuest(
          { quests: state.quests, balanceUsdc: state.me.balanceUsdc, location: DEMO_USER_LOCATION, availableMinutes: Number(time), maxDistanceKm: 120, interests: state.me.interests, includePaid },
          pick?.quest.id,
        ),
      );
      setRolling(false);
    }, 650);
  };

  // Closing the sheet forgets the last pick (adjusted during render, not in an effect).
  const [wasOpen, setWasOpen] = React.useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (!open) setPick(undefined);
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange} snapPoints={[0.86]} title="Random Quest">
      <ScrollView contentContainerClassName="px-5 pb-6">
        {pick === undefined ? (
          <View>
            <Text variant="body" tone="muted" className="text-center">
              Set your limits and we’ll find something worth the trip.
            </Text>
            <Text variant="label" className="mb-2 mt-6">
              How much time do you have?
            </Text>
            <ChipGroup value={time} onChange={setTime} options={[...timeOptions]} />
            <View className="mt-6 flex-row items-center justify-between rounded-input bg-muted p-4">
              <View className="flex-1 pr-4">
                <Text variant="bodyStrong">Include paid quests</Text>
                <Text variant="caption" tone="muted">
                  Only quests you can afford from {state.me.balanceUsdc.toFixed(2)} USDC. You’ll confirm before paying.
                </Text>
              </View>
              <Switch checked={includePaid} onCheckedChange={setIncludePaid} label="Include paid quests" />
            </View>
            <Button label="Roll a quest" leftIcon={DiceIcon} size="lg" fullWidth className="mt-6" loading={rolling} onPress={roll} />
          </View>
        ) : pick === null ? (
          <View className="items-center py-8">
            <Text variant="h3">Nothing fits right now</Text>
            <Text variant="body" tone="muted" className="mt-1 text-center">
              Try more time, or include paid quests.
            </Text>
            <Button label="Change limits" variant="outline" className="mt-5" onPress={() => setPick(undefined)} />
          </View>
        ) : (
          <Animated.View key={pick.quest.id} entering={FadeIn.duration(300)}>
            <View className="overflow-hidden rounded-promo">
              <Image source={{ uri: pick.quest.cover }} style={{ width: '100%', height: 180 }} contentFit="cover" transition={250} />
            </View>
            <View className="mt-4 flex-row gap-2">
              <Badge label={questCategories[pick.quest.category].label} icon={questCategories[pick.quest.category].icon} />
              <Badge label={difficultyMeta[pick.quest.difficulty].label} variant={difficultyMeta[pick.quest.difficulty].badge} dot />
            </View>
            <Text variant="h1" className="mt-2">
              {pick.quest.title}
            </Text>
            <Text variant="body" tone="muted" className="mt-1">
              {pick.quest.summary}
            </Text>
            <View className="mt-4 flex-row flex-wrap gap-2">
              {[
                { icon: Route01Icon, label: formatDistance(pick.quest.distanceKm) },
                { icon: Clock01Icon, label: formatDuration(pick.quest.durationMin) },
                { icon: Coins01Icon, label: pick.quest.entryFeeUsdc ? `${pick.quest.entryFeeUsdc} USDC` : 'Free' },
                { icon: ZapIcon, label: `${pick.quest.xp} XP` },
                { icon: Location01Icon, label: `${pick.kmAway.toFixed(0)} km away` },
              ].map((m) => (
                <View key={m.label} className="flex-row items-center gap-1.5 rounded-control bg-muted px-2.5 py-1.5">
                  <Icon icon={m.icon} size="inline" />
                  <Text variant="label">{m.label}</Text>
                </View>
              ))}
            </View>
            <RoutePreview checkpoints={pick.quest.checkpoints} height={130} className="mt-4" />
            <View className="mt-4 gap-1.5">
              {pick.reasons.map((r) => (
                <View key={r} className="flex-row items-center gap-2">
                  <Icon icon={CheckmarkCircle02Icon} size="small" color="success" />
                  <Text variant="caption">{r}</Text>
                </View>
              ))}
              {pick.quest.nftReward ? (
                <View className="flex-row items-center gap-2">
                  <Icon icon={SparklesIcon} size="small" color="epic" />
                  <Text variant="caption">Potential collectible: {pick.quest.nftReward}</Text>
                </View>
              ) : null}
            </View>
            <View className="mt-6 flex-row gap-3">
              <Button label="Reroll" variant="outline" leftIcon={ShuffleIcon} onPress={roll} loading={rolling} className="flex-1" />
              <Button
                label="View quest"
                className="flex-[1.4]"
                onPress={() => {
                  onOpenChange(false);
                  onView(pick.quest.id);
                }}
              />
            </View>
          </Animated.View>
        )}
      </ScrollView>
    </Sheet>
  );
}
