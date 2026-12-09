import * as React from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import * as PopoverPrimitive from '@rn-primitives/popover';
import { cn } from '@/lib/utils';
import { shadow } from '@/theme/tokens';
import { TextClassContext } from './text';

/**
 * shadcn/ui Popover for React Native (the react-native-reusables port, built on @rn-primitives/popover).
 * The web `npx shadcn add popover` component targets Radix DOM, which cannot render on iOS/Android.
 *
 * No Reanimated entering/exiting wrapper here: the portal unmounts as a whole on close, and an
 * `exiting` animation inside it can leave a frozen copy of the popover on screen (Reanimated 4 + Fabric).
 */
const Popover = PopoverPrimitive.Root;
const PopoverTrigger = PopoverPrimitive.Trigger;
const PopoverClose = PopoverPrimitive.Close;

function PopoverContent({
  className,
  align = 'center',
  sideOffset = 8,
  portalHost,
  children,
  ...props
}: PopoverPrimitive.ContentProps & React.RefAttributes<PopoverPrimitive.ContentRef> & { portalHost?: string }) {
  return (
    <PopoverPrimitive.Portal hostName={portalHost}>
      <PopoverPrimitive.Overlay style={Platform.select({ native: StyleSheet.absoluteFill })}>
        <TextClassContext.Provider value="text-foreground">
          <PopoverPrimitive.Content align={align} sideOffset={sideOffset} insets={{ left: 12, right: 12, top: 12, bottom: 12 }} {...props}>
            {/* Classes on a plain View so NativeWind styles it on every platform. */}
            <View className={cn('w-72 rounded-card border border-border bg-card p-4', className)} style={shadow.lg}>
              {children}
            </View>
          </PopoverPrimitive.Content>
        </TextClassContext.Provider>
      </PopoverPrimitive.Overlay>
    </PopoverPrimitive.Portal>
  );
}

export { Popover, PopoverClose, PopoverContent, PopoverTrigger };
