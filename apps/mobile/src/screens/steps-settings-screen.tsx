import * as React from 'react';
import { Linking, Platform, View } from 'react-native';
import { ArrowDownRight01Icon, ArrowUpRight01Icon, CheckmarkCircle02Icon, Clock01Icon, FireIcon, FootprintsIcon, HealthIcon, WalkingIcon } from '@hugeicons/core-free-icons';
import { StepsBarChart } from '@/components/steps/steps-bar-chart';
import { colors, shadow } from '@/theme/tokens';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Icon, type IconSvgElement } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { Page } from '@/components/shared/page';
import { useStepCounter } from '@/hooks/use-step-counter';
import { backgroundStepsState, refreshStepsFromHealthConnect, registerBackgroundSteps, type BackgroundStepsState } from '@/services/background-steps';
import { formatNumber } from '@/lib/utils';
import { StepGoalCard } from '@/components/steps/step-goal-card';
import { useStepGoal } from '@/hooks/use-step-goal';
import { useStepHistory } from '@/hooks/use-step-history';

function Row({ icon, title, body, ok }: { icon: IconSvgElement; title: string; body: string; ok: boolean }) {
  return (
    <View className="flex-row gap-3">
      <View className={ok ? 'h-10 w-10 items-center justify-center rounded-full bg-success/15' : 'h-10 w-10 items-center justify-center rounded-full bg-muted'}>
        <Icon icon={ok ? CheckmarkCircle02Icon : icon} color={ok ? 'success' : 'mutedForeground'} />
      </View>
      <View className="flex-1">
        <Text variant="bodyStrong">{title}</Text>
        <Text variant="caption" tone="muted">
          {body}
        </Text>
      </View>
    </View>
  );
}

/** How steps are counted: live pedometer while open, Health Connect + background sync while closed. */
export function StepsSettingsScreen() {
  const counter = useStepCounter();
  const [bg, setBg] = React.useState<BackgroundStepsState | null>(null);
  const load = React.useCallback(() => backgroundStepsState().then(setBg).catch(() => {}), []);
  React.useEffect(() => {
    load();
  }, [load]);

  const pedometerOk = counter.status === 'live';
  const healthOk = counter.health === 'connected';
  const bgOk = !!bg?.registered;
  const { goal } = useStepGoal();
  const history = useStepHistory(30);
  const days = history.days.map((d, i) => (i === history.days.length - 1 && counter.steps != null ? { ...d, steps: Math.max(d.steps, counter.steps) } : d));
  const todaySteps = days[days.length - 1]?.steps ?? 0;
  const reached = todaySteps >= goal;
  const pct = Math.round((todaySteps / goal) * 100);
  const last7 = days.slice(-7);
  const prev7 = days.slice(-14, -7);
  const weekTotal = last7.reduce((a, d) => a + d.steps, 0);
  const prevTotal = prev7.reduce((a, d) => a + d.steps, 0);
  const change = prevTotal > 0 ? Math.round(((weekTotal - prevTotal) / prevTotal) * 100) : null;
  // Days in a row at or over the goal; today counts once it is reached.
  let streak = 0;
  for (let i = days.length - (reached ? 1 : 2); i >= 0 && days[i].steps >= goal; i--) streak++;
  const week = last7.map((d) => {
    const date = new Date(`${d.day}T12:00:00`);
    return { label: 'SMTWTFS'[date.getDay()], value: d.steps, hint: date.toLocaleDateString([], { weekday: 'long' }) };
  });
  return (
    <Page title="Step counting">
      <View className="overflow-hidden rounded-promo bg-secondary p-5" style={shadow.md}>
        <View pointerEvents="none" className="absolute -right-16 -top-20 h-56 w-56 rounded-full bg-primary opacity-[0.12]" />
        <View className="flex-row items-center justify-between">
          <View className="flex-row items-center gap-1.5 rounded-full bg-white px-3 py-1.5">
            <Icon icon={FireIcon} size="small" color={colors.warning} />
            <Text variant="label">{streak === 1 ? '1 day streak' : `${streak} day streak`}</Text>
          </View>
          {change != null ? (
            <View className={change >= 0 ? 'flex-row items-center gap-1 rounded-full bg-primary/20 px-2.5 py-1' : 'flex-row items-center gap-1 rounded-full bg-white/10 px-2.5 py-1'}>
              <Icon icon={change >= 0 ? ArrowUpRight01Icon : ArrowDownRight01Icon} size="small" color={change >= 0 ? colors.primary : colors.slateForeground} />
              <Text variant="meta" className={change >= 0 ? 'text-primary' : 'text-slate-foreground'}>
                {change >= 0 ? '+' : ''}
                {change}% vs last week
              </Text>
            </View>
          ) : null}
        </View>
        <Text variant="label" className="mt-5 text-slate-foreground">
          THIS WEEK
        </Text>
        <Text variant="hero" tone="inverse" numberOfLines={1} adjustsFontSizeToFit>
          {formatNumber(weekTotal)} steps
        </Text>
        <View className="mt-4">
          <StepsBarChart
            data={week}
            goal={goal}
            defaultActive={week.length - 1}
            barColor={colors.primary}
            mutedBarColor={colors.slate}
            goalColor={colors.slateForeground}
            labelColor={colors.slateForeground}
            activeLabelColor="#FFFFFF"
          />
        </View>
      </View>

      <Card className="flex-row items-center gap-3 p-4">
        <View className={reached ? 'h-12 w-12 items-center justify-center rounded-full bg-primary' : 'h-12 w-12 items-center justify-center rounded-full bg-muted'}>
          <Icon icon={reached ? CheckmarkCircle02Icon : FootprintsIcon} color={reached ? 'secondary' : 'foreground'} />
        </View>
        <View className="flex-1">
          <Text variant="bodyStrong">{reached ? 'Daily goal crushed!' : `${formatNumber(goal - todaySteps)} steps to go today`}</Text>
          <Text variant="caption" tone="muted">
            {formatNumber(todaySteps)} steps · {pct}% of goal
          </Text>
        </View>
      </Card>

      <StepGoalCard />

      <Card className="gap-4 p-4">
        <Row
          icon={WalkingIcon}
          ok={pedometerOk}
          title="Live pedometer"
          body={pedometerOk ? 'Counting with the phone’s motion sensor while SideQuest is open.' : counter.status === 'denied' ? 'Physical activity permission is off.' : counter.status === 'unavailable' ? 'This phone has no step sensor.' : 'Checking…'}
        />
        {counter.status === 'denied' ? <Button label={counter.blocked ? 'Open phone settings' : 'Allow step tracking'} variant="outline" className="rounded-full" onPress={counter.retry} /> : null}
        {Platform.OS === 'android' ? (
          <>
            <Row
              icon={HealthIcon}
              ok={healthOk}
              title="Health Connect"
              body={healthOk ? 'Your phone keeps counting steps even when SideQuest is closed.' : counter.health === 'not-installed' ? 'Install or update Health Connect to count steps while the app is closed.' : 'Connect to count steps while SideQuest is closed.'}
            />
            {!healthOk ? <Button label="Connect Health Connect" className="rounded-full" onPress={counter.connectHealth} /> : null}
            <Row
              icon={Clock01Icon}
              ok={bgOk}
              title="Background sync"
              body={
                bgOk
                  ? `Refreshes about every 15 minutes when Android allows.${bg?.lastRun ? ` Last run ${new Date(bg.lastRun).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.` : ''}`
                  : bg && !bg.available
                    ? 'Android is restricting background work for SideQuest (battery saver).'
                    : 'Not scheduled yet.'
              }
            />
            <View className="flex-row gap-2">
              {!bgOk ? <Button label="Turn on" className="flex-1 rounded-full" onPress={() => registerBackgroundSteps().then(load)} /> : null}
              <Button label="Sync now" variant="outline" className="flex-1 rounded-full" disabled={!healthOk} onPress={() => refreshStepsFromHealthConnect().then(load)} />
              {bg && !bg.available ? <Button label="Battery settings" variant="outline" className="flex-1 rounded-full" onPress={() => Linking.openSettings()} /> : null}
            </View>
          </>
        ) : null}
      </Card>
      <Text variant="caption" tone="muted">
        Android stops background work if you force-stop SideQuest; it resumes the next time you open the app. Steps are checked against GPS while the app is open so rides in a car are not counted.
      </Text>
    </Page>
  );
}
