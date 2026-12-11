import * as React from 'react';
import { View } from 'react-native';
import { STEP_GOAL_MAX, STEP_GOAL_MIN } from '@sidequest/shared';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ChipGroup } from '@/components/ui/controls';
import { Input } from '@/components/ui/input';
import { Text } from '@/components/ui/text';
import { STEP_GOAL_PRESETS, useStepGoal } from '@/hooks/use-step-goal';
import { useAuthToken } from '@/hooks/use-server-profile';
import { formatNumber } from '@/lib/utils';

/** Pick the daily step goal: a preset, or any number from 1,000 to 50,000. */
export function StepGoalCard() {
  const token = useAuthToken();
  const { goal, setGoal, saving } = useStepGoal();
  const [custom, setCustom] = React.useState('');
  const [message, setMessage] = React.useState<{ ok: boolean; text: string }>();

  const save = async (n: number) => {
    setMessage(undefined);
    try {
      await setGoal(n);
      setMessage({ ok: true, text: token ? 'Saved to your account.' : 'Saved on this phone. Sign in to keep it on your account.' });
    } catch {
      setMessage({ ok: false, text: 'Saved on this phone, but your account could not be updated. Try again.' });
    }
  };

  const typed = Number(custom.replace(/[^0-9]/g, ''));
  const typedOk = typed >= STEP_GOAL_MIN && typed <= STEP_GOAL_MAX;
  const preset = (STEP_GOAL_PRESETS as readonly number[]).includes(goal) ? String(goal) : '';

  return (
    <Card className="gap-3 p-4">
      <View className="flex-row items-baseline justify-between">
        <Text variant="bodyStrong">Daily step goal</Text>
        <Text variant="bodyStrong">{formatNumber(goal)}</Text>
      </View>
      <ChipGroup
        value={preset}
        onChange={(v) => save(Number(v))}
        options={STEP_GOAL_PRESETS.map((n) => ({ value: String(n), label: formatNumber(n) }))}
      />
      <View className="flex-row items-center gap-2">
        <View className="flex-1">
          <Input
            value={custom}
            onChangeText={setCustom}
            placeholder="Your own, e.g. 7500"
            keyboardType="number-pad"
            maxLength={5}
            accessibilityLabel="Custom daily step goal"
          />
        </View>
        <Button
          label="Set"
          className="rounded-full"
          disabled={!typedOk || saving}
          loading={saving}
          onPress={() => save(typed).then(() => setCustom(''))}
        />
      </View>
      <Text variant="caption" tone={message && !message.ok ? 'destructive' : 'muted'}>
        {message?.text ??
          (custom && !typedOk
            ? `Pick between ${formatNumber(STEP_GOAL_MIN)} and ${formatNumber(STEP_GOAL_MAX)} steps.`
            : 'Your rings and weekly chart measure against this goal.')}
      </Text>
    </Card>
  );
}
