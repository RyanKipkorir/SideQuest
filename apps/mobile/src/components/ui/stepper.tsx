import * as React from 'react';
import { View } from 'react-native';
import { Tick02Icon } from '@hugeicons/core-free-icons';
import { cn } from '@/lib/utils';
import { Icon } from './icon';
import { Text } from './text';

type StepperProps = {
  steps: string[];
  /** Zero-based index of the active step. Steps before it are complete. */
  current: number;
  className?: string;
};

/** Horizontal numbered stepper: done steps show a tick, the active one is lime, the rest are muted. */
export function Stepper({ steps, current, className }: StepperProps) {
  return (
    <View
      className={cn('flex-row items-start', className)}
      accessibilityRole="progressbar"
      accessibilityLabel={`Step ${current + 1} of ${steps.length}: ${steps[current]}`}
      accessibilityValue={{ min: 1, max: steps.length, now: current + 1 }}
    >
      {steps.map((label, i) => {
        const done = i < current;
        const active = i === current;
        return (
          <React.Fragment key={label}>
            <View className="items-center" style={{ width: 64 }}>
              <View
                className={cn(
                  'h-9 w-9 items-center justify-center rounded-full border-2',
                  done && 'border-secondary bg-secondary',
                  active && 'border-secondary bg-primary',
                  !done && !active && 'border-border bg-card',
                )}
              >
                {done ? (
                  <Icon icon={Tick02Icon} size="small" color="primary" strokeWidth={2.5} />
                ) : (
                  <Text variant="label" className={cn('font-lato-black', active ? 'text-primary-foreground' : 'text-muted-foreground')}>
                    {i + 1}
                  </Text>
                )}
              </View>
              <Text variant="meta" numberOfLines={1} className={cn('mt-1.5', active || done ? 'text-foreground' : 'text-muted-foreground')}>
                {label}
              </Text>
            </View>
            {i < steps.length - 1 ? <View className={cn('mt-[17px] h-0.5 flex-1 rounded-full', i < current ? 'bg-secondary' : 'bg-border')} /> : null}
          </React.Fragment>
        );
      })}
    </View>
  );
}
