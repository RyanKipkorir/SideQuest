import * as React from 'react';
import { ActivityIndicator, View } from 'react-native';
import { cva, type VariantProps } from 'class-variance-authority';
import * as Haptics from 'expo-haptics';
import { cn } from '@/lib/utils';
import { colors } from '@/theme/tokens';
import { PressableScale } from './pressable-scale';
import { Text, TextClassContext } from './text';
import { Icon, type IconSvgElement } from './icon';

const buttonVariants = cva('shrink-0 flex-row items-center justify-center gap-2 rounded-input', {
  variants: {
    variant: {
      primary: 'bg-primary',
      secondary: 'bg-secondary',
      outline: 'border border-border bg-card',
      ghost: 'bg-transparent',
      soft: 'bg-muted',
      destructive: 'bg-destructive',
      glass: 'bg-white/20 border border-white/30',
    },
    size: {
      sm: 'h-9 px-3 rounded-control',
      md: 'h-12 px-5',
      lg: 'h-14 px-6',
      icon: 'h-11 w-11',
      iconSm: 'h-9 w-9 rounded-control',
    },
  },
  defaultVariants: { variant: 'primary', size: 'md' },
});

const textByVariant = {
  primary: 'text-primary-foreground',
  secondary: 'text-secondary-foreground',
  outline: 'text-foreground',
  ghost: 'text-foreground',
  soft: 'text-foreground',
  destructive: 'text-destructive-foreground',
  glass: 'text-white',
} as const;

const iconColorByVariant = {
  primary: colors.primaryForeground,
  secondary: colors.primary,
  outline: colors.foreground,
  ghost: colors.foreground,
  soft: colors.foreground,
  destructive: colors.white,
  glass: colors.white,
} as const;

type ButtonProps = React.ComponentProps<typeof PressableScale> &
  VariantProps<typeof buttonVariants> & {
    label?: string;
    leftIcon?: IconSvgElement;
    rightIcon?: IconSvgElement;
    loading?: boolean;
    fullWidth?: boolean;
    haptic?: boolean;
  };

export function Button({
  variant = 'primary',
  size = 'md',
  label,
  leftIcon,
  rightIcon,
  loading,
  disabled,
  fullWidth,
  haptic = true,
  className,
  children,
  onPress,
  ...props
}: ButtonProps) {
  const v = variant ?? 'primary';
  const isIconOnly = size === 'icon' || size === 'iconSm';
  return (
    <TextClassContext.Provider value={cn('font-sans-bold text-body', textByVariant[v], size === 'sm' && 'text-caption')}>
      <PressableScale
        accessibilityRole="button"
        accessibilityState={{ disabled: !!disabled, busy: !!loading }}
        accessibilityLabel={label}
        disabled={disabled || loading}
        onPress={(e) => {
          if (haptic) Haptics.selectionAsync().catch(() => {});
          onPress?.(e);
        }}
        className={cn(buttonVariants({ variant, size }), fullWidth && 'w-full', (disabled || loading) && 'opacity-50', className)}
        {...props}
      >
        {loading ? (
          <ActivityIndicator color={iconColorByVariant[v]} />
        ) : (
          <>
            {leftIcon ? <Icon icon={leftIcon} size={isIconOnly ? 'nav' : 'small'} color={iconColorByVariant[v]} strokeWidth={2} /> : null}
            {label && !isIconOnly ? <Text numberOfLines={1}>{label}</Text> : null}
            {children as React.ReactNode}
            {rightIcon ? <Icon icon={rightIcon} size="small" color={iconColorByVariant[v]} strokeWidth={2} /> : null}
          </>
        )}
      </PressableScale>
    </TextClassContext.Provider>
  );
}

/** Round icon button used on photos and map overlays. */
export function IconButton({
  icon,
  label,
  variant = 'outline',
  size = 'icon',
  className,
  ...props
}: Omit<ButtonProps, 'leftIcon'> & { icon: IconSvgElement; label: string }) {
  return (
    <Button
      leftIcon={icon}
      accessibilityLabel={label}
      variant={variant}
      size={size}
      className={cn('rounded-full px-0', className)}
      {...props}
    />
  );
}

export function ButtonRow({ children, className }: { children: React.ReactNode; className?: string }) {
  return <View className={cn('flex-row gap-3', className)}>{children}</View>;
}

export { buttonVariants };
