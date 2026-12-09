import * as React from 'react';
import { Pressable, View } from 'react-native';
import {
  Alert02Icon,
  ArrowDown01Icon,
  ArrowUp01Icon,
  FootprintsIcon,
  Flag01Icon,
  Location01Icon,
  Medal01Icon,
  Store01Icon,
  Target01Icon,
  ZapIcon,
} from '@hugeicons/core-free-icons';
import { DEFAULT_TIER_RULES, TIERS, type ExperienceSource } from '@sidequest/shared';
import { Card } from '@/components/ui/card';
import { Icon } from '@/components/ui/icon';
import { Progress } from '@/components/ui/progress';
import { Text } from '@/components/ui/text';
import { SimulatedTag } from '@/components/shared/section';
import { useExperience } from '@/hooks/use-experience';
import { cn, formatNumber } from '@/lib/utils';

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
 * "How your level is judged": the experience judge's verdict, with every line explained. Tap to open
 * the breakdown.
 */
export function ExperienceCard() {
  const { verdict: v, stepsLive } = useExperience();
  const [open, setOpen] = React.useState(false);
  return (
    <Card className="mx-5 p-5">
      <Pressable onPress={() => setOpen((o) => !o)} accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityLabel={`Level ${v.level} ${v.title}. Show how it is judged`}>
        <View className="flex-row items-center gap-3">
          <View className="h-12 w-12 items-center justify-center rounded-full bg-secondary">
            <Icon icon={Medal01Icon} color="primary" />
          </View>
          <View className="flex-1">
            <Text variant="label" tone="muted">EXPERIENCE LEVEL</Text>
            <Text variant="h3">Level {v.level} · {v.title}</Text>
          </View>
          <Icon icon={open ? ArrowUp01Icon : ArrowDown01Icon} size="small" color="mutedForeground" />
        </View>
        <Text variant="caption" tone="muted" className="mt-2">{v.blurb}</Text>
        <Progress className="mt-3" value={(v.xpIntoLevel / v.xpForNext) * 100} />
        <Text variant="meta" tone="muted" className="mt-1">
          {formatNumber(v.xpIntoLevel)} / {formatNumber(v.xpForNext)} XP to level {v.level + 1} · {formatNumber(v.xp)} XP total
        </Text>
      </Pressable>

      {open ? (
        <View className="mt-4 gap-2">
          <View className="flex-row items-center justify-between">
            <Text variant="bodyStrong">How it is judged</Text>
            <SimulatedTag />
          </View>
          <Text variant="meta" tone="muted">
            {stepsLive ? 'Walking and streak use your saved daily steps. ' : 'Sign in to judge walking from your saved steps. '}
            Quests, check-ins and visits are demo activity until quests go live.
          </Text>
          {v.breakdown.map((l) => (
            <View key={l.source} className="flex-row gap-3 rounded-input bg-muted p-3">
              <Icon icon={SOURCE_ICON[l.source]} size="small" />
              <View className="flex-1">
                <View className="flex-row items-center justify-between gap-2">
                  <Text variant="label">
                    {l.label}
                    {SIMULATED_SOURCES.has(l.source) || !stepsLive ? ' · demo' : ''}
                  </Text>
                  <Text variant="label" className={cn(l.xp < 0 ? 'text-destructive' : 'text-foreground')}>
                    {l.xp > 0 ? '+' : ''}
                    {formatNumber(l.xp)} XP
                  </Text>
                </View>
                <Text variant="meta" tone="muted">{l.note}</Text>
              </View>
            </View>
          ))}
          <View className="mt-2 rounded-input border border-border p-3">
            <Text variant="label">What your level unlocks</Text>
            {TIERS.map((t) => (
              <Text key={t} variant="meta" tone="muted">
                {DEFAULT_TIER_RULES[t].label}: {v.canJoin.includes(t) ? 'join' : `join at level ${DEFAULT_TIER_RULES[t].joinLevel}`} ·{' '}
                {v.canCreate.includes(t) ? 'create' : `create at level ${DEFAULT_TIER_RULES[t].createLevel}`}
                {DEFAULT_TIER_RULES[t].requiresReview ? ' (staff review)' : ''}
              </Text>
            ))}
            {v.nextUnlock ? <Text variant="meta" className="mt-1 text-primary">Next: {v.nextUnlock}</Text> : null}
          </View>
        </View>
      ) : null}
    </Card>
  );
}
