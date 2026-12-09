import * as React from 'react';
import { StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import {
  CheckmarkCircle02Icon,
  Clock01Icon,
  Coins01Icon,
  CrownIcon,
  Flag01Icon,
  Location01Icon,
  Route01Icon,
  SparklesIcon,
  UserGroupIcon,
  ZapIcon,
} from '@hugeicons/core-free-icons';
import { AvatarGroup } from '@/components/ui/avatar';
import { Skeleton } from '@/components/ui/misc';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { PressableScale } from '@/components/ui/pressable-scale';
import { Progress } from '@/components/ui/progress';
import { Text } from '@/components/ui/text';
import { MetaItem } from '@/components/shared/section';
import { difficultyMeta, questCategories } from '@/constants/categories';
import { cn, formatDistance, formatDuration, formatNumber } from '@/lib/utils';
import { questProgress } from '@/services/quest-engine';
import type { Quest } from '@/services/types';
import { colors, shadow } from '@/theme/tokens';

type CardProps = { quest: Quest; onPress?: () => void; className?: string };

const Scrim = ({ strong }: { strong?: boolean }) => (
  <LinearGradient
    colors={['rgba(25,33,38,0)', strong ? 'rgba(25,33,38,0.92)' : 'rgba(25,33,38,0.78)']}
    locations={[0.25, 1]}
    style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }}
  />
);

function XpChip({ xp, dark }: { xp: number; dark?: boolean }) {
  return (
    <View className={cn('flex-row items-center gap-1 rounded-control px-2 py-1', dark ? 'bg-primary' : 'bg-secondary')}>
      <Icon icon={ZapIcon} size="inline" color={dark ? 'primaryForeground' : 'primary'} strokeWidth={2} />
      <Text variant="meta" className={cn('font-sans-bold', dark ? 'text-primary-foreground' : 'text-primary')}>
        {formatNumber(xp)} XP
      </Text>
    </View>
  );
}

function CategoryBadge({ quest, glass }: { quest: Quest; glass?: boolean }) {
  const c = questCategories[quest.category];
  return <Badge label={c.label} icon={c.icon} variant={glass ? 'glass' : 'default'} />;
}

function DifficultyBadge({ quest }: { quest: Quest }) {
  const d = difficultyMeta[quest.difficulty];
  return <Badge label={d.label} variant={d.badge} dot />;
}

/** 1 — Featured: the Home hero. Full-bleed photo, scrimmed title, primary CTA. */
export function FeaturedQuestCard({ quest, onPress, onJoin }: CardProps & { onJoin?: () => void }) {
  return (
    <PressableScale onPress={onPress} accessibilityLabel={`Featured quest: ${quest.title}`} className="mx-5 overflow-hidden rounded-promo" style={[{ height: 380 }, shadow.md]}>
      <Image source={{ uri: quest.cover }} style={StyleSheet.absoluteFill} contentFit="cover" transition={250} />
      <Scrim strong />
      <View className="flex-row gap-2 p-4">
        <CategoryBadge quest={quest} glass />
        <Badge label={difficultyMeta[quest.difficulty].label} variant="glass" dot />
      </View>
      <View className="mt-auto p-5">
        <Text variant="label" className="mb-1 text-primary">
          FEATURED QUEST
        </Text>
        <Text variant="h1" tone="inverse" numberOfLines={2}>
          {quest.title}
        </Text>
        <View className="mt-2 flex-row flex-wrap gap-x-4 gap-y-1">
          <MetaItem icon={Location01Icon} label={quest.area} inverse />
          <MetaItem icon={Route01Icon} label={formatDistance(quest.distanceKm)} inverse />
          <MetaItem icon={Clock01Icon} label={formatDuration(quest.durationMin)} inverse />
        </View>
        <View className="mt-4 flex-row items-center justify-between">
          <View className="flex-row items-center gap-2">
            <AvatarGroup people={quest.participants} total={quest.participantCount} size={30} dark />
            <Text variant="caption" className="text-white/80">
              joined
            </Text>
          </View>
          <Button label="Join Quest" size="md" onPress={onJoin ?? onPress} className="px-6" />
        </View>
      </View>
    </PressableScale>
  );
}

/** 2 — Compact: horizontal rails (Nearby Adventures). */
export function CompactQuestCard({ quest, onPress }: CardProps) {
  return (
    <PressableScale onPress={onPress} accessibilityLabel={quest.title} className="w-[224px] overflow-hidden rounded-card bg-card" style={shadow.sm}>
      <View style={{ height: 136 }}>
        <Image source={{ uri: quest.cover }} style={{ width: '100%', height: '100%' }} contentFit="cover" transition={200} />
        <View className="absolute left-3 top-3">
          <CategoryBadge quest={quest} glass />
        </View>
        <View className="absolute bottom-3 right-3">
          <XpChip xp={quest.xp} />
        </View>
      </View>
      <View className="gap-1.5 p-3">
        <Text variant="h3" numberOfLines={1}>
          {quest.title}
        </Text>
        <View className="flex-row items-center gap-3">
          <MetaItem icon={Route01Icon} label={formatDistance(quest.distanceKm)} />
          <MetaItem icon={Clock01Icon} label={formatDuration(quest.durationMin)} />
        </View>
        <View className="mt-1 flex-row items-center justify-between">
          <DifficultyBadge quest={quest} />
          <Text variant="label" className={quest.entryFeeUsdc ? 'text-foreground' : 'text-success'}>
            {quest.entryFeeUsdc ? `${quest.entryFeeUsdc} USDC` : 'Free'}
          </Text>
        </View>
      </View>
    </PressableScale>
  );
}

/** 3 — Horizontal: lists (map list view, search results, map sheet). */
export function HorizontalQuestCard({ quest, onPress, className }: CardProps) {
  return (
    <PressableScale onPress={onPress} accessibilityLabel={quest.title} className={cn('flex-row gap-3 rounded-card bg-card p-2.5', className)} style={shadow.sm}>
      <Image source={{ uri: quest.cover }} style={{ width: 88, height: 88, borderRadius: 12 }} contentFit="cover" transition={200} />
      <View className="flex-1 justify-between py-0.5">
        <View>
          <Text variant="caption" tone="muted">
            {questCategories[quest.category].label} · {quest.area}
          </Text>
          <Text variant="h3" numberOfLines={1} className="mt-0.5">
            {quest.title}
          </Text>
        </View>
        <View className="flex-row items-center gap-3">
          <MetaItem icon={Route01Icon} label={formatDistance(quest.distanceKm)} />
          <MetaItem icon={Clock01Icon} label={formatDuration(quest.durationMin)} />
        </View>
        <View className="flex-row items-center justify-between">
          <DifficultyBadge quest={quest} />
          <XpChip xp={quest.xp} />
        </View>
      </View>
    </PressableScale>
  );
}

/** 4 — Active: what you're doing right now. Dark, with live progress. */
export function ActiveQuestCard({ quest, onPress, onContinue }: CardProps & { onContinue?: () => void }) {
  const pct = questProgress(quest);
  const next = quest.checkpoints.find((c) => !c.reached);
  const reached = quest.checkpoints.filter((c) => c.reached).length;
  return (
    <PressableScale onPress={onPress} accessibilityLabel={`Active quest: ${quest.title}`} className="mx-5 rounded-promo bg-secondary p-4" style={shadow.md}>
      <View className="flex-row gap-3">
        <Image source={{ uri: quest.cover }} style={{ width: 64, height: 64, borderRadius: 12 }} contentFit="cover" />
        <View className="flex-1">
          <View className="flex-row items-center gap-1.5">
            <View className="h-2 w-2 rounded-full bg-primary" />
            <Text variant="label" className="text-primary">
              IN PROGRESS
            </Text>
          </View>
          <Text variant="h3" tone="inverse" numberOfLines={1} className="mt-1">
            {quest.title}
          </Text>
          <Text variant="caption" className="mt-0.5 text-slate-foreground">
            Next: {next?.name ?? 'Final destination'}
          </Text>
        </View>
      </View>
      <View className="mt-4 flex-row items-center justify-between">
        <Text variant="caption" className="text-slate-foreground">
          {reached}/{quest.checkpoints.length} checkpoints
        </Text>
        <Text variant="label" tone="inverse">
          {pct}%
        </Text>
      </View>
      <Progress value={pct} track="dark" className="mt-2" />
      <Button label="Continue Quest" rightIcon={Flag01Icon} className="mt-4" fullWidth onPress={onContinue ?? onPress} />
    </PressableScale>
  );
}

/** 5 — Completed: memory + reward claim. */
export function CompletedQuestCard({ quest, onPress, claimed, onClaim }: CardProps & { claimed?: boolean; onClaim?: () => void }) {
  return (
    <PressableScale onPress={onPress} accessibilityLabel={`Completed: ${quest.title}`} className="flex-row items-center gap-3 rounded-card bg-card p-3" style={shadow.sm}>
      <View>
        <Image source={{ uri: quest.cover }} style={{ width: 56, height: 56, borderRadius: 12 }} contentFit="cover" />
        <View className="absolute -bottom-1 -right-1 rounded-full border-2 border-card bg-primary p-0.5">
          <Icon icon={CheckmarkCircle02Icon} size="small" color="primaryForeground" strokeWidth={2} />
        </View>
      </View>
      <View className="flex-1">
        <Text variant="bodyStrong" numberOfLines={1}>
          {quest.title}
        </Text>
        <Text variant="caption" tone="muted">
          +{quest.xp} XP{quest.nftReward ? ` · ${quest.nftReward}` : ''}
        </Text>
      </View>
      {claimed ? <Badge label="Claimed" variant="success" icon={CheckmarkCircle02Icon} /> : <Button label="Claim" size="sm" onPress={onClaim} />}
    </PressableScale>
  );
}

/** 6 — Epic: large-scale multiplayer. Charcoal frame, lime accents, global progress. */
export function EpicQuestCard({ quest, onPress }: CardProps) {
  const epic = quest.epic!;
  return (
    <PressableScale onPress={onPress} accessibilityLabel={`Epic quest: ${quest.title}`} className="mx-5 overflow-hidden rounded-promo bg-secondary" style={shadow.lg}>
      <View style={{ height: 180 }}>
        <Image source={{ uri: quest.cover }} style={{ width: '100%', height: '100%' }} contentFit="cover" transition={250} />
        <LinearGradient colors={['rgba(25,33,38,0.1)', colors.secondary]} locations={[0.2, 1]} style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }} />
        <View className="absolute left-4 top-4 flex-row items-center gap-1.5 rounded-control bg-primary px-2.5 py-1">
          <Icon icon={CrownIcon} size="inline" color="primaryForeground" strokeWidth={2} />
          <Text variant="meta" className="font-sans-bold tracking-widest text-primary-foreground">
            EPIC QUEST
          </Text>
        </View>
      </View>
      <View className="-mt-10 px-5 pb-5">
        <Text variant="h1" tone="inverse">
          {quest.title}
        </Text>
        <Text variant="body" className="mt-1 text-slate-foreground">
          {quest.summary}
        </Text>
        <View className="mt-4 flex-row gap-2">
          {[
            { icon: Coins01Icon, value: `${formatNumber(epic.prizePoolUsdc)}`, label: 'USDC pool' },
            { icon: UserGroupIcon, value: `${quest.participantCount}`, label: `of ${quest.participantLimit}` },
            { icon: Flag01Icon, value: `${epic.teams}`, label: 'teams' },
          ].map((s) => (
            <View key={s.label} className="flex-1 rounded-input bg-slate p-3">
              <Icon icon={s.icon} size="small" color="primary" />
              <Text variant="stat" tone="inverse" className="mt-1.5">
                {s.value}
              </Text>
              <Text variant="meta" className="text-slate-foreground">
                {s.label}
              </Text>
            </View>
          ))}
        </View>
        <View className="mt-4 flex-row items-center justify-between">
          <Text variant="caption" className="text-slate-foreground">
            Global progress
          </Text>
          <Text variant="label" className="text-primary">
            {epic.globalProgress}%
          </Text>
        </View>
        <Progress value={epic.globalProgress} track="dark" className="mt-2 h-2.5" />
        <View className="mt-4 flex-row items-center justify-between">
          <AvatarGroup people={quest.participants} total={quest.participantCount} max={4} size={30} dark />
          <Button label="Enter the Relay" rightIcon={SparklesIcon} onPress={onPress} />
        </View>
      </View>
    </PressableScale>
  );
}

/** Loading placeholder matching CompactQuestCard. */
export function QuestCardSkeleton() {
  return (
    <View className="w-[224px] overflow-hidden rounded-card bg-card">
      <Skeleton className="h-[136px] rounded-none" />
      <View className="gap-2 p-3">
        <Skeleton className="h-4 w-3/4" />
        <Skeleton className="h-3 w-1/2" />
        <Skeleton className="h-5 w-1/3" />
      </View>
    </View>
  );
}

