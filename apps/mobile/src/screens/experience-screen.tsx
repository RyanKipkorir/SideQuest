import * as React from 'react';
import { View } from 'react-native';
import {
  Alert02Icon,
  CheckmarkCircle02Icon,
  FootprintsIcon,
  Flag01Icon,
  Location01Icon,
  LockIcon,
  Medal01Icon,
  Store01Icon,
  Target01Icon,
  ZapIcon,
} from '@hugeicons/core-free-icons';
import { DEFAULT_TIER_RULES, TIERS, type ExperienceSource } from '@sidequest/shared';
import { Avatar } from '@/components/ui/avatar';
import { Card } from '@/components/ui/card';
import { Icon } from '@/components/ui/icon';
import { Progress } from '@/components/ui/progress';
import { Text } from '@/components/ui/text';
import { Page } from '@/components/shared/page';
import { SimulatedTag } from '@/components/shared/section';
import { useAppStore } from '@/hooks/use-app-store';
import { useExperience } from '@/hooks/use-experience';
import { cn, formatNumber } from '@/lib/utils';
import { shadow } from '@/theme/tokens';

const SOURCE_ICON: Record<ExperienceSource, typeof ZapIcon> = {
  steps: FootprintsIcon,
  quests: Target01Icon,
  created: Flag01Icon,
  checkpoints: Location01Icon,
  merchants: Store01Icon,
  streak: ZapIcon,
  penalty: Alert02Icon,
};

/** Lines that still come from demo activity. Walking and streak come from your saved steps. */
const SIMULATED_SOURCES = new Set<ExperienceSource>(['quests', 'created', 'checkpoints', 'merchants', 'penalty']);

/**
 * Experience level, as its own page (opened from the avatar on Me): where you stand, every line of how
 * the level is judged, and what each quest tier unlocks.
 */
export function ExperienceScreen() {
  const { state } = useAppStore();
  const { verdict: v, stepsLive } = useExperience();
  const pct = Math.round((v.xpIntoLevel / v.xpForNext) * 100);

  return (
    <Page title="Experience level">
      {/* Where you stand */}
      <View className="overflow-hidden rounded-promo bg-secondary p-6" style={shadow.md}>
        <View pointerEvents="none" className="absolute -right-16 -top-20 h-56 w-56 rounded-full bg-primary opacity-[0.14]" />
        <View className="flex-row items-center gap-4">
          <View>
            <Avatar uri={state.me.avatar} name={state.me.name} size={72} />
            <View className="absolute -bottom-1 -right-1 h-8 min-w-8 items-center justify-center rounded-full border-[3px] border-secondary bg-primary px-1">
              <Text variant="label" className="font-lato-black text-primary-foreground">
                {v.level}
              </Text>
            </View>
          </View>
          <View className="flex-1">
            <Text variant="label" className="text-slate-foreground">
              LEVEL {v.level}
            </Text>
            <Text variant="h1" tone="inverse" numberOfLines={1}>
              {v.title}
            </Text>
          </View>
        </View>
        <Text variant="caption" className="mt-4 text-slate-foreground">
          {v.blurb}
        </Text>
        <Progress className="mt-4" value={pct} />
        <View className="mt-2 flex-row justify-between">
          <Text variant="meta" className="text-slate-foreground">
            {formatNumber(v.xpIntoLevel)} / {formatNumber(v.xpForNext)} XP to level {v.level + 1}
          </Text>
          <Text variant="meta" className="text-primary">
            {formatNumber(v.xp)} XP total
          </Text>
        </View>
        {v.nextUnlock ? (
          <View className="mt-4 rounded-input bg-slate p-3">
            <Text variant="meta" className="text-slate-foreground">NEXT UNLOCK</Text>
            <Text variant="bodyStrong" tone="inverse">{v.nextUnlock}</Text>
          </View>
        ) : null}
      </View>

      {/* How it is judged */}
      <View className="mt-2 flex-row items-center justify-between">
        <Text variant="h3">How it is judged</Text>
        <SimulatedTag />
      </View>
      <Text variant="caption" tone="muted">
        {stepsLive ? 'Walking and streak use your saved daily steps. ' : 'Sign in to judge walking from your saved steps. '}
        Quests, check-ins and visits are demo activity until quests go live.
      </Text>
      {v.breakdown.map((l) => (
        <Card key={l.source} className="flex-row items-center gap-3 p-4">
          <View className={cn('h-11 w-11 items-center justify-center rounded-full', l.xp < 0 ? 'bg-destructive/10' : 'bg-primary/20')}>
            <Icon icon={SOURCE_ICON[l.source]} color={l.xp < 0 ? 'destructive' : 'foreground'} />
          </View>
          <View className="flex-1">
            <Text variant="bodyStrong">
              {l.label}
              {SIMULATED_SOURCES.has(l.source) || !stepsLive ? <Text variant="meta" tone="muted"> · demo</Text> : null}
            </Text>
            <Text variant="meta" tone="muted">{l.note}</Text>
          </View>
          <Text variant="bodyStrong" className={cn(l.xp < 0 ? 'text-destructive' : 'text-foreground')}>
            {l.xp > 0 ? '+' : ''}
            {formatNumber(l.xp)}
          </Text>
        </Card>
      ))}

      {/* What each tier unlocks */}
      <Text variant="h3" className="mt-2">What your level unlocks</Text>
      {TIERS.map((t) => {
        const rule = DEFAULT_TIER_RULES[t];
        const join = v.canJoin.includes(t);
        const create = v.canCreate.includes(t);
        return (
          <Card key={t} className="gap-2 p-4">
            <View className="flex-row items-center gap-2">
              <Icon icon={Medal01Icon} size="small" />
              <Text variant="bodyStrong" className="flex-1">{rule.label}</Text>
              {rule.requiresReview ? <Text variant="meta" tone="muted">staff review</Text> : null}
            </View>
            <View className="flex-row gap-2">
              <Unlock ok={join} label={join ? 'Join' : `Join at level ${rule.joinLevel}`} />
              <Unlock ok={create} label={create ? 'Create' : `Create at level ${rule.createLevel}`} />
            </View>
          </Card>
        );
      })}
    </Page>
  );
}

function Unlock({ ok, label }: { ok: boolean; label: string }) {
  return (
    <View className={cn('flex-1 flex-row items-center gap-1.5 rounded-full px-3 py-2', ok ? 'bg-primary' : 'bg-muted')}>
      <Icon icon={ok ? CheckmarkCircle02Icon : LockIcon} size={14} color={ok ? 'primaryForeground' : 'mutedForeground'} />
      <Text variant="meta" className={ok ? 'font-sans-bold text-primary-foreground' : 'text-muted-foreground'}>
        {label}
      </Text>
    </View>
  );
}
