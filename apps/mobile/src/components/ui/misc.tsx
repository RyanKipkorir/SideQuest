import * as React from 'react';
import { StyleSheet, View } from 'react-native';
import * as SeparatorPrimitive from '@rn-primitives/separator';
import Animated, { useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { cn } from '@/lib/utils';
import { colors } from '@/theme/tokens';

export function Separator({ className, orientation = 'horizontal' }: { className?: string; orientation?: 'horizontal' | 'vertical' }) {
  return (
    <SeparatorPrimitive.Root
      orientation={orientation}
      decorative
      className={cn('shrink-0 bg-border', orientation === 'horizontal' ? 'h-px w-full' : 'h-full w-px', className)}
    />
  );
}

/** Pulsing placeholder block for loading states. */
export function Skeleton({ className, style }: { className?: string; style?: object }) {
  const opacity = useSharedValue(0);
  React.useEffect(() => {
    opacity.value = withRepeat(withTiming(0.55, { duration: 800 }), -1, true);
  }, [opacity]);
  const animated = useAnimatedStyle(() => ({ opacity: opacity.value }));
  return (
    <View className={cn('overflow-hidden rounded-control bg-muted', className)} style={style}>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: colors.card }, animated]} />
    </View>
  );
}

export function Spacer({ size = 4 }: { size?: number }) {
  return <View style={{ height: size * 4 }} />;
}
