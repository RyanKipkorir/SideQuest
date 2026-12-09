import * as React from 'react';
import { View } from 'react-native';
import * as DialogPrimitive from '@rn-primitives/dialog';
import * as AlertDialogPrimitive from '@rn-primitives/alert-dialog';
import Animated, { FadeIn, ZoomIn } from 'react-native-reanimated';
import { cn } from '@/lib/utils';
import { shadow } from '@/theme/tokens';
import { Text } from './text';

type BaseProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children?: React.ReactNode;
  footer?: React.ReactNode;
  icon?: React.ReactNode;
};

function Panel({ title, description, children, footer, icon, Title, Description }: Omit<BaseProps, 'open' | 'onOpenChange'> & { Title: React.ComponentType<{ children: React.ReactNode }>; Description: React.ComponentType<{ children: React.ReactNode }> }) {
  return (
    <Animated.View entering={ZoomIn.duration(200).springify().damping(20)} className="w-full max-w-[400px] rounded-promo bg-card p-6" style={shadow.lg}>
      {icon ? <View className="mb-4 items-center">{icon}</View> : null}
      <Title>
        <Text variant="h2" className="text-center">
          {title}
        </Text>
      </Title>
      {description ? (
        <Description>
          <Text variant="body" tone="muted" className="mt-2 text-center">
            {description}
          </Text>
        </Description>
      ) : null}
      {children ? <View className="mt-5">{children}</View> : null}
      {footer ? <View className="mt-6 gap-3">{footer}</View> : null}
    </Animated.View>
  );
}

/** Confirmation dialog (e.g. "Confirm payment"). */
export function Dialog({ open, onOpenChange, ...rest }: BaseProps) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="absolute inset-0 items-center justify-center px-6" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}>
          {/* No `exiting` animation: the whole portal unmounts on close, which can strand an exiting view on screen (Reanimated 4 + Fabric). */}
          <Animated.View entering={FadeIn.duration(150)} className="absolute inset-0 bg-secondary/60" />
          <DialogPrimitive.Content className="w-full items-center">
            <Panel {...rest} Title={DialogPrimitive.Title} Description={DialogPrimitive.Description} />
          </DialogPrimitive.Content>
        </DialogPrimitive.Overlay>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

/** Destructive / irreversible confirmations (cancel SOS, leave quest). Can't be dismissed by tapping outside. */
export function AlertDialog({ open, onOpenChange, ...rest }: BaseProps) {
  return (
    <AlertDialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <AlertDialogPrimitive.Portal>
        <AlertDialogPrimitive.Overlay className={cn('absolute inset-0 items-center justify-center px-6')} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}>
          <Animated.View entering={FadeIn.duration(150)} className="absolute inset-0 bg-secondary/70" />
          <AlertDialogPrimitive.Content className="w-full items-center">
            <Panel {...rest} Title={AlertDialogPrimitive.Title} Description={AlertDialogPrimitive.Description} />
          </AlertDialogPrimitive.Content>
        </AlertDialogPrimitive.Overlay>
      </AlertDialogPrimitive.Portal>
    </AlertDialogPrimitive.Root>
  );
}
