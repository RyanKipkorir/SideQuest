import * as React from 'react';
import { Pressable, ScrollView, useWindowDimensions, View } from 'react-native';
import { Portal } from '@rn-primitives/portal';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { interpolate, runOnJS, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { cn } from '@/lib/utils';
import { colors, motion, shadow } from '@/theme/tokens';
import { Text } from './text';

/**
 * Draggable bottom sheet.
 *
 * - `snapPoints` are visible heights in px (or 0..1 fractions of the window), smallest first.
 * - Modal sheets render in a Portal with a scrim and close when dragged below the first snap point.
 * - Persistent sheets (Explore map) stay mounted and snap between collapsed / half / expanded.
 */
type SheetProps = {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  snapPoints?: number[];
  index?: number;
  onIndexChange?: (index: number) => void;
  modal?: boolean;
  title?: string;
  children: React.ReactNode;
  className?: string;
  bottomOffset?: number;
  /** Wrap the body in a ScrollView: use for forms, so fields stay reachable when the keyboard shrinks the sheet. */
  scrollable?: boolean;
};

const SPRING = { damping: 26, stiffness: 260, mass: 0.9 };

export function Sheet({ open = true, onOpenChange, snapPoints = [0.6], index = 0, onIndexChange, modal = true, title, children, className, bottomOffset = 0, scrollable = false }: SheetProps) {
  const { height: windowH } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  // Height actually available to the sheet. On Android (adjustResize) the keyboard shrinks the window, and a
  // bottom-anchored sheet taller than what is left would push its title and first fields off the top of the screen.
  const [availH, setAvailH] = React.useState(windowH);
  const cap = Math.max(200, availH - insets.top - 12 - bottomOffset);
  const points = React.useMemo(() => snapPoints.map((p) => Math.min(cap, p <= 1 ? p * windowH : p)), [snapPoints, windowH, cap]);
  const maxH = points[points.length - 1];

  // translateY: 0 = fully expanded (maxH visible). maxH - point = that snap visible.
  // Plain numbers (not functions) so the UI-thread worklets below can capture them.
  const snapYs = React.useMemo(() => points.map((p) => maxH - p), [points, maxH]);
  const firstSnapY = snapYs[0];
  const toY = React.useCallback((i: number) => snapYs[Math.max(0, Math.min(snapYs.length - 1, i))], [snapYs]);
  const y = useSharedValue(maxH);
  const start = useSharedValue(0);
  const [mounted, setMounted] = React.useState(open);

  if (open && !mounted) setMounted(true); // mount before animating in (adjusted during render)

  React.useEffect(() => {
    if (open) {
      y.set(withSpring(toY(index), SPRING));
    } else if (modal) {
      y.set(withTiming(maxH + 40, { duration: motion.base }, () => runOnJS(setMounted)(false)));
    }
  }, [open, index, toY, maxH, modal, y]);

  const close = React.useCallback(() => onOpenChange?.(false), [onOpenChange]);
  const snapTo = React.useCallback((i: number) => onIndexChange?.(i), [onIndexChange]);

  const pan = Gesture.Pan()
    .onBegin(() => {
      start.set(y.get());
    })
    .onUpdate((e) => {
      y.set(Math.max(-12, start.get() + e.translationY));
    })
    .onEnd((e) => {
      const projected = y.get() + e.velocityY * 0.12;
      if (modal && projected > firstSnapY + 80) {
        runOnJS(close)();
        return;
      }
      let best = 0;
      let bestDist = Infinity;
      for (let i = 0; i < snapYs.length; i++) {
        const d = Math.abs(snapYs[i] - projected);
        if (d < bestDist) {
          bestDist = d;
          best = i;
        }
      }
      y.set(withSpring(snapYs[best], SPRING));
      runOnJS(snapTo)(best);
    });

  const sheetStyle = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }));
  const scrimStyle = useAnimatedStyle(() => ({ opacity: interpolate(y.value, [firstSnapY, maxH], [1, 0], 'clamp') }));

  if (!mounted) return null;

  const body = (
    <View
      pointerEvents="box-none"
      style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }}
      onLayout={(e) => setAvailH(Math.round(e.nativeEvent.layout.height))}
    >
      {modal ? (
        <Animated.View style={[{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }, scrimStyle]}>
          <Pressable accessibilityLabel="Close sheet" onPress={close} style={{ flex: 1, backgroundColor: colors.scrim }} />
        </Animated.View>
      ) : null}
      <Animated.View
        accessibilityViewIsModal={modal}
        style={[{ position: 'absolute', left: 0, right: 0, bottom: bottomOffset - 24, height: maxH + 24 }, sheetStyle]}
      >
        {/* Classes live on a plain View: NativeWind drops them from Reanimated views with animated styles on Android. */}
        <View className={cn('flex-1 rounded-t-sheet bg-card', className)} style={shadow.lg}>
        <GestureDetector gesture={pan}>
          <View className="items-center pb-2 pt-3">
            <View className="h-1.5 w-10 rounded-full bg-border" />
            {title ? (
              <Text variant="h3" className="mt-3">
                {title}
              </Text>
            ) : null}
          </View>
        </GestureDetector>
        {scrollable ? (
          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={{ paddingBottom: 24 + (modal ? insets.bottom + 12 : 0) }}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {children}
          </ScrollView>
        ) : (
          <View style={{ flex: 1, paddingBottom: 24 + (modal ? insets.bottom + 12 : 0) }}>{children}</View>
        )}
        </View>
      </Animated.View>
    </View>
  );

  return modal ? <Portal name={`sheet-${title ?? 'default'}`}>{body}</Portal> : body;
}
