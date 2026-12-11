import { Linking, Platform, View } from 'react-native';
import { FireIcon, FootprintsIcon, Route01Icon, ZapIcon } from '@hugeicons/core-free-icons';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Icon } from '@/components/ui/icon';
import { ProgressRing } from '@/components/ui/progress';
import { Text } from '@/components/ui/text';
import { SimulatedTag } from '@/components/shared/section';
import { useStepCounter } from '@/hooks/use-step-counter';
import { useStepSync } from '@/hooks/use-step-sync';
import { useStepGoal } from '@/hooks/use-step-goal';
import { useStepHistory } from '@/hooks/use-step-history';
import { cn, formatNumber } from '@/lib/utils';
import type { DailyActivity } from '@/services/types';
import { colors, shadow } from '@/theme/tokens';
import { PressableScale } from '@/components/ui/pressable-scale';

const days = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

/** Weekly steps bar chart — hand-built so it stays on-palette and dependency-free. */
export function WeekBars({ values, goal, dark, labels = days }: { values: number[]; goal: number; dark?: boolean; labels?: readonly string[] }) {
  const max = Math.max(goal, ...values);
  const today = values.length - 1;
  return (
    <View className="flex-row items-end justify-between" style={{ height: 76 }} accessibilityLabel={`Steps this week: ${values.join(', ')}`}>
      {values.map((v, i) => (
        <View key={i} className="items-center gap-1.5">
          <View className={cn('w-2.5 justify-end overflow-hidden rounded-full', dark ? 'bg-slate' : 'bg-muted')} style={{ height: 56 }}>
            <View className={cn('w-full rounded-full', i === today ? 'bg-primary' : v >= goal ? (dark ? 'bg-white' : 'bg-secondary') : dark ? 'bg-slate-foreground/60' : 'bg-secondary/30')} style={{ height: `${(v / max) * 100}%` }} />
          </View>
          <Text variant="meta" className={cn(i === today ? (dark ? 'text-white' : 'text-foreground') : 'text-muted-foreground')}>
            {labels[i]}
          </Text>
        </View>
      ))}
    </View>
  );
}

function Stat({ icon, value, unit, label }: { icon: typeof ZapIcon; value: string; unit?: string; label: string }) {
  return (
    <View className="flex-1 rounded-input bg-muted p-3">
      <Icon icon={icon} size="small" />
      <View className="mt-2 flex-row items-baseline gap-0.5">
        <Text variant="stat">{value}</Text>
        {unit ? (
          <Text variant="caption" tone="muted">
            {unit}
          </Text>
        ) : null}
      </View>
      <Text variant="meta" tone="muted">
        {label}
      </Text>
    </View>
  );
}

const STRIDE_KM = 0.000762; // average stride ≈ 76 cm
const WEEKDAY = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

/** The last 7 days ending today, from saved totals, with today's live count on the end. */
function useLastWeek(todaySteps: number) {
  const history = useStepHistory(7);
  return {
    values: [...history.days.slice(0, -1).map((d) => d.steps), todaySteps],
    labels: history.days.map((d) => WEEKDAY[new Date(d.day + 'T12:00:00').getDay()]),
  };
}

/**
 * Home step counter: a large ring driven by the device pedometer (expo-sensors).
 * Falls back to demo numbers — clearly tagged — on web, without a sensor, or without permission.
 */
export function StepCounterCard({ activity }: { activity: DailyActivity }) {
  const { status, steps: liveSteps, fusion, source, health, connectHealth, retry, blocked } = useStepCounter();
  const sync = useStepSync(status === 'live' ? liveSteps : null, fusion, source);
  const gpsChecked = !!fusion && fusion.windows > 0;
  const live = status === 'live' && liveSteps !== null;
  const steps = live ? liveSteps : activity.steps;
  const { goal } = useStepGoal();
  const pct = Math.min(100, Math.round((steps / goal) * 100));
  const remaining = Math.max(0, goal - steps);
  const lastWeek = useLastWeek(steps);
  const week = live ? lastWeek.values : [...activity.week.slice(0, -1), steps];
  const distance = live ? steps * STRIDE_KM : activity.distanceKm;

  return (
    <Card className="mx-5 p-5">
      <View className="items-center">
        <ProgressRing value={(steps / goal) * 100} size={208} stroke={16} color={colors.primary} trackColor={colors.muted}>
          <View className="items-center" accessible accessibilityLabel={`${formatNumber(steps)} steps today, ${pct}% of your ${formatNumber(goal)} step goal`}>
            <View className="h-9 w-9 items-center justify-center rounded-full bg-secondary">
              <Icon icon={FootprintsIcon} size="small" color="primary" strokeWidth={2} />
            </View>
            <Text variant="hero" className="mt-1.5">
              {status === 'checking' ? '—' : formatNumber(steps)}
            </Text>
            <Text variant="caption" tone="muted">
              of {formatNumber(goal)} steps
            </Text>
          </View>
        </ProgressRing>

        <View className="mt-3 flex-row items-center gap-2">
          {live ? (
            <View className="flex-row items-center gap-1.5 rounded-full bg-muted px-2.5 py-1">
              <View className="h-1.5 w-1.5 rounded-full bg-success" />
              <Text variant="meta" tone="muted">
                {source === 'health_connect' ? 'Live · Health Connect' : 'Live from your phone'}
                {gpsChecked ? ' · checked with GPS' : ''}
                {sync === 'saved' ? ' · saved' : ''}
              </Text>
            </View>
          ) : status === 'checking' ? (
            <Text variant="meta" tone="muted">
              Connecting to step sensor…
            </Text>
          ) : (
            <SimulatedTag />
          )}
        </View>
        <Text variant="bodyStrong" className="mt-2 text-center">
          {remaining === 0 ? 'Goal reached — nice walking!' : `${formatNumber(remaining)} steps to today’s goal`}
        </Text>
        {health === 'needs-permission' || health === 'not-installed' ? (
          <View className="mt-3 items-center">
            <Button label="Count steps all day with Health Connect" size="sm" variant="outline" onPress={connectHealth} />
            <Text variant="meta" tone="muted" className="mt-1 text-center">
              {health === 'not-installed' ? 'Install or update Health Connect first.' : 'Reads your step count only. Steps taken while SideQuest is closed will count.'}
            </Text>
          </View>
        ) : null}
        {status === 'denied' ? (
          <View className="mt-3 flex-row gap-2">
            <Button label={blocked ? 'Open settings' : 'Allow step tracking'} size="sm" onPress={retry} />
            <Button label="Settings" size="sm" variant="outline" onPress={() => Linking.openSettings()} />
          </View>
        ) : status === 'unavailable' ? (
          <Text variant="caption" tone="muted" className="mt-1 text-center">
            {Platform.OS === 'web' ? 'Step counting needs the mobile app. Showing demo steps.' : 'No step sensor on this device. Showing demo steps.'}
          </Text>
        ) : null}
      </View>

      <View className="mt-5 flex-row gap-2">
        <Stat icon={Route01Icon} value={distance.toFixed(1)} unit="km" label="Distance" />
        <Stat icon={ZapIcon} value={`${activity.xpToday}`} label="XP earned" />
        <Stat icon={FireIcon} value={`${activity.streakDays}`} unit="days" label="Streak" />
      </View>
      <View className="mt-4">
        <WeekBars values={week} goal={goal} labels={live ? lastWeek.labels : undefined} />
      </View>
    </Card>
  );
}

/**
 * The step counter at the top of Home: today's steps on a dark card, ring + goal, live source and
 * distance / XP / streak. Tapping it opens Step counting settings. Same LIVE sources as StepCounterCard.
 */
export function StepHero({ activity, onPress }: { activity: DailyActivity; onPress: () => void }) {
  const { status, steps: liveSteps, fusion, source, health } = useStepCounter();
  const sync = useStepSync(status === 'live' ? liveSteps : null, fusion, source);
  const live = status === 'live' && liveSteps !== null;
  const steps = live ? liveSteps : activity.steps;
  const { goal } = useStepGoal();
  const pct = Math.min(100, Math.round((steps / goal) * 100));
  const remaining = Math.max(0, goal - steps);
  const distance = live ? steps * STRIDE_KM : activity.distanceKm;
  return (
    <PressableScale
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${formatNumber(steps)} steps today, ${pct}% of your goal. Opens step counting.`}
      className="mx-5 overflow-hidden rounded-promo bg-secondary p-5"
      style={shadow.md}
    >
      <View pointerEvents="none" className="absolute -right-20 -top-24 h-64 w-64 rounded-full bg-primary opacity-[0.10]" />
      <View className="flex-row items-center gap-5">
        <ProgressRing value={pct} size={112} stroke={11} color={colors.primary} trackColor={colors.slate}>
          <View className="items-center">
            <Icon icon={FootprintsIcon} size="standard" color="primary" strokeWidth={2} />
            <Text variant="label" className="mt-1 text-white">
              {pct}%
            </Text>
          </View>
        </ProgressRing>
        <View className="flex-1">
          <Text variant="label" className="text-slate-foreground">
            STEPS TODAY
          </Text>
          <Text variant="hero" tone="inverse" numberOfLines={1} adjustsFontSizeToFit>
            {status === 'checking' ? '—' : formatNumber(steps)}
          </Text>
          <Text variant="caption" className="text-slate-foreground">
            {remaining === 0 ? 'Goal reached. Nice walking.' : `${formatNumber(remaining)} to your ${formatNumber(goal)} goal`}
          </Text>
          <View className="mt-2 flex-row items-center gap-1.5 self-start rounded-full bg-slate px-2.5 py-1">
            <View className={cn('h-1.5 w-1.5 rounded-full', live ? 'bg-success' : 'bg-warning')} />
            <Text variant="meta" className="text-slate-foreground">
              {live
                ? `${source === 'health_connect' ? 'Health Connect' : 'Pedometer'}${health === 'connected' ? ' · all day' : ''}${sync === 'saved' ? ' · saved' : ''}`
                : status === 'checking'
                  ? 'Connecting…'
                  : 'Demo steps · SIMULATED'}
            </Text>
          </View>
        </View>
      </View>
      <View className="mt-4 flex-row border-t border-white/10 pt-3">
        {[
          { icon: Route01Icon, v: `${distance.toFixed(1)} km`, l: 'Distance' },
          { icon: ZapIcon, v: `${activity.xpToday} XP`, l: 'Earned' },
          { icon: FireIcon, v: `${activity.streakDays} days`, l: 'Streak' },
        ].map((s) => (
          <View key={s.l} className="flex-1 flex-row items-center gap-2">
            <Icon icon={s.icon} size="small" color="primary" />
            <View>
              <Text variant="bodyStrong" tone="inverse">
                {s.v}
              </Text>
              <Text variant="meta" className="text-slate-foreground">
                {s.l}
              </Text>
            </View>
          </View>
        ))}
      </View>
    </PressableScale>
  );
}
