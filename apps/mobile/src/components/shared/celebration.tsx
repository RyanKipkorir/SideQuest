import * as React from 'react';
import { useWindowDimensions, View } from 'react-native';
import { Portal } from '@rn-primitives/portal';
import Animated, { Easing, FadeIn, FadeOut, useAnimatedStyle, useSharedValue, withDelay, withTiming, ZoomIn } from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';
import { Award01Icon, Coins01Icon, SparklesIcon, ZapIcon } from '@hugeicons/core-free-icons';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { colors } from '@/theme/tokens';

const PARTICLES = 28;
const particleColors = [colors.primary, colors.accent, colors.white, colors.primary, colors.epic];

function Particle({ i, cx, cy }: { i: number; cx: number; cy: number }) {
  const t = useSharedValue(0);
  const angle = (i / PARTICLES) * Math.PI * 2 + (i % 3) * 0.2;
  const dist = 110 + (i % 5) * 34;
  const size = 6 + (i % 4) * 3;
  React.useEffect(() => {
    t.value = withDelay((i % 6) * 25, withTiming(1, { duration: 1100, easing: Easing.out(Easing.cubic) }));
  }, [t, i]);
  const style = useAnimatedStyle(() => ({
    opacity: 1 - t.value * t.value,
    transform: [{ translateX: Math.cos(angle) * dist * t.value }, { translateY: Math.sin(angle) * dist * t.value + 60 * t.value * t.value }, { rotate: `${t.value * 240}deg` }],
  }));
  return (
    <Animated.View
      style={[{ position: 'absolute', left: cx - size / 2, top: cy - size / 2, width: size, height: i % 2 ? size : size * 1.8, borderRadius: i % 3 ? 2 : size, backgroundColor: particleColors[i % particleColors.length] }, style]}
    />
  );
}

/**
 * Quest completion moment. One burst, a clear summary of what was earned, one action.
 * Rewarding without looping animation.
 */
export function Celebration({ open, title, xp, usdc, nft, onDone }: { open: boolean; title: string; xp: number; usdc?: number; nft?: string; onDone: () => void }) {
  const { width, height } = useWindowDimensions();
  React.useEffect(() => {
    if (open) Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
  }, [open]);
  if (!open) return null;
  const cy = height * 0.3;
  return (
    <Portal name="celebration">
      <Animated.View entering={FadeIn.duration(200)} exiting={FadeOut.duration(200)} style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }} className="items-center bg-secondary/95 px-6">
        {Array.from({ length: PARTICLES }, (_, i) => (
          <Particle key={i} i={i} cx={width / 2} cy={cy} />
        ))}
        <Animated.View entering={ZoomIn.delay(80).springify().damping(14)} className="items-center justify-center rounded-full bg-primary" style={{ marginTop: cy - 56, width: 112, height: 112 }}>
          <Icon icon={Award01Icon} size={56} color="primaryForeground" strokeWidth={1.6} />
        </Animated.View>
        <Animated.View entering={FadeIn.delay(250).duration(400)} className="mt-6 w-full max-w-[400px] items-center">
          <Text variant="label" className="text-primary">
            QUEST COMPLETE
          </Text>
          <Text variant="h1" tone="inverse" className="mt-1 text-center">
            {title}
          </Text>
          <View className="mt-6 w-full flex-row gap-2">
            <View className="flex-1 items-center rounded-input bg-slate py-3">
              <Icon icon={ZapIcon} size="small" color="primary" />
              <Text variant="stat" tone="inverse" className="mt-1">
                +{xp}
              </Text>
              <Text variant="meta" className="text-slate-foreground">
                XP
              </Text>
            </View>
            {usdc ? (
              <View className="flex-1 items-center rounded-input bg-slate py-3">
                <Icon icon={Coins01Icon} size="small" color="primary" />
                <Text variant="stat" tone="inverse" className="mt-1">
                  +{usdc}
                </Text>
                <Text variant="meta" className="text-slate-foreground">
                  USDC
                </Text>
              </View>
            ) : null}
            {nft ? (
              <View className="flex-[1.4] items-center rounded-input bg-slate px-2 py-3">
                <Icon icon={SparklesIcon} size="small" color="primary" />
                <Text variant="label" tone="inverse" className="mt-1.5 text-center" numberOfLines={1}>
                  {nft}
                </Text>
                <Text variant="meta" className="text-slate-foreground">
                  Collectible
                </Text>
              </View>
            ) : null}
          </View>
          <Button label="Add to my collection" size="lg" fullWidth className="mt-8" onPress={onDone} />
        </Animated.View>
      </Animated.View>
    </Portal>
  );
}
