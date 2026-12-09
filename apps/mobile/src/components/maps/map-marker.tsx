import * as React from 'react';
import { Pressable, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withRepeat, withSpring, withTiming } from 'react-native-reanimated';
import { Calendar03Icon, Store01Icon, UserIcon } from '@hugeicons/core-free-icons';
import { Icon, type IconSvgElement } from '@/components/ui/icon';
import { cn } from '@/lib/utils';
import type { LatLng } from '@/services/types';
import { colors, motion, shadow } from '@/theme/tokens';

export type MapMarkerData = {
  id: string;
  kind: 'quest' | 'event' | 'merchant' | 'friend';
  title: string;
  location: LatLng;
  icon?: IconSvgElement;
};

const kindStyle = {
  quest: { bg: 'bg-primary', border: 'border-secondary', icon: 'primaryForeground' as const },
  event: { bg: 'bg-secondary', border: 'border-primary', icon: 'primary' as const },
  merchant: { bg: 'bg-card', border: 'border-secondary', icon: 'foreground' as const },
  // A friend sharing their live location.
  friend: { bg: 'bg-secondary', border: 'border-white', icon: 'primary' as const },
};

/** Pin with a pointer tail. Grows when selected. */
export function MapPin({ marker, selected, onPress }: { marker: MapMarkerData; selected?: boolean; onPress?: () => void }) {
  const s = kindStyle[marker.kind];
  const icon = marker.icon ?? (marker.kind === 'event' ? Calendar03Icon : marker.kind === 'friend' ? UserIcon : Store01Icon);
  const scale = useAnimatedStyle(() => ({ transform: [{ scale: withSpring(selected ? 1.25 : 1, motion.spring) }] }));
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${marker.kind}: ${marker.title}`} hitSlop={8}>
      <Animated.View style={[{ alignItems: 'center', transformOrigin: 'bottom' } as object, scale]}>
        <View className={cn('h-10 w-10 items-center justify-center rounded-full border-[3px]', s.bg, s.border)} style={shadow.md}>
          <Icon icon={icon} size="small" color={s.icon} strokeWidth={2} />
        </View>
        <View className={cn('-mt-[3px] h-2.5 w-2.5 rotate-45', marker.kind === 'event' ? 'bg-primary' : 'bg-secondary')} />
      </Animated.View>
    </Pressable>
  );
}

/** Current-location dot with a soft pulse. */
export function UserDot() {
  const pulse = useSharedValue(0);
  React.useEffect(() => {
    pulse.value = withRepeat(withTiming(1, { duration: 1800 }), -1, false);
  }, [pulse]);
  const ring = useAnimatedStyle(() => ({ opacity: 0.5 * (1 - pulse.value), transform: [{ scale: 1 + pulse.value * 1.6 }] }));
  return (
    <View className="h-12 w-12 items-center justify-center" accessibilityLabel="Your location">
      <Animated.View style={[{ position: 'absolute', width: 24, height: 24, borderRadius: 12, backgroundColor: colors.secondary }, ring]} />
      <View className="h-5 w-5 rounded-full border-[3px] border-white bg-secondary" style={shadow.md} />
    </View>
  );
}
