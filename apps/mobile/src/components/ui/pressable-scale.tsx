import * as React from 'react';
import { Platform, Pressable, type PressableProps } from 'react-native';
import { cn } from '@/lib/utils';

type Props = PressableProps & { className?: string; children?: React.ReactNode };

/**
 * Press feedback for cards and tiles: a quick, subtle scale-down.
 *
 * Uses a plain Pressable + NativeWind's `active:` pseudo-class rather than a Reanimated
 * component: on Android, NativeWind drops className styles from Reanimated components
 * that also receive an animated style, which left every card and button unstyled.
 */
export function PressableScale({ className, ...props }: Props) {
  return (
    <Pressable
      // On web a role=button renders <button>; cards contain Buttons, and nested <button>s are invalid HTML.
      accessibilityRole={Platform.OS === 'web' ? undefined : 'button'}
      className={cn('active:scale-[0.97] active:opacity-90', className)}
      {...props}
    />
  );
}
