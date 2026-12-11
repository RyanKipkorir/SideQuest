import * as React from 'react';
import { Linking, Platform, View } from 'react-native';
import { CheckmarkCircle02Icon, Clock01Icon, HealthIcon, WalkingIcon } from '@hugeicons/core-free-icons';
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
  const history = useStepHistory(7);
  const today = history.days[history.days.length - 1]?.day;
  return (
    <Page title="Step counting">
      <Card className="items-center p-5">
        <Text variant="label" tone="muted">
          TODAY
        </Text>
        <Text variant="hero">{counter.steps == null ? '—' : formatNumber(counter.steps)}</Text>
        <Text variant="caption" tone="muted">
          steps · source: {counter.source.replace('_', ' ')}
        </Text>
      </Card>

      <StepGoalCard />

      <Card className="gap-2 p-4">
        <Text variant="bodyStrong">Last 7 days</Text>
        {[...history.days].reverse().map((d) => {
          const steps = d.day === today && counter.steps != null ? Math.max(d.steps, counter.steps) : d.steps;
          return (
            <View key={d.day} className="flex-row items-center justify-between py-1">
              <Text variant="body">
                {d.day === today ? 'Today' : new Date(d.day + 'T12:00:00').toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })}
              </Text>
              <Text variant="body" tone={steps >= goal ? 'default' : 'muted'}>
                {steps ? formatNumber(steps) : '—'}
                {steps >= goal ? ' ✓' : ''}
              </Text>
            </View>
          );
        })}
        <Text variant="caption" tone="muted">
          Saved on this phone every day, and to your account when you are signed in.
        </Text>
      </Card>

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
