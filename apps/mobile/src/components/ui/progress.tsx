import * as React from 'react';
import { View } from 'react-native';
import * as ProgressPrimitive from '@rn-primitives/progress';
import Animated, { Easing, useAnimatedProps, useSharedValue, withTiming } from 'react-native-reanimated';
import Svg, { Circle } from 'react-native-svg';
import { cn } from '@/lib/utils';
import { colors } from '@/theme/tokens';

type ProgressProps = {
  value: number; // 0..100
  className?: string;
  tone?: 'lime' | 'dark' | 'success';
  track?: 'muted' | 'dark' | 'glass';
};

const indicatorTone = { lime: colors.primary, dark: colors.secondary, success: colors.success } as const;
const trackTone = { muted: 'bg-muted', dark: 'bg-slate', glass: 'bg-white/25' } as const;

/** Linear progress bar. Plain width: Reanimated percentage widths didn't apply on Android. */
export function Progress({ value, className, tone = 'lime', track = 'muted' }: ProgressProps) {
  const clamped = Math.max(0, Math.min(100, value));
  return (
    <ProgressPrimitive.Root value={clamped} className={cn('h-2 w-full overflow-hidden rounded-full', trackTone[track], className)}>
      <View style={{ width: `${clamped}%`, height: '100%', borderRadius: 999, backgroundColor: indicatorTone[tone] }} />
    </ProgressPrimitive.Root>
  );
}

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

/** Circular ring used for daily goals (steps, XP). */
export function ProgressRing({
  value,
  size = 64,
  stroke = 7,
  color = colors.primary,
  trackColor = colors.muted,
  children,
}: {
  value: number;
  size?: number;
  stroke?: number;
  color?: string;
  trackColor?: string;
  children?: React.ReactNode;
}) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const progress = useSharedValue(0);
  React.useEffect(() => {
    progress.value = withTiming(Math.max(0, Math.min(100, value)) / 100, { duration: 900, easing: Easing.out(Easing.cubic) });
  }, [value, progress]);
  const animatedProps = useAnimatedProps(() => ({ strokeDashoffset: c * (1 - progress.value) }));
  return (
    <View style={{ width: size, height: size }} className="items-center justify-center">
      <Svg width={size} height={size} style={{ position: 'absolute', transform: [{ rotate: '-90deg' }] }}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={trackColor} strokeWidth={stroke} fill="none" />
        <AnimatedCircle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          fill="none"
          strokeDasharray={`${c} ${c}`}
          animatedProps={animatedProps}
        />
      </Svg>
      {children}
    </View>
  );
}
