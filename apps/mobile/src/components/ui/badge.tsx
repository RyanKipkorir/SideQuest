import { View } from 'react-native';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';
import { Text } from './text';
import { Icon, type IconSvgElement } from './icon';
import { colors } from '@/theme/tokens';

const badgeVariants = cva('flex-row items-center gap-1 self-start rounded-control px-2 py-1', {
  variants: {
    variant: {
      default: 'bg-muted',
      primary: 'bg-primary',
      dark: 'bg-secondary',
      outline: 'border border-border bg-card',
      glass: 'bg-black/35',
      easy: 'bg-easy/15',
      moderate: 'bg-moderate/15',
      hard: 'bg-hard/15',
      epic: 'bg-epic',
      success: 'bg-success/15',
      destructive: 'bg-destructive/15',
    },
  },
  defaultVariants: { variant: 'default' },
});

const fg: Record<NonNullable<VariantProps<typeof badgeVariants>['variant']>, string> = {
  default: colors.foreground,
  primary: colors.primaryForeground,
  dark: colors.primary,
  outline: colors.foreground,
  glass: colors.white,
  easy: colors.easy,
  moderate: colors.moderate,
  hard: colors.hard,
  epic: colors.white,
  success: colors.success,
  destructive: colors.destructive,
};

type BadgeProps = VariantProps<typeof badgeVariants> & { label: string; icon?: IconSvgElement; className?: string; dot?: boolean };

export function Badge({ label, icon, variant = 'default', dot, className }: BadgeProps) {
  const color = fg[variant ?? 'default'];
  return (
    <View className={cn(badgeVariants({ variant }), className)}>
      {dot ? <View className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: color }} /> : null}
      {icon ? <Icon icon={icon} size="inline" color={color} strokeWidth={2} /> : null}
      <Text variant="meta" className="font-sans-bold" style={{ color }}>
        {label}
      </Text>
    </View>
  );
}
