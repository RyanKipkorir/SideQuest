import * as React from 'react';
import { Pressable, View } from 'react-native';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { Calendar03Icon, Compass01Icon, Home01Icon, UserIcon } from '@hugeicons/core-free-icons';
import { Icon, type IconSvgElement } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { colors, dimensions, iconStroke, shadow } from '@/theme/tokens';

const tabs: Record<string, { label: string; icon: IconSvgElement }> = {
  index: { label: 'Home', icon: Home01Icon },
  explore: { label: 'Explore', icon: Compass01Icon },
  events: { label: 'Events', icon: Calendar03Icon },
  me: { label: 'Me', icon: UserIcon },
};

/** Space screens must leave at the bottom so content never hides behind the floating bar. */
export function useTabBarSpace() {
  const insets = useSafeAreaInsets();
  return dimensions.tabBarHeight + Math.max(insets.bottom, 12) + 24;
}

const BAR_PADDING = 8;
const PILL_HEIGHT = dimensions.tabBarHeight - BAR_PADDING * 2;

function TabItem({ focused, label, icon, onPress, onLongPress }: { focused: boolean; label: string; icon: IconSvgElement; onPress: () => void; onLongPress: () => void }) {
  return (
    // Concentric with the bar: same inset on every side, radius = bar radius − inset, so the lime pill sits flush.
    <View
      style={{
        flexGrow: focused ? 1.8 : 1,
        flexBasis: 0,
        height: PILL_HEIGHT,
        borderRadius: PILL_HEIGHT / 2,
        overflow: 'hidden',
        backgroundColor: focused ? colors.primary : 'transparent',
      }}
    >
      <Pressable
        onPress={onPress}
        onLongPress={onLongPress}
        accessibilityRole="tab"
        accessibilityState={{ selected: focused }}
        accessibilityLabel={label}
        className="flex-1 flex-row items-center justify-center gap-1.5"
      >
        <Icon icon={icon} size="nav" color={focused ? 'primaryForeground' : 'slateForeground'} strokeWidth={focused ? iconStroke.selected : iconStroke.regular} />
        {focused ? (
          <Text variant="label" className="text-primary-foreground" numberOfLines={1}>
            {label}
          </Text>
        ) : null}
      </Pressable>
    </View>
  );
}

/**
 * Floating charcoal bar with a lime pill for the selected tab (the reference's nav),
 * SOS lives at the bottom of the Me tab.
 */
export function TabBar({ state, emitter, navigateToTab }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  return (
    <View pointerEvents="box-none" className="absolute inset-x-0 bottom-0 flex-row items-center gap-2.5 px-4" style={{ paddingBottom: Math.max(insets.bottom, 12) }}>
      <View
        className="flex-1 flex-row items-center gap-1 bg-secondary"
        style={[{ height: dimensions.tabBarHeight, borderRadius: dimensions.tabBarHeight / 2, padding: BAR_PADDING }, shadow.lg]}
      >
        {state.routes.map((route, index) => {
          const meta = tabs[route.name];
          if (!meta) return null;
          const focused = state.index === index;
          return (
            <TabItem
              key={route.key}
              focused={focused}
              label={meta.label}
              icon={meta.icon}
              onPress={() => {
                const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
                if (!focused && !event.defaultPrevented) {
                  Haptics.selectionAsync().catch(() => {});
                  navigateToTab(route.key);
                }
              }}
              onLongPress={() => emitter.emit({ type: 'tabLongPress', target: route.key })}
            />
          );
        })}
      </View>
    </View>
  );
}
